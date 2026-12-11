"""Konfiguration aus Umgebungsvariablen (lokal über `.env`, in Docker über `env_file`).

Zugangsdaten stehen nie im Code. Die Meta-Werte sind optional: Der Dienst startet auch
ohne sie und zeigt im Dashboard, was fehlt, statt beim Start abzustürzen.
"""

import re
import secrets
from collections.abc import Mapping
from dataclasses import dataclass


class ConfigError(Exception):
    def __init__(self, issues: list[str]):
        self.issues = issues
        super().__init__("Ungültige Konfiguration:\n" + "\n".join(f"  - {i}" for i in issues))


@dataclass(frozen=True)
class MetaSettings:
    app_id: str | None
    app_secret: str | None
    verify_token: str | None
    page_access_token: str | None
    graph_api_version: str


@dataclass(frozen=True)
class AppConfig:
    debug: bool
    secret_key: str
    allowed_hosts: list[str]
    csrf_trusted_origins: list[str]
    time_zone: str
    log_level: str
    database_path: str
    campaigns_config_path: str
    meta: MetaSettings
    dashboard_auth: tuple[str, str] | None


LOG_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}


def load_config(env: Mapping[str, str]) -> AppConfig:
    issues: list[str] = []

    def get(key: str, default: str | None = None) -> str | None:
        # Leere Werte aus der .env (`KEY=`) zählen als „nicht gesetzt“.
        value = (env.get(key) or "").strip()
        return value or default

    debug = (get("DJANGO_DEBUG", "false") or "").lower() in {"1", "true", "yes"}

    secret_key = get("DJANGO_SECRET_KEY")
    if not secret_key:
        if not debug:
            issues.append("DJANGO_SECRET_KEY: muss gesetzt sein (z. B. openssl rand -hex 32)")
        secret_key = secrets.token_hex(32)

    app_id = get("META_APP_ID")
    if app_id and not app_id.isdigit():
        issues.append("META_APP_ID: muss die numerische App-ID sein")

    graph_api_version = get("META_GRAPH_API_VERSION", "v27.0") or "v27.0"
    if not re.fullmatch(r"v\d+\.\d+", graph_api_version):
        issues.append('META_GRAPH_API_VERSION: Format muss z. B. "v27.0" sein')

    log_level = (get("LOG_LEVEL", "INFO") or "INFO").upper()
    if log_level not in LOG_LEVELS:
        issues.append(f"LOG_LEVEL: erlaubt sind {', '.join(sorted(LOG_LEVELS))}")

    user, password = get("DASHBOARD_USER"), get("DASHBOARD_PASSWORD")
    if bool(user) != bool(password):
        issues.append(
            "DASHBOARD_PASSWORD: DASHBOARD_USER und DASHBOARD_PASSWORD nur gemeinsam setzen"
        )

    # Öffentliche Hostnamen: der ngrok-Tunnel lokal, die eigene Domain in Produktion.
    public_hosts = [h for h in (get("NGROK_DOMAIN"), get("DOMAIN")) if h]
    extra_hosts = [h.strip() for h in (get("ALLOWED_HOSTS") or "").split(",") if h.strip()]
    allowed_hosts = ["localhost", "127.0.0.1", "[::1]", *public_hosts, *extra_hosts]

    if issues:
        raise ConfigError(issues)

    return AppConfig(
        debug=debug,
        secret_key=secret_key,
        allowed_hosts=allowed_hosts,
        csrf_trusted_origins=[f"https://{host}" for host in [*public_hosts, *extra_hosts]],
        time_zone=get("TIME_ZONE", "Europe/Berlin") or "Europe/Berlin",
        log_level=log_level,
        database_path=get("DATABASE_PATH", "./data/leadflow.sqlite3") or "",
        campaigns_config_path=get("CAMPAIGNS_CONFIG_PATH", "./config/campaigns.json") or "",
        meta=MetaSettings(
            app_id=app_id,
            app_secret=get("META_APP_SECRET"),
            verify_token=get("META_VERIFY_TOKEN"),
            page_access_token=get("META_PAGE_ACCESS_TOKEN"),
            graph_api_version=graph_api_version,
        ),
        dashboard_auth=(user, password) if user and password else None,
    )


def missing_meta_settings(meta: MetaSettings) -> list[str]:
    """Welche Meta-Zugangsdaten fehlen? Erscheint im Health-Check und im Dashboard."""
    required = {
        "META_APP_SECRET": meta.app_secret,
        "META_VERIFY_TOKEN": meta.verify_token,
        "META_PAGE_ACCESS_TOKEN": meta.page_access_token,
    }
    return [key for key, value in required.items() if not value]
