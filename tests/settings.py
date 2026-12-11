"""Einstellungen für die Tests: keine .env, keine echten Zugangsdaten, keine Graph-API-Aufrufe."""

import os
import tempfile
from pathlib import Path

# Nichts aus der lokalen Umgebung soll in die Tests durchschlagen.
for key in list(os.environ):
    if key.startswith(("META_", "DASHBOARD_", "DJANGO_", "NGROK_")) or key in {
        "DATABASE_PATH",
        "CAMPAIGNS_CONFIG_PATH",
        "TIME_ZONE",
        "ALLOWED_HOSTS",
        "DOMAIN",
    }:
        del os.environ[key]

os.environ.update(
    {
        "LEADFLOW_ENV_FILE": "",
        "DJANGO_SECRET_KEY": "tests-only-secret-key",
        "DATABASE_PATH": "./data/test.sqlite3",
        "CAMPAIGNS_CONFIG_PATH": "./config/does-not-exist.json",
        "TIME_ZONE": "Europe/Berlin",
    }
)

from leadflow.settings import *  # noqa: E402, F403

ALLOWED_HOSTS = ["testserver", "localhost"]
# Eine Datei statt In-Memory: Der Test für gleichzeitige Webhooks braucht mehrere Verbindungen.
DATABASES["default"]["TEST"] = {"NAME": str(Path(tempfile.gettempdir()) / "leadflow-tests.sqlite3")}  # noqa: F405
LEAD_FETCH_INLINE = True
META_GRAPH_RETRY_DELAYS = (0, 0)
STORAGES = {"staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}}
LOGGING = {"version": 1, "disable_existing_loggers": False, "root": {"level": "CRITICAL"}}
WHITENOISE_AUTOREFRESH = True  # kein collectstatic nötig
