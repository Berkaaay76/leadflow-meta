import os
import sys
from pathlib import Path

from dotenv import load_dotenv

from leadflow.env import ConfigError, load_config

BASE_DIR = Path(__file__).resolve().parent.parent

# Lokal steht die Konfiguration in `.env`; bereits gesetzte Variablen haben Vorrang.
env_file = os.environ.get("LEADFLOW_ENV_FILE", str(BASE_DIR / ".env"))
if env_file:
    load_dotenv(env_file, override=False)

try:
    config = load_config(os.environ)
except ConfigError as error:
    sys.exit(str(error))

DEBUG = config.debug
SECRET_KEY = config.secret_key
ALLOWED_HOSTS = config.allowed_hosts
CSRF_TRUSTED_ORIGINS = config.csrf_trusted_origins

# Hinter Caddy bzw. ngrok kommt die Anfrage per HTTPS an, der Container sieht nur HTTP.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    "django_htmx",
    "leads",
    "meta",
    "dashboard",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "leadflow.middleware.DashboardBasicAuthMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "django_htmx.middleware.HtmxMiddleware",
]

ROOT_URLCONF = "leadflow.urls"
WSGI_APPLICATION = "leadflow.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "dashboard.context.dashboard",
            ],
        },
    },
]

DATABASE_PATH = Path(config.database_path)
DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": DATABASE_PATH,
        "OPTIONS": {
            # WAL erlaubt Lesen während eines Schreibvorgangs (Webhook + Dashboard gleichzeitig).
            "init_command": "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;",
            "transaction_mode": "IMMEDIATE",
            "timeout": 20,
        },
    }
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

LANGUAGE_CODE = "de"
TIME_ZONE = config.time_zone
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
# Dateien, die unter festen Pfaden erreichbar sein müssen (Datenschutz-URL für Meta, Favicon).
WHITENOISE_ROOT = BASE_DIR / "public"
STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"
        if not DEBUG
        else "django.contrib.staticfiles.storage.StaticFilesStorage"
    },
}

# --- leadflow -------------------------------------------------------------------------

META = config.meta
CAMPAIGNS_CONFIG_PATH = config.campaigns_config_path
DASHBOARD_AUTH = config.dashboard_auth
# Pfade, die Meta und Docker ohne Dashboard-Login erreichen müssen.
PUBLIC_PATH_PREFIXES = ("/webhooks/", "/api/health", "/datenschutz", "/static/", "/favicon")

# Tests setzen einen httpx.MockTransport ein, damit nie echte Meta-Aufrufe passieren.
META_GRAPH_TRANSPORT = None
META_GRAPH_RETRY_DELAYS = (0.5, 2.0)
META_STATUS_CACHE_SECONDS = 60
# Leads werden im Hintergrund bei Meta abgerufen; Tests rufen synchron ab.
LEAD_FETCH_INLINE = False

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"redact_secrets": {"()": "leadflow.log_redaction.RedactSecretsFilter"}},
    "formatters": {
        "plain": {
            "format": "%(asctime)s %(levelname)-7s %(name)s  %(message)s",
            "datefmt": "%H:%M:%S",
        }
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "plain",
            "filters": ["redact_secrets"],
        }
    },
    "root": {"handlers": ["console"], "level": config.log_level},
    "loggers": {
        "django": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "django.server": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "httpx": {"level": "WARNING"},
    },
}
