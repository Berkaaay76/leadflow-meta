"""Graph-API-Client und Lead-Abruf: Header, appsecret_proof, Wiederholungen, Fehlercodes."""

import hashlib
import hmac
from datetime import UTC, datetime

import httpx
import pytest

from meta.graph import GraphApiError, GraphClient, describe_error
from meta.lead_fetcher import LeadFetchError, fetch_lead, parse_meta_datetime

from .conftest import APP_SECRET, PAGE_TOKEN, graph_error, lead_response


def client_for(graph) -> GraphClient:
    return GraphClient(PAGE_TOKEN, app_secret=APP_SECRET)


def test_ruft_den_lead_mit_token_im_header_und_appsecret_proof_ab(graph):
    graph.routes["GET /5001"] = lead_response("5001")

    lead = fetch_lead(client_for(graph), "5001")

    assert lead.id == "5001"
    assert lead.field_data[0] == {"name": "full_name", "values": ["Erika Mustermann"]}
    request = graph.calls[0]
    assert request.url.path == "/v27.0/5001"
    assert request.headers["Authorization"] == f"Bearer {PAGE_TOKEN}"
    expected = hmac.new(APP_SECRET.encode(), PAGE_TOKEN.encode(), hashlib.sha256).hexdigest()
    assert request.url.params["appsecret_proof"] == expected
    assert request.url.params["fields"] == "id,created_time,ad_id,form_id,field_data"


def test_wiederholt_voruebergehende_fehler_und_hat_dann_erfolg(graph):
    graph.routes["GET /5002"] = [graph_error(2, "Temporary", status=503), lead_response("5002")]
    assert fetch_lead(client_for(graph), "5002").id == "5002"
    assert len(graph.calls) == 2


def test_wiederholt_keine_dauerhaften_fehler_wie_einen_abgelaufenen_token(graph):
    graph.routes["GET /5003"] = [graph_error(190, "Session has expired", 463)] * 3
    with pytest.raises(LeadFetchError) as caught:
        fetch_lead(client_for(graph), "5003")
    assert caught.value.code == "token_invalid"
    assert "abgelaufen" in caught.value.message
    assert "Code 190/463" in caught.value.message
    assert len(graph.calls) == 1


def test_meldet_wenn_meta_nicht_erreichbar_ist(graph):
    graph.routes["GET /5004"] = [httpx.ConnectError("Name or service not known")] * 3
    with pytest.raises(LeadFetchError) as caught:
        fetch_lead(client_for(graph), "5004")
    assert caught.value.code == "meta_unavailable"
    assert "nicht erreichbar" in caught.value.message
    assert len(graph.calls) == 3


def test_app_token_bekommt_keinen_appsecret_proof(graph):
    graph.routes["GET /debug_token"] = {"data": {}}
    client_for(graph).get("debug_token", access_token="123|secret")
    assert "appsecret_proof" not in graph.calls[0].url.params


@pytest.mark.parametrize(
    ("code", "subcode", "kind"),
    [
        (190, None, "token_invalid"),
        (102, None, "token_invalid"),
        (10, None, "permission_missing"),
        (200, None, "permission_missing"),
        (100, 33, "lead_not_found"),
        (4, None, "rate_limited"),
        (613, None, "rate_limited"),
        (1, None, "meta_unavailable"),
        (200, 5258005, "app_blocked"),
        (999, None, "unknown"),
    ],
)
def test_ordnet_fehlercodes_verstaendlichen_ursachen_zu(code, subcode, kind):
    error = GraphApiError("Fehler", status=400, code=code, subcode=subcode)
    assert describe_error(error)[0] == kind


def test_wandelt_das_meta_datumsformat_um():
    assert parse_meta_datetime("2026-12-09T10:00:00+0000") == datetime(2026, 12, 9, 10, tzinfo=UTC)
    assert parse_meta_datetime(None) is None
    assert parse_meta_datetime("kein Datum") is None
