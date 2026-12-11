"""Prüft, ob die Verbindung zu Meta vollständig eingerichtet ist.

Das sind genau die Fragen, die man sich stellt, wenn keine Leads ankommen:

1. Ist alles konfiguriert?                (App Secret, Verify Token, Seiten-Token)
2. Ist der Token gültig?                  (nicht abgelaufen, Seiten-Token, alle Rechte)
3. Gehört der Token zur richtigen Seite?  (passt zu config/campaigns.json)
4. Kennt Meta unsere Webhook-URL?         (App-Abo für Objekt `page`, Feld `leadgen`)
5. Ist die App für die Seite abonniert?   (subscribed_apps mit Feld `leadgen`)

Das Ergebnis zeigt die Seite „Verbindung“ im Dashboard und `python manage.py meta_check`.
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from leadflow.env import missing_meta_settings
from leads.campaigns import CampaignConfig, get_campaign_config
from meta.graph import GraphClient, describe_error, page_client

REQUIRED_PERMISSIONS = (
    "leads_retrieval",
    "pages_manage_metadata",
    "pages_show_list",
    "pages_read_engagement",
    "pages_manage_ads",
)
EXPIRY_WARNING_DAYS = 7
CACHE_KEY = "meta-status"
TOKEN_SKIPPED = "Übersprungen, weil der Token nicht geprüft werden konnte."


@dataclass
class StatusCheck:
    id: str
    state: str  # ok | warning | error | skipped
    title: str
    message: str
    hint: str | None = None


@dataclass
class MetaStatus:
    state: str
    checked_at: datetime
    page: dict | None
    checks: list[StatusCheck] = field(default_factory=list)

    @property
    def first_error(self) -> StatusCheck | None:
        return next((check for check in self.checks if check.state == "error"), None)


def get_status(refresh: bool = False) -> MetaStatus:
    """Zwischengespeichert, damit nicht jeder Seitenaufruf die Graph API belastet."""
    if not refresh:
        cached = cache.get(CACHE_KEY)
        if cached is not None:
            return cached
    status = StatusChecker(page_client(), get_campaign_config()).run()
    cache.set(CACHE_KEY, status, settings.META_STATUS_CACHE_SECONDS)
    return status


def subscribe_page() -> str:
    """Abonniert die App für `leadgen`-Webhooks der Seite, zu der der Token gehört."""
    client = page_client()
    if client is None:
        raise RuntimeError("META_PAGE_ACCESS_TOKEN fehlt")
    page = client.get("me", {"fields": "id"})
    client.post(f"{page['id']}/subscribed_apps", {"subscribed_fields": "leadgen"})
    cache.delete(CACHE_KEY)
    return page["id"]


class StatusChecker:
    def __init__(self, client: GraphClient | None, campaigns: CampaignConfig | None):
        self.client = client
        self.campaigns = campaigns
        self.meta = settings.META

    @property
    def app_token(self) -> str:
        return f"{self.meta.app_id}|{self.meta.app_secret}"

    def run(self) -> MetaStatus:
        checks = [self.check_config()]
        token_check, page = self.check_token()
        checks.append(token_check)
        checks.append(self.check_page(page) if page else skipped("page", "Seite", TOKEN_SKIPPED))
        checks.append(self.check_callback())
        checks.append(
            self.check_subscription(page["id"])
            if page
            else skipped("subscription", "Seiten-Abo", TOKEN_SKIPPED)
        )
        states = {check.state for check in checks}
        overall = "error" if "error" in states else "warning" if "warning" in states else "ok"
        return MetaStatus(overall, timezone.now(), page, checks)

    def check_config(self) -> StatusCheck:
        missing = missing_meta_settings(self.meta)
        if missing:
            return StatusCheck(
                "config",
                "error",
                "Konfiguration",
                f"Es fehlen: {', '.join(missing)}.",
                "Werte in der .env eintragen (Anleitung: docs/meta-setup.md) und den Dienst neu starten.",
            )
        if self.campaigns is None:
            return StatusCheck(
                "config",
                "warning",
                "Konfiguration",
                "Keine Kampagnen-Konfiguration – alle Leads werden als „nicht zugeordnet“ markiert.",
                "config/campaigns.example.json nach config/campaigns.json kopieren und IDs eintragen.",
            )
        return StatusCheck(
            "config",
            "ok",
            "Konfiguration",
            f"Alle Zugangsdaten gesetzt, {len(self.campaigns.campaigns)} Kampagnen konfiguriert.",
        )

    def check_token(self) -> tuple[StatusCheck, dict | None]:
        title = "Zugangsschlüssel"
        if self.client is None:
            return StatusCheck(
                "token",
                "error",
                title,
                "Kein Page Access Token konfiguriert – Leads können nicht abgerufen werden.",
                "Token mit „python manage.py meta_token“ erzeugen und als META_PAGE_ACCESS_TOKEN eintragen.",
            ), None

        # Funktioniert der Token überhaupt, und zu welcher Seite gehört er?
        try:
            me = self.client.get("me", {"fields": "id,name"})
        except Exception as error:
            kind, message = describe_error(error)
            hint = (
                "App-Dashboard öffnen und die Warnungen der App prüfen."
                if kind == "app_blocked"
                else "Neuen Token mit „python manage.py meta_token“ erzeugen."
            )
            return StatusCheck("token", "error", title, message, hint), None
        page = {"id": str(me["id"]), "name": me.get("name")}

        # Typ, Ablauf und Rechte lassen sich nur mit einem App-Token prüfen.
        if not self.meta.app_id or not self.meta.app_secret:
            return StatusCheck(
                "token",
                "warning",
                title,
                "Token funktioniert. Ablaufdatum und Berechtigungen können ohne META_APP_ID nicht geprüft werden.",
                "META_APP_ID in der .env eintragen (App-Dashboard → App-Einstellungen → Allgemeines).",
            ), page

        try:
            debug = self.client.get(
                "debug_token",
                {"input_token": self.meta.page_access_token},
                access_token=self.app_token,
            )["data"]
        except Exception as error:
            return StatusCheck(
                "token",
                "warning",
                title,
                f"Token funktioniert, Details konnten aber nicht geprüft werden: {describe_error(error)[1]}",
                "META_APP_ID und META_APP_SECRET prüfen.",
            ), page

        return self.evaluate_token(debug), page

    def evaluate_token(self, debug: dict) -> StatusCheck:
        def check(state: str, message: str, hint: str | None = None) -> StatusCheck:
            return StatusCheck("token", state, "Zugangsschlüssel", message, hint)

        new_token = "Neuen Token mit „python manage.py meta_token“ erzeugen."
        if not debug.get("is_valid"):
            reason = (debug.get("error") or {}).get("message") or "unbekannter Grund"
            return check("error", f"Token ist ungültig: {reason}.", new_token)
        if debug.get("app_id") and debug["app_id"] != self.meta.app_id:
            return check(
                "error",
                f"Token wurde für eine andere App ({debug['app_id']}) ausgestellt, nicht für META_APP_ID.",
                "Im Graph API Explorer die richtige App auswählen und den Token neu erzeugen.",
            )
        if debug.get("type") and debug["type"] != "PAGE":
            return check(
                "error",
                f"Token ist vom Typ „{debug['type']}“ – für den Lead-Abruf wird ein Seiten-Token (PAGE) gebraucht.",
                "Mit „python manage.py meta_token“ den Seiten-Token aus /me/accounts holen.",
            )

        granted = set(debug.get("scopes") or [])
        missing = [p for p in REQUIRED_PERMISSIONS if p not in granted]
        if missing:
            return check(
                "error",
                f"Es fehlen Berechtigungen: {', '.join(missing)}.",
                "Im Graph API Explorer die fehlenden Berechtigungen hinzufügen und den Token neu erzeugen.",
            )

        expires_at = debug.get("expires_at") or 0
        if expires_at > 0:
            expiry = datetime.fromtimestamp(expires_at, tz=UTC)
            days_left = (expiry - timezone.now()).total_seconds() / 86_400
            return check(
                "warning" if days_left < EXPIRY_WARNING_DAYS else "ok",
                f"Token gültig, alle Berechtigungen vorhanden. Läuft ab am {expiry:%d.%m.%Y}.",
                "Für den Dauerbetrieb einen Seiten-Token ohne Ablaufdatum verwenden "
                "(„python manage.py meta_token“).",
            )
        return check("ok", "Seiten-Token gültig, läuft nicht ab, alle Berechtigungen vorhanden.")

    def check_page(self, page: dict) -> StatusCheck:
        expected = self.campaigns.page_id if self.campaigns else None
        label = f"„{page['name']}“ ({page['id']})" if page.get("name") else page["id"]
        if expected and expected != page["id"]:
            return StatusCheck(
                "page",
                "error",
                "Seite",
                f"Der Token gehört zur Seite {label}, die Kampagnen sind aber für Seite {expected} konfiguriert.",
                "pageId in config/campaigns.json oder den Token anpassen.",
            )
        return StatusCheck("page", "ok", "Seite", f"Token gehört zur Seite {label}.")

    def check_callback(self) -> StatusCheck:
        """Ist im Webhooks-Produkt der App `page`/`leadgen` mit einer URL eingerichtet?"""
        title = "Webhook-URL"
        if self.client is None or not self.meta.app_id or not self.meta.app_secret:
            return skipped(
                "callback",
                title,
                "Übersprungen – dafür werden META_APP_ID und META_APP_SECRET benötigt.",
            )
        try:
            subscriptions = self.client.get(
                f"{self.meta.app_id}/subscriptions", access_token=self.app_token
            )["data"]
        except Exception as error:
            return StatusCheck("callback", "warning", title, describe_error(error)[1])

        page_sub = next((s for s in subscriptions if s.get("object") == "page"), None)
        fields = [
            f if isinstance(f, str) else f.get("name") for f in (page_sub or {}).get("fields", [])
        ]
        if not page_sub or "leadgen" not in fields:
            return StatusCheck(
                "callback",
                "error",
                title,
                "Im Webhooks-Produkt der App ist das Objekt „Page“ mit dem Feld „leadgen“ nicht abonniert.",
                "App-Dashboard → Webhooks → „Page“ → Callback-URL …/webhooks/meta eintragen und "
                "„leadgen“ abonnieren (docs/meta-setup.md, Schritt 9).",
            )
        url = page_sub.get("callback_url") or "die Callback-URL"
        if page_sub.get("active") is False:
            return StatusCheck(
                "callback",
                "error",
                title,
                f"Das Webhook-Abo für {url} ist deaktiviert.",
                "Im App-Dashboard unter Webhooks die Callback-URL erneut bestätigen.",
            )
        return StatusCheck("callback", "ok", title, f"Meta sendet leadgen-Webhooks an {url}.")

    def check_subscription(self, page_id: str) -> StatusCheck:
        title = "Seiten-Abo"
        hint = "App für die Seite abonnieren: „Seite jetzt abonnieren“ auf der Seite Verbindung."
        try:
            apps = self.client.get(f"{page_id}/subscribed_apps")["data"]
        except Exception as error:
            return StatusCheck("subscription", "warning", title, describe_error(error)[1])

        app_id = self.meta.app_id
        app = (
            next((a for a in apps if a.get("id") == app_id), None)
            if app_id
            else (apps or [None])[0]
        )
        if app is None:
            return StatusCheck(
                "subscription",
                "error",
                title,
                "Die App ist nicht für die Seite abonniert – Meta sendet keine Lead-Webhooks.",
                hint,
            )
        subscribed = app.get("subscribed_fields")
        if subscribed is not None and "leadgen" not in subscribed:
            return StatusCheck(
                "subscription",
                "error",
                title,
                "Die App ist abonniert, aber nicht für das Feld „leadgen“ "
                f"(abonniert: {', '.join(subscribed) or 'nichts'}).",
                hint,
            )
        return StatusCheck(
            "subscription", "ok", title, "App ist für leadgen-Webhooks der Seite abonniert."
        )


def skipped(check_id: str, title: str, message: str) -> StatusCheck:
    return StatusCheck(check_id, "skipped", title, message)
