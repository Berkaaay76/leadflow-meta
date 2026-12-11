"""Webhook-Endpunkt für Meta: `GET` zur Verifizierung, `POST` für Lead-Meldungen."""

import hmac
import json
import logging

from django.conf import settings
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from leads.services import LeadNotification, ingest
from meta.signature import SIGNATURE_HEADER, verify_signature

logger = logging.getLogger("leadflow.webhook")

SIGNATURE_ERRORS = {
    "missing": "Signatur fehlt (Header X-Hub-Signature-256)",
    "malformed": "Signatur hat ein ungültiges Format",
    "mismatch": "Signatur stimmt nicht – Meldung stammt nicht von Meta oder App Secret ist falsch",
}


@csrf_exempt
@require_http_methods(["GET", "POST"])
def webhook(request: HttpRequest) -> HttpResponse:
    if request.method == "GET":
        return _verify(request)
    return _receive(request)


def _verify(request: HttpRequest) -> HttpResponse:
    """Meta ruft einmalig `?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…` auf und
    erwartet die Challenge als Antwort – aber nur, wenn das Verify Token stimmt."""
    verify_token = settings.META.verify_token
    if not verify_token:
        logger.error("Webhook-Verifizierung nicht möglich: META_VERIFY_TOKEN ist nicht gesetzt")
        return _error(503, "meta_not_configured", "META_VERIFY_TOKEN ist nicht gesetzt")

    mode = request.GET.get("hub.mode")
    token = request.GET.get("hub.verify_token", "")
    challenge = request.GET.get("hub.challenge")
    if mode != "subscribe" or not challenge or not hmac.compare_digest(token, verify_token):
        logger.warning("Webhook-Verifizierung abgelehnt (Verify Token stimmt nicht)")
        return _error(403, "forbidden", "Verifizierung fehlgeschlagen")

    logger.info("Webhook-URL erfolgreich von Meta verifiziert")
    return HttpResponse(challenge, content_type="text/plain")


def _receive(request: HttpRequest) -> HttpResponse:
    app_secret = settings.META.app_secret
    if not app_secret:
        logger.error("Webhook abgelehnt: META_APP_SECRET ist nicht gesetzt")
        return _error(
            503,
            "meta_not_configured",
            "META_APP_SECRET ist nicht gesetzt – Signatur kann nicht geprüft werden",
        )

    # request.body sind die unveränderten Bytes – nötig für die Signaturprüfung.
    reason = verify_signature(request.body, request.headers.get(SIGNATURE_HEADER), app_secret)
    if reason:
        logger.warning("Webhook mit ungültiger Signatur abgelehnt (%s)", reason)
        return _error(401, "invalid_signature", SIGNATURE_ERRORS[reason])

    try:
        envelope = json.loads(request.body)
    except ValueError:
        return _error(400, "invalid_json", "Body ist kein gültiges JSON")
    if not isinstance(envelope, dict) or not isinstance(envelope.get("entry"), list):
        logger.warning("Webhook mit unerwartetem Aufbau")
        return _error(400, "invalid_payload", "Unerwarteter Aufbau")

    if envelope.get("object") != "page":
        logger.info("Webhook für Objekt %r ignoriert", envelope.get("object"))
        return JsonResponse({"received": 0})

    result = {"created": 0, "duplicate": 0, "ignored": 0}
    # Eine Meldung kann mehrere Einträge und Änderungen bündeln.
    for entry in envelope["entry"]:
        for change in (entry or {}).get("changes") or []:
            if change.get("field") != "leadgen":
                result["ignored"] += 1
                continue
            notification = parse_leadgen(change.get("value"))
            if notification is None:
                # Nicht den ganzen Batch scheitern lassen – sonst wiederholt Meta auch die gültigen Leads.
                logger.warning("leadgen-Änderung ohne Pflichtfelder übersprungen")
                result["ignored"] += 1
                continue
            outcome, _ = ingest(notification, change.get("value"))
            result[outcome] += 1

    return JsonResponse({"received": result["created"] + result["duplicate"], **result})


def parse_leadgen(value: object) -> LeadNotification | None:
    """Meta liefert IDs als String; Zahlen werden zur Sicherheit auch akzeptiert."""
    if not isinstance(value, dict):
        return None

    def meta_id(key: str) -> str | None:
        raw = value.get(key)
        if isinstance(raw, bool) or not isinstance(raw, str | int):
            return None
        return str(raw) or None

    leadgen_id, page_id, form_id = meta_id("leadgen_id"), meta_id("page_id"), meta_id("form_id")
    if not (leadgen_id and page_id and form_id):
        return None
    created_time = value.get("created_time")
    return LeadNotification(
        leadgen_id=leadgen_id,
        page_id=page_id,
        form_id=form_id,
        ad_id=meta_id("ad_id"),
        adgroup_id=meta_id("adgroup_id"),
        created_time=created_time if isinstance(created_time, int) else None,
    )


def _error(status: int, code: str, message: str) -> JsonResponse:
    return JsonResponse({"error": code, "message": message}, status=status)
