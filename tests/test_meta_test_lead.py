import json
from dataclasses import replace
from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from .conftest import FORM_A, UNKNOWN_FORM, graph_error

QUESTIONS = [
    {
        "key": "wofür_interessierst_du_dich?",
        "type": "CUSTOM",
        "options": [{"key": "website", "value": "Website"}, {"key": "seo", "value": "SEO"}],
    },
    {"key": "full_name", "type": "FULL_NAME"},
    {"key": "email", "type": "EMAIL"},
    {"key": "phone_number", "type": "PHONE"},
]


def run(*args) -> str:
    out = StringIO()
    call_command("meta_test_lead", *args, stdout=out)
    return out.getvalue()


def form_routes(graph, form_id: str, existing: list[dict]) -> None:
    graph.routes[f"GET /{form_id}"] = {"name": "Testformular", "questions": QUESTIONS}
    graph.routes[f"GET /{form_id}/test_leads"] = {"data": existing}
    graph.routes[f"POST /{form_id}/test_leads"] = {"id": "555"}


def test_ersetzt_den_vorhandenen_test_lead_und_fuellt_das_formular(graph):
    form_routes(graph, FORM_A, existing=[{"id": "444"}])
    graph.routes["DELETE /444"] = {"success": True}

    output = run("--form", "a")

    assert graph.paths().index("DELETE /444") < graph.paths().index(f"POST /{FORM_A}/test_leads")
    post = next(call for call in graph.calls if call.method == "POST")
    answers = {f["name"]: f["values"][0] for f in json.loads(post.url.params["field_data"])}
    assert answers == {
        "wofür_interessierst_du_dich?": "website",
        "full_name": "Erika Musterfrau",
        "email": "erika.musterfrau@example.com",
        "phone_number": "+49 30 55501234",
    }
    assert "Test-Lead 555" in output
    assert "Erwartet im Dashboard: Kampagne A" in output


def test_nennt_bei_unbekanntem_formular_die_erwartete_nicht_zuordnung(graph):
    form_routes(graph, UNKNOWN_FORM, existing=[])
    output = run("--form", UNKNOWN_FORM)
    assert "nicht zugeordnet (Unbekanntes Formular)" in output


def test_meldet_meta_fehler_verstaendlich(graph):
    graph.routes[f"GET /{FORM_A}"] = graph_error(190, "Error validating access token")
    with pytest.raises(CommandError, match="ungültig oder wurde widerrufen"):
        run("--form", "a")


def test_erklaert_wenn_meta_keine_test_leads_zulaesst(graph):
    form_routes(graph, FORM_A, existing=[])
    graph.routes[f"POST /{FORM_A}/test_leads"] = graph_error(100, "Unsupported post request.", 33)
    with pytest.raises(CommandError, match="Leads-Zugriff"):
        run("--form", "a")


def test_lehnt_unbekannte_kurzform_ab(graph):
    with pytest.raises(CommandError, match="Unbekanntes Formular"):
        run("--form", "x")


def test_braucht_einen_seiten_token(settings):
    settings.META = replace(settings.META, page_access_token=None)
    with pytest.raises(CommandError, match="META_PAGE_ACCESS_TOKEN"):
        run()
