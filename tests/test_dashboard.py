"""Anforderung 7 und 8 – Leads in der eigenen Oberfläche, mit Filtern, Details und Live-Aktualisierung."""

import base64
import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from dashboard.queries import activity, totals
from leads.models import Lead

from .conftest import FORM_A, FORM_B, PAGE_ID, graph_error, lead_response

pytestmark = pytest.mark.django_db


def make_lead(
    leadgen_id: str, *, campaign: str | None = "kampagne-a", minutes_ago: int = 0, **fields
):
    now = timezone.now() - timedelta(minutes=minutes_ago)
    names = {"kampagne-a": "Kampagne A", "kampagne-b": "Kampagne B"}
    defaults = {
        "page_id": PAGE_ID,
        "form_id": FORM_B if campaign == "kampagne-b" else FORM_A,
        "campaign_key": campaign,
        "campaign_name": names.get(campaign),
        "unassigned_reason": None if campaign else "unknown_form",
        "fetch_status": Lead.FetchStatus.FETCHED,
        "received_at": now,
        "updated_at": now,
    }
    return Lead.objects.create(leadgen_id=leadgen_id, **{**defaults, **fields})


@pytest.fixture
def leads():
    return [
        make_lead("1", full_name="Erika Mustermann", email="erika@example.com", minutes_ago=30),
        make_lead(
            "2",
            campaign="kampagne-b",
            full_name="Max Muster",
            email="max@example.com",
            minutes_ago=20,
        ),
        make_lead(
            "3", campaign=None, full_name="100%_Rabatt", email="r@example.com", minutes_ago=10
        ),
        make_lead(
            "4", fetch_status=Lead.FetchStatus.FAILED, fetch_error_message="Token abgelaufen"
        ),
    ]


def lead_ids(response) -> list[str]:
    return [lead.leadgen_id for lead in response.context["page"].object_list]


class TestLeadListe:
    def test_zeigt_alle_leads_neueste_zuerst(self, client, leads):
        response = client.get("/leads")
        assert response.status_code == 200
        assert lead_ids(response) == ["4", "3", "2", "1"]
        assert "Erika Mustermann" in response.text

    def test_filtert_nach_kampagne(self, client, leads):
        assert lead_ids(client.get("/leads?kampagne=kampagne-b")) == ["2"]

    def test_filtert_nicht_zugeordnete_leads(self, client, leads):
        response = client.get("/leads?kampagne=unassigned")
        assert lead_ids(response) == ["3"]
        assert "Nicht zugeordnet" in response.text

    def test_filtert_nach_abrufstatus(self, client, leads):
        assert lead_ids(client.get("/leads?status=failed")) == ["4"]

    def test_sucht_in_name_und_e_mail(self, client, leads):
        assert lead_ids(client.get("/leads?q=mustermann")) == ["1"]
        assert lead_ids(client.get("/leads?q=max@")) == ["2"]

    def test_nimmt_platzhalterzeichen_in_der_suche_woertlich(self, client, leads):
        assert lead_ids(client.get("/leads?q=100%25_")) == ["3"]
        assert lead_ids(client.get("/leads?q=%25")) == ["3"]

    def test_ignoriert_ungueltige_filterwerte(self, client, leads):
        response = client.get("/leads?kampagne=gibt-es-nicht&status=quatsch&seite=99")
        assert response.status_code == 200
        assert len(lead_ids(response)) == 4

    def test_blaettert_seitenweise(self, client):
        for index in range(30):
            make_lead(f"p{index}", minutes_ago=index)
        first, second = client.get("/leads"), client.get("/leads?seite=2")
        assert len(lead_ids(first)) == 25
        assert len(lead_ids(second)) == 5
        assert "26–30 von 30" in second.text

    def test_zeigt_einen_leerzustand(self, client):
        response = client.get("/leads?q=niemand")
        assert "Keine Leads für diese Auswahl" in response.text


class TestLeadDetails:
    def test_zeigt_kontakt_antworten_und_zuordnung(self, client):
        lead = make_lead(
            "d1",
            full_name="Erika Mustermann",
            email="erika@example.com",
            field_data=[
                {"name": "email", "values": ["erika@example.com"]},
                {"name": "wofür_interessierst_du_dich?", "values": ["social_media"]},
            ],
        )
        response = client.get(f"/leads/{lead.pk}", headers={"HX-Request": "true"})
        assert response.status_code == 200
        assert "<html" not in response.text  # nur der Inhalt fürs Panel
        assert "Wofür interessierst du dich?" in response.text
        assert "Social media" in response.text
        assert "Kampagne A" in response.text

    def test_ist_auch_als_eigene_seite_aufrufbar(self, client):
        lead = make_lead("d2", full_name="Erika Mustermann")
        response = client.get(f"/leads/{lead.pk}")
        assert "<html" in response.text
        assert "Alle Leads" in response.text

    def test_erklaert_warum_ein_lead_nicht_zugeordnet_ist(self, client):
        lead = make_lead("d3", campaign=None, form_id="209000000000009")
        response = client.get(f"/leads/{lead.pk}", headers={"HX-Request": "true"})
        assert "Unbekanntes Formular" in response.text
        assert "209000000000009" in response.text

    def test_antwortet_mit_404_fuer_unbekannte_leads(self, client):
        assert client.get("/leads/999").status_code == 404

    def test_ruft_einen_fehlgeschlagenen_lead_erneut_ab(self, client, graph):
        lead = make_lead(
            "6001", fetch_status=Lead.FetchStatus.FAILED, fetch_error_code="token_invalid"
        )
        graph.routes["GET /6001"] = lead_response("6001")

        response = client.post(f"/leads/{lead.pk}/abrufen", headers={"HX-Request": "true"})

        assert response.status_code == 200
        lead.refresh_from_db()
        assert lead.fetch_status == Lead.FetchStatus.FETCHED
        assert lead.full_name == "Erika Mustermann"
        events = json.loads(response["HX-Trigger"])
        assert events["toast"]["tone"] == "success"
        assert "leads-changed" in events

    def test_meldet_einen_erneut_fehlgeschlagenen_abruf(self, client, graph):
        lead = make_lead("6002", fetch_status=Lead.FetchStatus.FAILED)
        graph.routes["GET /6002"] = graph_error(190, "Invalid token")
        response = client.post(f"/leads/{lead.pk}/abrufen", headers={"HX-Request": "true"})
        assert response.status_code == 200
        assert json.loads(response["HX-Trigger"])["toast"]["tone"] == "error"
        assert "Formularangaben konnten nicht abgerufen werden" in response.text

    def test_wiederholt_alle_fehlgeschlagenen_abrufe(self, client, graph):
        make_lead("6003", fetch_status=Lead.FetchStatus.FAILED)
        make_lead("6004", fetch_status=Lead.FetchStatus.FAILED)
        graph.routes["GET /6003"] = lead_response("6003")
        graph.routes["GET /6004"] = graph_error(100, "Does not exist", 33)

        response = client.post("/leads/abrufen", headers={"HX-Request": "true"})

        assert response.status_code == 204
        assert json.loads(response["HX-Trigger"])["toast"]["title"] == "1 von 2 Leads abgerufen"

    def test_aktionen_nur_per_post(self, client):
        lead = make_lead("6005")
        assert client.get(f"/leads/{lead.pk}/abrufen").status_code == 405


class TestUebersicht:
    def test_zeigt_kennzahlen_je_kampagne(self, client, leads):
        response = client.get("/")
        assert response.status_code == 200
        t = response.context["totals"]
        assert (t.all, t.unassigned, t.failed) == (4, 1, 1)
        assert t.by_campaign == {"kampagne-a": 2, "kampagne-b": 1}
        assert t.unassigned_by_reason["unknown_form"] == 1
        assert "Eingang pro Tag" in response.text

    def test_zeigt_den_leerzustand_ohne_leads(self, client):
        response = client.get("/")
        assert "Noch keine Leads" in response.text
        assert "Test-Lead senden" in response.text

    def test_merkt_sich_den_zeitraum(self, client, leads):
        client.get("/?tage=30")
        assert client.get("/").context["days"] == 30
        assert client.get("/?tage=12345").context["days"] == 14

    def test_zaehlt_leads_pro_tag_in_der_zeitzone_des_dashboards(self, settings):
        berlin = ZoneInfo("Europe/Berlin")
        now = datetime(2026, 12, 10, 12, 0, tzinfo=berlin)
        # 23:30 Uhr deutscher Zeit am 8.12. ist in UTC noch der 8.12., 00:30 Uhr am 9.12. in UTC der 8.12.
        make_lead("t1", received_at=datetime(2026, 12, 8, 23, 30, tzinfo=berlin))
        make_lead("t2", received_at=datetime(2026, 12, 9, 0, 30, tzinfo=berlin))
        make_lead("t3", campaign=None, received_at=datetime(2026, 12, 10, 8, 0, tzinfo=berlin))
        make_lead("alt", received_at=datetime(2026, 12, 6, 12, 0, tzinfo=berlin))

        result = activity(3, now=now)

        assert [str(day.date) for day in result.days] == ["2026-12-08", "2026-12-09", "2026-12-10"]
        assert [day.counts for day in result.days] == [
            {"kampagne-a": 1},
            {"kampagne-a": 1},
            {"unassigned": 1},
        ]
        assert result.previous == 1

    def test_letzte_24_stunden(self, leads):
        make_lead("alt", minutes_ago=60 * 25)
        assert totals().last24h == 4


class TestLiveAktualisierung:
    def test_antwortet_ohne_aenderung_mit_204(self, client, leads):
        marker = client.get("/teile/live").context["marker"]
        assert client.get(f"/teile/live?stand={marker}").status_code == 204

    def test_meldet_neue_leads_mit_hinweis(self, client, leads):
        marker = client.get("/teile/live").context["marker"]
        new = make_lead("neu", full_name="Neue Anfrage", campaign="kampagne-b")

        response = client.get(f"/teile/live?stand={marker}")

        assert response.status_code == 200
        events = json.loads(response["HX-Trigger"])
        assert events["leads-changed"]["new"] == [new.pk]
        assert events["toast"]["title"] == "Neuer Lead: Neue Anfrage"
        assert events["toast"]["text"] == "Kampagne B"
        assert f"stand={response.context['marker']}" in response.text

    def test_meldet_auch_aktualisierte_leads(self, client, leads):
        marker = client.get("/teile/live").context["marker"]
        lead = leads[0]
        lead.updated_at = timezone.now() + timedelta(seconds=5)
        lead.save()
        events = json.loads(client.get(f"/teile/live?stand={marker}")["HX-Trigger"])
        assert events["leads-changed"]["new"] == []
        assert "toast" not in events


class TestVerbindung:
    def test_zeigt_den_status_und_die_zuordnung(self, client):
        response = client.get("/verbindung")
        assert response.status_code == 200
        assert "Handlungsbedarf" in response.text  # kein Seiten-Token konfiguriert
        assert "META_PAGE_ACCESS_TOKEN" in response.text
        assert "Formular A" in response.text

    def test_meldet_fehler_beim_abonnieren_verstaendlich(self, client, graph):
        graph.routes["GET /me"] = {"id": PAGE_ID}
        graph.routes[f"POST /{PAGE_ID}/subscribed_apps"] = graph_error(
            200, "Requires pages_manage_metadata"
        )
        response = client.post("/verbindung/abonnieren", headers={"HX-Request": "true"})
        toast = json.loads(response["HX-Trigger"])["toast"]
        assert toast["tone"] == "error"
        assert "Berechtigung" in toast["text"]

    def test_hinweise_zeigen_probleme_und_fehlgeschlagene_abrufe(self, client, leads):
        response = client.get("/teile/hinweise")
        assert "Meta-Anbindung: Konfiguration" in response.text
        assert "1 Lead konnte nicht vollständig abgerufen werden" in response.text


class TestBetrieb:
    def test_health_meldet_status_und_fehlende_konfiguration(self, client):
        body = client.get("/api/health").json()
        assert body["status"] == "ok"
        assert body["meta"]["missing"] == ["META_PAGE_ACCESS_TOKEN"]
        assert body["campaigns"] == {"configured": True, "count": 2}

    def test_liefert_die_datenschutzseite_ohne_anmeldung(self, client, settings):
        settings.DASHBOARD_AUTH = ("admin", "geheim")
        response = client.get("/datenschutz.html")
        assert response.status_code == 200


class TestAnmeldung:
    @pytest.fixture(autouse=True)
    def auth(self, settings):
        settings.DASHBOARD_AUTH = ("admin", "geheim")

    def header(self, user: str, password: str) -> dict:
        token = base64.b64encode(f"{user}:{password}".encode()).decode()
        return {"Authorization": f"Basic {token}"}

    def test_verlangt_anmeldung_fuer_das_dashboard(self, client):
        response = client.get("/leads")
        assert response.status_code == 401
        assert response["WWW-Authenticate"].startswith("Basic")

    def test_lehnt_falsche_zugangsdaten_ab_und_akzeptiert_richtige(self, client):
        assert client.get("/", headers=self.header("admin", "falsch")).status_code == 401
        assert client.get("/", headers=self.header("admin", "geheim")).status_code == 200

    def test_laesst_health_check_und_webhook_ohne_anmeldung_durch(self, client):
        assert client.get("/api/health").status_code == 200
        # Der Webhook antwortet selbst (hier 403 wegen fehlender Parameter), nicht die Anmeldung.
        assert client.get("/webhooks/meta").status_code == 403
