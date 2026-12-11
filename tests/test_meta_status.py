"""Anforderung 6 – Abgelaufener Token, fehlende Rechte oder fehlende Abos werden verständlich gemeldet."""

import time
from dataclasses import replace

import pytest

from meta.status import REQUIRED_PERMISSIONS, get_status, subscribe_page

from .conftest import APP_ID, FOREIGN_PAGE_ID, PAGE_ID, graph_error


def token_info(**overrides):
    data = {
        "app_id": APP_ID,
        "type": "PAGE",
        "is_valid": True,
        "expires_at": 0,
        "scopes": list(REQUIRED_PERMISSIONS),
    }
    return {"data": {**data, **overrides}}


@pytest.fixture
def healthy(graph):
    """Antworten einer vollständig eingerichteten Meta-App."""
    graph.routes.update(
        {
            "GET /me": {"id": PAGE_ID, "name": "Testseite"},
            "GET /debug_token": token_info(),
            f"GET /{APP_ID}/subscriptions": {
                "data": [
                    {
                        "object": "page",
                        "callback_url": "https://leadflow.example.com/webhooks/meta",
                        "active": True,
                        "fields": [{"name": "leadgen", "version": "v27.0"}],
                    }
                ]
            },
            f"GET /{PAGE_ID}/subscribed_apps": {
                "data": [{"id": APP_ID, "name": "Leadflow", "subscribed_fields": ["leadgen"]}]
            },
        }
    )
    return graph


def checks(status):
    return {check.id: check for check in status.checks}


def test_meldet_ok_wenn_alles_eingerichtet_ist(healthy):
    status = get_status()
    assert status.state == "ok"
    assert status.page == {"id": PAGE_ID, "name": "Testseite"}
    assert "https://leadflow.example.com/webhooks/meta" in checks(status)["callback"].message


def test_meldet_einen_abgelaufenen_token_verstaendlich(healthy):
    healthy.routes["GET /me"] = graph_error(190, "Session has expired", 463, 401)
    status = get_status()
    assert status.state == "error"
    assert checks(status)["token"].state == "error"
    assert "abgelaufen" in checks(status)["token"].message
    assert checks(status)["subscription"].state == "skipped"


def test_listet_fehlende_berechtigungen_auf(healthy):
    healthy.routes["GET /debug_token"] = token_info(scopes=["pages_show_list"])
    token = checks(get_status())["token"]
    assert token.state == "error"
    assert "leads_retrieval" in token.message
    assert "pages_manage_metadata" in token.message


def test_erkennt_einen_nutzer_token_statt_eines_seiten_tokens(healthy):
    healthy.routes["GET /debug_token"] = token_info(type="USER")
    token = checks(get_status())["token"]
    assert token.state == "error"
    assert "Seiten-Token" in token.message


def test_warnt_wenn_der_token_bald_ablaeuft(healthy):
    healthy.routes["GET /debug_token"] = token_info(expires_at=int(time.time()) + 2 * 86_400)
    token = checks(get_status())["token"]
    assert token.state == "warning"
    assert "Läuft ab am" in token.message


def test_erkennt_einen_token_fuer_eine_andere_seite(healthy):
    healthy.routes["GET /me"] = {"id": FOREIGN_PAGE_ID, "name": "Andere Seite"}
    healthy.routes[f"GET /{FOREIGN_PAGE_ID}/subscribed_apps"] = {"data": []}
    page = checks(get_status())["page"]
    assert page.state == "error"
    assert PAGE_ID in page.message


def test_meldet_wenn_kein_leadgen_webhook_abo_eingerichtet_ist(healthy):
    healthy.routes[f"GET /{APP_ID}/subscriptions"] = {"data": []}
    callback = checks(get_status())["callback"]
    assert callback.state == "error"
    assert "webhooks/meta" in callback.hint


def test_meldet_wenn_die_app_nicht_fuer_die_seite_abonniert_ist(healthy):
    healthy.routes[f"GET /{PAGE_ID}/subscribed_apps"] = {"data": []}
    subscription = checks(get_status())["subscription"]
    assert subscription.state == "error"
    assert "keine Lead-Webhooks" in subscription.message


def test_meldet_fehlende_konfiguration_ohne_meta_aufzurufen(graph, settings):
    settings.META = replace(settings.META, page_access_token=None)
    status = get_status()
    assert status.state == "error"
    assert "META_PAGE_ACCESS_TOKEN" in status.checks[0].message
    assert graph.calls == []


def test_speichert_das_ergebnis_zwischen(healthy):
    get_status()
    calls = len(healthy.calls)
    get_status()
    assert len(healthy.calls) == calls
    get_status(refresh=True)
    assert len(healthy.calls) > calls


def test_abonniert_die_app_fuer_leadgen_webhooks_der_seite(healthy):
    healthy.routes[f"POST /{PAGE_ID}/subscribed_apps"] = {"success": True}
    assert subscribe_page() == PAGE_ID
    post = next(call for call in healthy.calls if call.method == "POST")
    assert post.url.params["subscribed_fields"] == "leadgen"
