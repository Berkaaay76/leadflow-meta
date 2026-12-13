"""Verarbeitung eingehender Leads.

1. Kampagne zuordnen
2. Lead speichern – genau einmal pro `leadgen_id`
3. vollständigen Lead im Hintergrund bei Meta abrufen

Schritt 3 läuft nach der Antwort an Meta: Meta erwartet schnell ein 200 OK und wiederholt die
Meldung sonst bis zu 36 Stunden lang.
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime

from django.conf import settings
from django.db import IntegrityError, close_old_connections, transaction
from django.utils import timezone

from leads.campaigns import get_campaign_config, resolve_campaign
from leads.models import Lead, WebhookEvent
from meta.graph import page_client
from meta.lead_fetcher import LeadFetchError, fetch_lead

logger = logging.getLogger("leadflow.leads")

# Zwei Abrufe parallel genügen und schonen das Rate Limit der Graph API.
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="lead-fetch")


@dataclass(frozen=True)
class LeadNotification:
    """Inhalt einer `leadgen`-Änderung im Webhook: nur IDs, keine Formulardaten."""

    leadgen_id: str
    page_id: str
    form_id: str
    ad_id: str | None = None
    adgroup_id: str | None = None
    created_time: int | None = None  # Unix-Zeit in Sekunden


def ingest(
    notification: LeadNotification, raw_value: object, *, fetch_inline: bool = False
) -> tuple[str, Lead]:
    """Speichert einen gemeldeten Lead. Gibt `created` oder `duplicate` zurück.

    `fetch_inline` ruft die Details sofort ab statt im Hintergrund, z. B. in Befehlen, die
    danach beendet werden.
    """
    assignment = resolve_campaign(notification.page_id, notification.form_id, get_campaign_config())
    now = timezone.now()
    meta_created_at = (
        datetime.fromtimestamp(notification.created_time, tz=UTC)
        if notification.created_time
        else None
    )

    with transaction.atomic():
        try:
            with transaction.atomic():
                lead, created = Lead.objects.get_or_create(
                    leadgen_id=notification.leadgen_id,
                    defaults={
                        "page_id": notification.page_id,
                        "form_id": notification.form_id,
                        "ad_id": notification.ad_id,
                        "adgroup_id": notification.adgroup_id,
                        "campaign_key": assignment.campaign_key,
                        "campaign_name": assignment.campaign_name,
                        "form_name": assignment.form_name,
                        "unassigned_reason": assignment.unassigned_reason,
                        "meta_created_at": meta_created_at,
                        "received_at": now,
                        "updated_at": now,
                    },
                )
        except IntegrityError:
            # Gleichzeitig eingetroffene Meldung war schneller: Der Lead existiert schon.
            lead, created = Lead.objects.get(leadgen_id=notification.leadgen_id), False

        WebhookEvent.objects.create(
            received_at=now,
            leadgen_id=notification.leadgen_id,
            page_id=notification.page_id,
            form_id=notification.form_id,
            outcome=WebhookEvent.Outcome.CREATED if created else WebhookEvent.Outcome.DUPLICATE,
            payload=raw_value,
        )

    if created:
        logger.info(
            "Neuer Lead %s gespeichert: %s",
            lead.leadgen_id,
            lead.campaign_key or f"nicht zugeordnet ({lead.unassigned_reason})",
        )
        schedule_fetch(lead.pk, inline=fetch_inline)
    else:
        logger.info("Doppelte Meldung für Lead %s – nicht erneut gespeichert", lead.leadgen_id)
        # Eine erneute Meldung ist eine gute Gelegenheit, einen fehlgeschlagenen Abruf nachzuholen.
        if lead.fetch_status == Lead.FetchStatus.FAILED:
            schedule_fetch(lead.pk, inline=fetch_inline)

    return ("created" if created else "duplicate"), lead


def schedule_fetch(lead_id: int, *, inline: bool = False) -> None:
    if inline or settings.LEAD_FETCH_INLINE:
        fetch_and_store(lead_id)
    else:
        _executor.submit(_fetch_in_thread, lead_id)


def _fetch_in_thread(lead_id: int) -> None:
    close_old_connections()
    try:
        fetch_and_store(lead_id)
    except Exception:
        logger.exception("Lead-Abruf für Lead %s abgebrochen", lead_id)
    finally:
        close_old_connections()


def fetch_and_store(lead_id: int) -> Lead | None:
    """Ruft den vollständigen Lead bei Meta ab und speichert Kontakt und Antworten."""
    lead = Lead.objects.filter(pk=lead_id).first()
    if lead is None:
        return None

    lead.fetch_attempts += 1
    lead.updated_at = timezone.now()

    client = page_client()
    if client is None:
        _mark_failed(
            lead,
            "not_configured",
            "Lead-Details können nicht abgerufen werden: META_PAGE_ACCESS_TOKEN ist nicht gesetzt.",
        )
        logger.warning("Lead-Abruf übersprungen – kein Page Access Token konfiguriert")
        return lead

    try:
        data = fetch_lead(client, lead.leadgen_id)
    except LeadFetchError as error:
        _mark_failed(lead, error.code, error.message)
        logger.error("Lead-Abruf für %s fehlgeschlagen: %s", lead.leadgen_id, error.message)
        return lead

    lead.full_name, lead.email, lead.phone = extract_contact(data.field_data)
    lead.field_data = data.field_data
    lead.meta_created_at = data.created_time or lead.meta_created_at
    lead.fetch_status = Lead.FetchStatus.FETCHED
    lead.fetch_error_code = lead.fetch_error_message = None
    lead.save()
    logger.info("Lead %s von Meta abgerufen", lead.leadgen_id)
    return lead


def _mark_failed(lead: Lead, code: str, message: str) -> None:
    lead.fetch_status = Lead.FetchStatus.FAILED
    lead.fetch_error_code = code
    lead.fetch_error_message = message
    lead.save()


def refetch_failed() -> dict[str, int]:
    """Wiederholt alle fehlgeschlagenen Abrufe, z. B. nach Erneuern des Tokens.

    Nacheinander statt parallel, um das Rate Limit der Graph API zu schonen.
    """
    ids = list(
        Lead.objects.filter(fetch_status=Lead.FetchStatus.FAILED)
        .order_by("id")
        .values_list("id", flat=True)
    )
    for lead_id in ids:
        fetch_and_store(lead_id)
    still_failed = Lead.objects.filter(id__in=ids, fetch_status=Lead.FetchStatus.FAILED).count()
    return {"retried": len(ids), "fetched": len(ids) - still_failed, "failed": still_failed}


def extract_contact(fields: list[dict]) -> tuple[str | None, str | None, str | None]:
    """Liest Name, E-Mail und Telefon aus den Formularfeldern.

    Meta nutzt für Standardfragen feste Namen (`full_name`, `email`, `phone_number`); bei
    getrennten Namensfeldern wird `first_name` + `last_name` zusammengesetzt.
    """

    def value(name: str) -> str | None:
        for item in fields:
            if item.get("name") == name and item.get("values"):
                text = str(item["values"][0]).strip()
                return text or None
        return None

    split_name = " ".join(filter(None, [value("first_name"), value("last_name")]))
    return (
        value("full_name") or split_name or None,
        value("email"),
        value("phone_number") or value("phone"),
    )
