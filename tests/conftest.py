import json
import re
from dataclasses import dataclass, field, replace

import httpx
import pytest
from django.core.cache import cache

from meta.signature import SIGNATURE_HEADER, sign

APP_ID = "123456789"
APP_SECRET = "test-app-secret"
VERIFY_TOKEN = "test-verify-token"
PAGE_TOKEN = "page-access-token"

PAGE_ID = "111111111111111"
FOREIGN_PAGE_ID = "999999999999999"
FORM_A = "201000000000001"
FORM_B = "202000000000002"
UNKNOWN_FORM = "209000000000009"

CAMPAIGNS = {
    "pageId": PAGE_ID,
    "pageName": "Testseite",
    "campaigns": [
        {
            "key": "kampagne-a",
            "name": "Kampagne A",
            "forms": [{"id": FORM_A, "name": "Formular A"}],
        },
        {
            "key": "kampagne-b",
            "name": "Kampagne B",
            "forms": [{"id": FORM_B, "name": "Formular B"}],
        },
    ],
}

LEAD_FIELDS = [
    {"name": "full_name", "values": ["Erika Mustermann"]},
    {"name": "email", "values": ["erika@example.com"]},
    {"name": "phone_number", "values": ["+49 30 55500000"]},
    {"name": "wofür_interessierst_du_dich?", "values": ["Website"]},
]


@pytest.fixture(autouse=True)
def _isolated(settings, tmp_path):
    """Jeder Test bekommt Test-Kampagnen, Test-Zugangsdaten und einen leeren Cache."""
    path = tmp_path / "campaigns.json"
    path.write_text(json.dumps(CAMPAIGNS))
    settings.CAMPAIGNS_CONFIG_PATH = str(path)
    settings.META = replace(
        settings.META,
        app_id=None,
        app_secret=APP_SECRET,
        verify_token=VERIFY_TOKEN,
        page_access_token=None,
    )
    settings.DASHBOARD_AUTH = None
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def no_campaigns(settings, tmp_path):
    settings.CAMPAIGNS_CONFIG_PATH = str(tmp_path / "missing.json")


@dataclass
class FakeGraph:
    """Simuliert die Graph API. Antworten je `"METHODE /pfad"` (ohne API-Version); eine Liste
    wird der Reihe nach abgearbeitet, z. B. erst ein Fehler, dann Erfolg."""

    routes: dict = field(default_factory=dict)
    calls: list[httpx.Request] = field(default_factory=list)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        key = f"{request.method} {strip_version(request.url.path)}"
        route = self.routes.get(key)
        result = route.pop(0) if isinstance(route, list) else route
        if result is None:
            return httpx.Response(
                400, json={"error": {"message": f"Keine Antwort für {key}", "code": 100}}
            )
        if isinstance(result, Exception):
            raise result
        status, body = result if isinstance(result, tuple) else (200, result)
        return httpx.Response(status, json=body)

    def paths(self) -> list[str]:
        return [f"{r.method} {strip_version(r.url.path)}" for r in self.calls]


def strip_version(path: str) -> str:
    return re.sub(r"^/v\d+\.\d+", "", path)


@pytest.fixture
def graph(settings):
    """Echte Graph-Anbindung gegen eine simulierte Graph API, mit App-ID und Seiten-Token."""
    fake = FakeGraph()
    settings.META_GRAPH_TRANSPORT = httpx.MockTransport(fake.handle)
    settings.META = replace(settings.META, app_id=APP_ID, page_access_token=PAGE_TOKEN)
    return fake


def graph_error(code: int, message: str, subcode: int | None = None, status: int = 400):
    error = {"message": message, "type": "OAuthException", "code": code, "fbtrace_id": "A1"}
    if subcode:
        error["error_subcode"] = subcode
    return status, {"error": error}


def lead_response(leadgen_id: str, fields=None):
    return {
        "id": leadgen_id,
        "created_time": "2026-12-09T10:00:00+0000",
        "form_id": FORM_A,
        "field_data": fields or LEAD_FIELDS,
    }


def leadgen_payload(*changes: dict) -> dict:
    """Webhook-Meldung im Format von Meta. Jede Änderung: leadgen_id, optional page_id, form_id."""
    return {
        "object": "page",
        "entry": [
            {
                "id": change.get("page_id", PAGE_ID),
                "time": 1_765_000_000,
                "changes": [
                    {
                        "field": "leadgen",
                        "value": {
                            "leadgen_id": change["leadgen_id"],
                            "page_id": change.get("page_id", PAGE_ID),
                            "form_id": change.get("form_id", FORM_A),
                            "created_time": 1_765_000_000,
                        },
                    }
                ],
            }
            for change in changes
        ],
    }


def post_webhook(client, payload, *, signature: str | None = "auto", secret: str = APP_SECRET):
    body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    headers = {}
    if signature == "auto":
        headers[SIGNATURE_HEADER] = sign(body, secret)
    elif signature is not None:
        headers[SIGNATURE_HEADER] = signature
    return client.post("/webhooks/meta", body, content_type="application/json", headers=headers)
