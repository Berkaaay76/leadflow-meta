from dataclasses import replace
from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from leads.models import Lead, WebhookEvent

from .conftest import FORM_A, FORM_B, PAGE_ID, UNKNOWN_FORM, graph_error, lead_response

FORMS = {
    "data": [
        {"id": FORM_A, "name": "Formular A"},
        {"id": FORM_B, "name": "Formular B"},
        {"id": UNKNOWN_FORM, "name": "Formular C"},
    ]
}


def run(*args) -> str:
    out = StringIO()
    call_command("meta_sync_leads", *args, stdout=out)
    return out.getvalue()


def meta_lead(leadgen_id: str, form_id: str) -> dict:
    return {"id": leadgen_id, "created_time": "2026-12-13T16:44:24+0000", "form_id": form_id}


@pytest.fixture
def page_with_leads(graph):
    graph.routes[f"GET /{PAGE_ID}/leadgen_forms"] = FORMS
    for leadgen_id, form_id in [("7001", FORM_A), ("7002", FORM_B), ("7003", UNKNOWN_FORM)]:
        graph.routes[f"GET /{form_id}/leads"] = {"data": [meta_lead(leadgen_id, form_id)]}
        graph.routes[f"GET /{leadgen_id}"] = {**lead_response(leadgen_id), "form_id": form_id}
    return graph


@pytest.mark.django_db
def test_holt_neue_leads_ab_und_ordnet_sie_wie_beim_webhook_zu(page_with_leads):
    output = run()

    leads = {lead.leadgen_id: lead for lead in Lead.objects.all()}
    assert leads["7001"].campaign_key == "kampagne-a"
    assert leads["7002"].campaign_key == "kampagne-b"
    assert leads["7003"].campaign_key is None
    assert leads["7003"].unassigned_reason == Lead.UnassignedReason.UNKNOWN_FORM
    assert {lead.fetch_status for lead in leads.values()} == {Lead.FetchStatus.FETCHED}
    assert leads["7001"].full_name == "Erika Mustermann"

    assert "Neuer Lead 7001 aus „Formular A“ → Kampagne A" in output
    assert "Neuer Lead 7003 aus „Formular C“ → nicht zugeordnet (Unbekanntes Formular)" in output
    assert "3 neu, 0 bereits vorhanden" in output
    # Im Protokoll vom Webhook unterscheidbar
    assert {event.payload["source"] for event in WebhookEvent.objects.all()} == {"api_sync"}


@pytest.mark.django_db
def test_ueberspringt_bereits_gespeicherte_leads(page_with_leads):
    run()
    fetches_before = page_with_leads.paths().count("GET /7001")

    output = run()

    assert "0 neu, 3 bereits vorhanden" in output
    assert Lead.objects.count() == 3
    assert WebhookEvent.objects.count() == 3  # kein Eintrag „doppelt“ bei jedem Abgleich
    assert page_with_leads.paths().count("GET /7001") == fetches_before


@pytest.mark.django_db
def test_liest_alle_seiten_einer_langen_liste(graph):
    graph.routes[f"GET /{PAGE_ID}/leadgen_forms"] = {"data": [{"id": FORM_A, "name": "Formular A"}]}
    graph.routes[f"GET /{FORM_A}/leads"] = [
        {
            "data": [meta_lead("7101", FORM_A)],
            "paging": {"cursors": {"after": "CURSOR"}, "next": "https://graph.facebook.com/…"},
        },
        {"data": [meta_lead("7102", FORM_A)], "paging": {"cursors": {"after": "ENDE"}}},
    ]
    graph.routes["GET /7101"] = lead_response("7101")
    graph.routes["GET /7102"] = lead_response("7102")

    run()

    assert set(Lead.objects.values_list("leadgen_id", flat=True)) == {"7101", "7102"}
    second_page = [c for c in graph.calls if c.url.path.endswith(f"{FORM_A}/leads")][1]
    assert second_page.url.params["after"] == "CURSOR"


@pytest.mark.django_db
def test_speichert_den_lead_auch_wenn_die_details_fehlen(page_with_leads):
    page_with_leads.routes["GET /7001"] = graph_error(10, "Permission denied")

    output = run()

    lead = Lead.objects.get(leadgen_id="7001")
    assert lead.campaign_key == "kampagne-a"
    assert lead.fetch_status == Lead.FetchStatus.FAILED
    assert "Details fehlen" in output


@pytest.mark.django_db
def test_meldet_meta_fehler_verstaendlich(graph):
    graph.routes[f"GET /{PAGE_ID}/leadgen_forms"] = graph_error(
        190, "Error validating access token"
    )
    with pytest.raises(CommandError, match="ungültig oder wurde widerrufen"):
        run()
    assert not Lead.objects.exists()


def test_braucht_einen_seiten_token(settings):
    settings.META = replace(settings.META, page_access_token=None)
    with pytest.raises(CommandError, match="META_PAGE_ACCESS_TOKEN"):
        run()
