"""Abruf eines vollständigen Leads über `GET /{leadgen_id}`.

Die Webhook-Meldung enthält nur IDs. Name, E-Mail und Antworten holt der Dienst danach mit
dem Seiten-Token (Berechtigung `leads_retrieval`).
"""

from dataclasses import dataclass, field
from datetime import datetime

from meta.graph import GraphClient, describe_error

# Bewusst nur Felder, die mit `leads_retrieval` lesbar sind. `campaign_id` bräuchte zusätzlich
# `ads_management` und fehlt bei Test-Leads ohnehin.
LEAD_FIELDS = "id,created_time,ad_id,form_id,field_data"


@dataclass
class MetaLead:
    id: str
    created_time: datetime | None
    ad_id: str | None
    form_id: str | None
    field_data: list[dict] = field(default_factory=list)


class LeadFetchError(Exception):
    """Fehler mit stabilem Code (für Logik und Anzeige) und verständlicher Meldung."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def fetch_lead(client: GraphClient, leadgen_id: str) -> MetaLead:
    try:
        raw = client.get(leadgen_id, {"fields": LEAD_FIELDS})
    except Exception as error:
        raise LeadFetchError(*describe_error(error)) from error

    return MetaLead(
        id=str(raw.get("id", leadgen_id)),
        created_time=parse_meta_datetime(raw.get("created_time")),
        ad_id=raw.get("ad_id"),
        form_id=raw.get("form_id"),
        field_data=[
            {
                "name": str(item.get("name", "")),
                "values": [str(v) for v in item.get("values") or []],
            }
            for item in raw.get("field_data") or []
        ],
    )


def parse_meta_datetime(value: str | None) -> datetime | None:
    """Meta liefert `2026-12-09T10:00:00+0000`."""
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S%z")
    except ValueError:
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None
