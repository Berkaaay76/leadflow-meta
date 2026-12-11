"""Anforderung 5 – Formular A → Kampagne A, Formular B → Kampagne B, alles andere „nicht zugeordnet“."""

import pytest

from leadflow.env import ConfigError
from leads.campaigns import load_campaign_config, parse_campaign_config, resolve_campaign
from leads.models import Lead

from .conftest import (
    CAMPAIGNS,
    FOREIGN_PAGE_ID,
    FORM_A,
    FORM_B,
    PAGE_ID,
    UNKNOWN_FORM,
    leadgen_payload,
    post_webhook,
)

CONFIG = parse_campaign_config(CAMPAIGNS)


class TestResolveCampaign:
    def test_ordnet_formular_a_der_kampagne_a_zu(self):
        assignment = resolve_campaign(PAGE_ID, FORM_A, CONFIG)
        assert (assignment.campaign_key, assignment.campaign_name) == ("kampagne-a", "Kampagne A")
        assert assignment.form_name == "Formular A"
        assert assignment.unassigned_reason is None

    def test_ordnet_formular_b_der_kampagne_b_zu(self):
        assert resolve_campaign(PAGE_ID, FORM_B, CONFIG).campaign_key == "kampagne-b"

    def test_markiert_ein_unbekanntes_formular_als_nicht_zugeordnet(self):
        assignment = resolve_campaign(PAGE_ID, UNKNOWN_FORM, CONFIG)
        assert not assignment.assigned
        assert assignment.unassigned_reason == "unknown_form"

    def test_markiert_leads_einer_fremden_seite_als_nicht_zugeordnet(self):
        assignment = resolve_campaign(FOREIGN_PAGE_ID, UNKNOWN_FORM, CONFIG)
        assert assignment.unassigned_reason == "foreign_page"

    def test_vertraut_einer_fremden_seite_auch_mit_bekannter_formular_id_nicht(self):
        assignment = resolve_campaign(FOREIGN_PAGE_ID, FORM_A, CONFIG)
        assert not assignment.assigned
        assert assignment.unassigned_reason == "foreign_page"

    def test_markiert_alles_als_nicht_zugeordnet_solange_keine_konfiguration_existiert(self):
        assert resolve_campaign(PAGE_ID, FORM_A, None).unassigned_reason == "not_configured"


class TestKonfiguration:
    def campaigns(self, *forms_per_campaign):
        return {
            "pageId": PAGE_ID,
            "campaigns": [
                {"key": f"k-{i}", "name": f"K {i}", "forms": [{"id": f, "name": f} for f in forms]}
                for i, forms in enumerate(forms_per_campaign)
            ],
        }

    def test_lehnt_ein_formular_ab_das_mehreren_kampagnen_zugeordnet_ist(self):
        with pytest.raises(ConfigError, match="mehreren Kampagnen"):
            parse_campaign_config(self.campaigns([FORM_A], [FORM_A]))

    def test_lehnt_nicht_numerische_ids_ab(self):
        with pytest.raises(ConfigError, match="numerische Meta-ID"):
            parse_campaign_config(self.campaigns(["formular-a"]))

    def test_lehnt_doppelte_kampagnen_keys_ab(self):
        data = self.campaigns([FORM_A], [FORM_B])
        data["campaigns"][1]["key"] = "k-0"
        with pytest.raises(ConfigError, match="doppelt"):
            parse_campaign_config(data)

    def test_fehlende_datei_bedeutet_keine_konfiguration(self, tmp_path):
        assert load_campaign_config(tmp_path / "fehlt.json") is None

    def test_kaputtes_json_bricht_mit_verstaendlicher_meldung_ab(self, tmp_path):
        path = tmp_path / "campaigns.json"
        path.write_text("{ kaputt")
        with pytest.raises(ConfigError, match="kein gültiges JSON"):
            load_campaign_config(path)


@pytest.mark.django_db
class TestZuordnungBeimWebhookEingang:
    @pytest.mark.parametrize(
        ("change", "campaign", "reason"),
        [
            ({"form_id": FORM_A}, "kampagne-a", None),
            ({"form_id": FORM_B}, "kampagne-b", None),
            ({"form_id": UNKNOWN_FORM}, None, "unknown_form"),
            ({"form_id": FORM_A, "page_id": FOREIGN_PAGE_ID}, None, "foreign_page"),
        ],
    )
    def test_speichert_die_zuordnung_am_lead(self, client, change, campaign, reason):
        post_webhook(client, leadgen_payload({"leadgen_id": "4001", **change}))
        lead = Lead.objects.get(leadgen_id="4001")
        assert lead.campaign_key == campaign
        assert lead.unassigned_reason == reason

    def test_ohne_konfiguration_landet_jeder_lead_bei_nicht_zugeordnet(self, client, no_campaigns):
        post_webhook(client, leadgen_payload({"leadgen_id": "4002"}))
        assert Lead.objects.get().unassigned_reason == "not_configured"
