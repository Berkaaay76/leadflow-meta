"""Konfiguration aus Umgebungsvariablen."""

import pytest

from leadflow.env import ConfigError, load_config, missing_meta_settings

BASE = {"DJANGO_SECRET_KEY": "x"}


def test_setzt_sinnvolle_standardwerte():
    config = load_config(BASE)
    assert config.debug is False
    assert config.time_zone == "Europe/Berlin"
    assert config.meta.graph_api_version == "v27.0"
    assert config.dashboard_auth is None
    assert "localhost" in config.allowed_hosts


def test_behandelt_leere_werte_wie_nicht_gesetzt():
    config = load_config({**BASE, "META_APP_SECRET": "", "META_GRAPH_API_VERSION": " "})
    assert config.meta.app_secret is None
    assert config.meta.graph_api_version == "v27.0"


def test_meldet_fehlende_meta_zugangsdaten():
    config = load_config({**BASE, "META_APP_SECRET": "s"})
    assert missing_meta_settings(config.meta) == ["META_VERIFY_TOKEN", "META_PAGE_ACCESS_TOKEN"]


def test_lehnt_ungueltige_werte_mit_lesbarer_fehlermeldung_ab():
    with pytest.raises(ConfigError) as caught:
        load_config({"META_APP_ID": "abc", "META_GRAPH_API_VERSION": "27", "LOG_LEVEL": "laut"})
    message = str(caught.value)
    assert "DJANGO_SECRET_KEY" in message
    assert "META_APP_ID" in message
    assert "META_GRAPH_API_VERSION" in message
    assert "LOG_LEVEL" in message


def test_braucht_im_entwicklungsmodus_keinen_secret_key():
    assert load_config({"DJANGO_DEBUG": "true"}).secret_key


def test_verlangt_benutzer_und_passwort_nur_gemeinsam():
    with pytest.raises(ConfigError, match="nur gemeinsam"):
        load_config({**BASE, "DASHBOARD_USER": "admin"})
    config = load_config({**BASE, "DASHBOARD_USER": "admin", "DASHBOARD_PASSWORD": "geheim"})
    assert config.dashboard_auth == ("admin", "geheim")


def test_erlaubt_die_oeffentlichen_hostnamen():
    config = load_config(
        {**BASE, "NGROK_DOMAIN": "abc.ngrok-free.app", "DOMAIN": "leads.example.com"}
    )
    assert {"abc.ngrok-free.app", "leads.example.com"} <= set(config.allowed_hosts)
    assert "https://leads.example.com" in config.csrf_trusted_origins
