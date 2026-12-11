"""Webhook-Endpunkt: Verifizierung (Anforderung 1), Signatur (2) und Verarbeitung (3)."""

from dataclasses import replace

import pytest

from leads.models import Lead, WebhookEvent

from .conftest import (
    APP_SECRET,
    PAGE_TOKEN,
    VERIFY_TOKEN,
    graph_error,
    lead_response,
    leadgen_payload,
    post_webhook,
)

pytestmark = pytest.mark.django_db


class TestVerifizierung:
    def verify(self, client, **params):
        query = {
            "hub.mode": "subscribe",
            "hub.verify_token": VERIFY_TOKEN,
            "hub.challenge": "1158201444",
        }
        query.update(params)
        return client.get("/webhooks/meta", {k: v for k, v in query.items() if v is not None})

    def test_antwortet_mit_der_challenge_wenn_das_verify_token_stimmt(self, client):
        response = self.verify(client)
        assert response.status_code == 200
        assert response.content == b"1158201444"
        assert response["Content-Type"].startswith("text/plain")

    def test_lehnt_ein_falsches_verify_token_ab(self, client):
        assert self.verify(client, **{"hub.verify_token": "falsch"}).status_code == 403

    def test_lehnt_aufrufe_ohne_subscribe_ab(self, client):
        assert self.verify(client, **{"hub.mode": None}).status_code == 403
        assert self.verify(client, **{"hub.challenge": None}).status_code == 403

    def test_meldet_wenn_kein_verify_token_konfiguriert_ist(self, client, settings):
        settings.META = replace(settings.META, verify_token=None)
        response = self.verify(client)
        assert response.status_code == 503
        assert "META_VERIFY_TOKEN" in response.json()["message"]


class TestSignaturpruefung:
    def test_nimmt_eine_korrekt_signierte_meldung_an_und_speichert_den_lead(self, client):
        response = post_webhook(client, leadgen_payload({"leadgen_id": "1001"}))
        assert response.status_code == 200
        assert response.json() == {"received": 1, "created": 1, "duplicate": 0, "ignored": 0}
        assert Lead.objects.filter(leadgen_id="1001").exists()

    @pytest.mark.parametrize(
        ("signature", "expected"),
        [
            (None, "fehlt"),
            ("sha256=nicht-hex", "Format"),
            ("sha256=" + "0" * 64, "stimmt nicht"),
        ],
    )
    def test_lehnt_ungueltige_signaturen_ab(self, client, signature, expected):
        response = post_webhook(
            client, leadgen_payload({"leadgen_id": "1002"}), signature=signature
        )
        assert response.status_code == 401
        assert response.json()["error"] == "invalid_signature"
        assert expected in response.json()["message"]
        assert not Lead.objects.exists()

    def test_lehnt_eine_mit_falschem_secret_signierte_meldung_ab(self, client):
        response = post_webhook(client, leadgen_payload({"leadgen_id": "1003"}), secret="falsch")
        assert response.status_code == 401
        assert not Lead.objects.exists()
        assert not WebhookEvent.objects.exists()

    def test_lehnt_alle_meldungen_ab_solange_kein_app_secret_konfiguriert_ist(
        self, client, settings
    ):
        settings.META = replace(settings.META, app_secret=None)
        response = post_webhook(client, leadgen_payload({"leadgen_id": "1004"}), secret=APP_SECRET)
        assert response.status_code == 503
        assert not Lead.objects.exists()


class TestVerarbeitung:
    def test_ruft_den_vollstaendigen_lead_ab_und_speichert_kontakt_und_antworten(
        self, client, graph
    ):
        graph.routes["GET /2001"] = lead_response("2001")

        post_webhook(client, leadgen_payload({"leadgen_id": "2001"}))

        lead = Lead.objects.get(leadgen_id="2001")
        assert lead.fetch_status == Lead.FetchStatus.FETCHED
        assert (lead.full_name, lead.email, lead.phone) == (
            "Erika Mustermann",
            "erika@example.com",
            "+49 30 55500000",
        )
        assert [field["name"] for field in lead.answers] == ["wofür_interessierst_du_dich?"]
        assert lead.campaign_key == "kampagne-a"
        # Token im Header, nicht in der URL – und mit appsecret_proof.
        request = graph.calls[0]
        assert request.headers["Authorization"] == f"Bearer {PAGE_TOKEN}"
        assert "access_token" not in str(request.url)
        assert "appsecret_proof" in request.url.params

    def test_speichert_den_lead_trotzdem_wenn_der_abruf_scheitert(self, client, graph):
        graph.routes["GET /2002"] = graph_error(190, "Error validating access token", 463)

        response = post_webhook(client, leadgen_payload({"leadgen_id": "2002"}))

        assert response.status_code == 200
        lead = Lead.objects.get(leadgen_id="2002")
        assert lead.fetch_status == Lead.FetchStatus.FAILED
        assert lead.fetch_error_code == "token_invalid"
        assert "META_PAGE_ACCESS_TOKEN" in lead.fetch_error_message
        assert "python manage.py meta_token" in lead.fetch_error_message
        assert lead.fetch_attempts == 1

    def test_meldet_fehlende_berechtigung_verstaendlich(self, client, graph):
        graph.routes["GET /2005"] = graph_error(200, "Permissions error")

        post_webhook(client, leadgen_payload({"leadgen_id": "2005"}))

        lead = Lead.objects.get(leadgen_id="2005")
        assert lead.fetch_error_code == "permission_missing"
        assert "leads_retrieval" in lead.fetch_error_message

    def test_markiert_den_abruf_als_nicht_konfiguriert_ohne_page_token(self, client):
        post_webhook(client, leadgen_payload({"leadgen_id": "2003"}))
        lead = Lead.objects.get(leadgen_id="2003")
        assert lead.fetch_status == Lead.FetchStatus.FAILED
        assert lead.fetch_error_code == "not_configured"

    def test_ignoriert_aenderungen_an_anderen_feldern(self, client):
        payload = {
            "object": "page",
            "entry": [{"id": "1", "changes": [{"field": "feed", "value": {}}]}],
        }
        response = post_webhook(client, payload)
        assert response.json() == {"received": 0, "created": 0, "duplicate": 0, "ignored": 1}

    def test_ignoriert_andere_objekte_als_page(self, client):
        response = post_webhook(client, {"object": "instagram", "entry": []})
        assert response.status_code == 200
        assert response.json() == {"received": 0}

    def test_ueberspringt_unvollstaendige_aenderungen_ohne_den_batch_zu_verwerfen(self, client):
        payload = leadgen_payload({"leadgen_id": "2004"})
        payload["entry"][0]["changes"].append({"field": "leadgen", "value": {"leadgen_id": "x"}})
        response = post_webhook(client, payload)
        assert response.json() == {"received": 1, "created": 1, "duplicate": 0, "ignored": 1}

    @pytest.mark.parametrize("body", [b"{kein json", b"[]", b'{"object": "page"}'])
    def test_antwortet_mit_400_auf_signierte_aber_kaputte_meldungen(self, client, body):
        assert post_webhook(client, body).status_code == 400

    def test_akzeptiert_nur_get_und_post(self, client):
        assert client.put("/webhooks/meta").status_code == 405
