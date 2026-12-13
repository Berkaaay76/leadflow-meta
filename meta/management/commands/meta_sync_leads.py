"""Holt Leads über die Graph API ab, die nicht per Webhook angekommen sind.

    python manage.py meta_sync_leads             einmal alle Formulare der Seite abgleichen
    python manage.py meta_sync_leads --watch     alle 10 Sekunden abgleichen (Strg+C beendet)
    python manage.py meta_sync_leads --watch 30  alle 30 Sekunden

Neue Leads laufen durch dieselbe Verarbeitung wie eine Webhook-Meldung: Kampagne zuordnen,
genau einmal speichern, Details abrufen. Bereits gespeicherte Leads werden übersprungen.

Nützlich, wenn Meta Webhooks nicht zustellt, etwa bei einem Ausfall des Dienstes oder wenn die
App für `leads_retrieval` nur Standard Access hat. Dann stellt Meta Leads von Personen ohne
Rolle in der App nicht zu, über die API sind sie trotzdem lesbar.
"""

import time

from django.core.management.base import BaseCommand, CommandError

from leads.campaigns import get_campaign_config
from leads.models import Lead
from leads.services import LeadNotification, ingest
from meta.graph import GraphApiError, GraphClient, describe_error, page_client
from meta.lead_fetcher import parse_meta_datetime

PAGE_SIZE = 100


class Command(BaseCommand):
    help = "Gleicht die Leads aller Formulare der Seite über die Graph API ab."

    def add_arguments(self, parser):
        parser.add_argument(
            "--watch",
            nargs="?",
            const=10,
            type=int,
            metavar="SEKUNDEN",
            help="wiederholt abgleichen, Standard alle 10 Sekunden",
        )

    def handle(self, *args, **options):
        client = page_client()
        if client is None:
            raise CommandError("META_PAGE_ACCESS_TOKEN fehlt in der .env.")

        interval = options["watch"]
        if not interval:
            try:
                self.sync(client)
            except GraphApiError as error:
                raise CommandError(describe_error(error)[1]) from error
            return

        self.stdout.write(f"Gleiche alle {interval} Sekunden ab – beenden mit Strg+C.")
        try:
            while True:
                try:
                    self.sync(client, quiet=True)
                except GraphApiError as error:
                    # Im Dauerbetrieb weiterlaufen: Ein Netzwerkfehler soll den Abgleich nicht beenden.
                    self.stderr.write(self.style.ERROR(describe_error(error)[1]))
                time.sleep(interval)
        except KeyboardInterrupt:
            self.stdout.write("Beendet.")

    def sync(self, client: GraphClient, *, quiet: bool = False) -> dict[str, int]:
        config = get_campaign_config()
        page_id = config.page_id if config else client.get("me", {"fields": "id"})["id"]
        result = {"new": 0, "known": 0}

        for form in paged(client, f"{page_id}/leadgen_forms", {"fields": "id,name"}):
            leads = list(
                paged(client, f"{form['id']}/leads", {"fields": "id,created_time,ad_id,form_id"})
            )
            known = set(
                Lead.objects.filter(leadgen_id__in=[lead["id"] for lead in leads]).values_list(
                    "leadgen_id", flat=True
                )
            )
            for raw in leads:
                if raw["id"] in known:
                    result["known"] += 1
                    continue
                lead = self.store(page_id, form["id"], raw)
                result["new"] += 1
                self.report(lead, form.get("name"))

        if not quiet or result["new"]:
            self.stdout.write(
                f"Abgleich fertig: {result['new']} neu, {result['known']} bereits vorhanden."
            )
        return result

    def store(self, page_id: str, form_id: str, raw: dict) -> Lead:
        created_at = parse_meta_datetime(raw.get("created_time"))
        notification = LeadNotification(
            leadgen_id=raw["id"],
            page_id=page_id,
            form_id=str(raw.get("form_id") or form_id),
            ad_id=raw.get("ad_id"),
            created_time=int(created_at.timestamp()) if created_at else None,
        )
        # Im Protokoll als Abgleich erkennbar, nicht als Webhook von Meta.
        payload = {"source": "api_sync", **raw}
        _, lead = ingest(notification, payload, fetch_inline=True)
        lead.refresh_from_db()  # Abrufstatus steht erst nach dem Abruf fest
        return lead

    def report(self, lead: Lead, form_name: str | None) -> None:
        if lead.campaign_key:
            target = lead.campaign_name
        else:
            reason = Lead.UnassignedReason(lead.unassigned_reason).label
            target = f"nicht zugeordnet ({reason})"
        line = f"Neuer Lead {lead.leadgen_id} aus „{form_name or lead.form_id}“ → {target}"
        if lead.fetch_status == Lead.FetchStatus.FAILED:
            self.stdout.write(
                self.style.WARNING(f"{line}, Details fehlen: {lead.fetch_error_message}")
            )
        else:
            self.stdout.write(self.style.SUCCESS(line))


def paged(client: GraphClient, path: str, params: dict):
    """Liefert alle Einträge einer Liste der Graph API, Seite für Seite."""
    params = {**params, "limit": PAGE_SIZE}
    while True:
        body = client.get(path, params)
        yield from body.get("data", [])
        after = (body.get("paging") or {}).get("cursors", {}).get("after")
        if not after or "next" not in (body.get("paging") or {}):
            return
        params = {**params, "after": after}
