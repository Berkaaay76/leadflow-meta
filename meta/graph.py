"""Schlanker Client für die Meta Graph API.

- Zugangsschlüssel gehen als `Authorization: Bearer` raus, nie in die URL. So landen sie
  weder in Logs noch in Proxy-Protokollen.
- Mit App Secret wird jeder Aufruf zusätzlich per `appsecret_proof` signiert. Ist in der App
  „App-Geheimcode verlangen“ aktiv, reicht ein gestohlener Token allein dann nicht.
- Vorübergehende Fehler (Netzwerk, 5xx, `is_transient`) werden mit Pause wiederholt.
"""

import hashlib
import hmac
import time
from typing import Any

import httpx
from django.conf import settings

BASE_URL = "https://graph.facebook.com"
_UNSET: Any = object()


class GraphApiError(Exception):
    """Fehler, den die Graph API gemeldet hat – oder ein Netzwerkfehler (`status` 0)."""

    def __init__(
        self,
        message: str,
        status: int,
        code: int | None = None,
        subcode: int | None = None,
        is_transient: bool = False,
    ):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.subcode = subcode
        self.is_transient = is_transient

    @property
    def is_network_error(self) -> bool:
        return self.status == 0

    @property
    def retryable(self) -> bool:
        # Code 1/2 sind laut Meta „unbekannt/vorübergehend“.
        return (
            self.is_network_error or self.is_transient or self.status >= 500 or self.code in (1, 2)
        )


def appsecret_proof(access_token: str, app_secret: str) -> str:
    return hmac.new(app_secret.encode(), access_token.encode(), hashlib.sha256).hexdigest()


class GraphClient:
    def __init__(
        self,
        access_token: str | None,
        *,
        app_secret: str | None = None,
        api_version: str | None = None,
        transport: httpx.BaseTransport | None = None,
        retry_delays: tuple[float, ...] | None = None,
        timeout: float = 10.0,
    ):
        self.access_token = access_token
        self.app_secret = app_secret
        self.api_version = api_version or settings.META.graph_api_version
        self.retry_delays = (
            retry_delays if retry_delays is not None else settings.META_GRAPH_RETRY_DELAYS
        )
        self._http = httpx.Client(
            base_url=BASE_URL,
            transport=transport or settings.META_GRAPH_TRANSPORT,
            timeout=timeout,
        )

    def get(self, path: str, params: dict | None = None, *, access_token=_UNSET) -> dict:
        return self._request("GET", path, params or {}, access_token)

    def post(self, path: str, params: dict | None = None, *, access_token=_UNSET) -> dict:
        return self._request("POST", path, params or {}, access_token)

    def delete(self, path: str, params: dict | None = None, *, access_token=_UNSET) -> dict:
        return self._request("DELETE", path, params or {}, access_token)

    def _request(self, method: str, path: str, params: dict, access_token) -> dict:
        """`access_token=None` ruft ohne Token auf (Token-Tausch), sonst gilt der Standard-Token."""
        token = self.access_token if access_token is _UNSET else access_token
        params = {key: value for key, value in params.items() if value is not None}
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
            # App-Tokens (`app_id|app_secret`) brauchen keinen Proof.
            if self.app_secret and "|" not in token:
                params["appsecret_proof"] = appsecret_proof(token, self.app_secret)

        url = f"/{self.api_version}/{path.lstrip('/')}"
        for attempt in range(len(self.retry_delays) + 1):
            try:
                return self._send(method, url, params, headers)
            except GraphApiError as error:
                if not error.retryable or attempt >= len(self.retry_delays):
                    raise
                time.sleep(self.retry_delays[attempt])
        raise AssertionError("unreachable")

    def _send(self, method: str, url: str, params: dict, headers: dict) -> dict:
        try:
            response = self._http.request(method, url, params=params, headers=headers)
        except httpx.TimeoutException as error:
            raise GraphApiError(f"Zeitüberschreitung: {error}", 0) from error
        except httpx.HTTPError as error:
            raise GraphApiError(f"Netzwerkfehler: {error}", 0) from error

        try:
            body = response.json()
        except ValueError:
            body = {}
        error = body.get("error") if isinstance(body, dict) else None
        if response.is_error or error:
            error = error or {}
            raise GraphApiError(
                error.get("message") or f"HTTP {response.status_code}",
                response.status_code,
                error.get("code"),
                error.get("error_subcode"),
                bool(error.get("is_transient")),
            )
        return body


def page_client() -> GraphClient | None:
    """Client mit dem Seiten-Token aus der Konfiguration, `None` solange keiner gesetzt ist."""
    meta = settings.META
    if not meta.page_access_token:
        return None
    return GraphClient(meta.page_access_token, app_secret=meta.app_secret)


# --- Verständliche Fehlermeldungen ---------------------------------------------------
# Fehlercodes: https://developers.facebook.com/docs/graph-api/guides/error-handling

TOKEN_COMMAND = "python manage.py meta_token"


def classify(error: Exception) -> str:
    if not isinstance(error, GraphApiError):
        return "unknown"
    code = error.code
    if error.is_network_error:
        return "meta_unavailable"
    if error.subcode == 5258005 or "api access blocked" in error.message.lower():
        return "app_blocked"  # Meta hat die App gesperrt, kein Problem des Tokens
    if code in (190, 102):  # Token ungültig oder abgelaufen
        return "token_invalid"
    if code == 10 or (code is not None and 200 <= code <= 299):  # fehlende Berechtigung
        return "permission_missing"
    if code == 100 and error.subcode == 33:  # Objekt fehlt oder ist für den Token unsichtbar
        return "lead_not_found"
    if code in (4, 17, 32, 613):  # Rate Limits
        return "rate_limited"
    if code in (1, 2) or error.status >= 500 or error.is_transient:
        return "meta_unavailable"
    return "unknown"


def _message(kind: str, error: Exception) -> str:
    if kind == "token_invalid":
        if isinstance(error, GraphApiError) and error.subcode == 463:
            return (
                "Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist abgelaufen. Erzeuge einen "
                f"dauerhaften Seiten-Token ({TOKEN_COMMAND}) und starte den Dienst neu."
            )
        return (
            "Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist ungültig oder wurde widerrufen, "
            "z. B. durch eine Passwortänderung oder entfernte App-Rechte. Erzeuge einen neuen "
            f"Seiten-Token ({TOKEN_COMMAND}) und starte den Dienst neu."
        )
    if kind == "app_blocked":
        return (
            "Meta hat den API-Zugriff dieser App gesperrt. Ein neuer Token hilft hier nicht: Im "
            "App-Dashboard unter developers.facebook.com stehen Grund und nächste Schritte "
            "(z. B. offene Datennutzungsprüfung oder ein Richtlinienverstoß)."
        )
    if kind == "permission_missing":
        return (
            "Der App fehlt eine Berechtigung, meist „leads_retrieval“ – oder dein Konto hat über "
            "den Leads Access Manager keinen Zugriff auf die Leads dieser Seite. Prüfe die Rechte "
            "mit „python manage.py meta_check“."
        )
    if kind == "lead_not_found":
        return (
            "Der Lead existiert nicht (mehr) oder ist mit diesem Token nicht sichtbar – etwa weil "
            "er zu einer anderen Seite gehört oder der Test-Lead inzwischen gelöscht wurde."
        )
    if kind == "rate_limited":
        return (
            "Meta hat zu viele Anfragen gemeldet (Rate Limit). Der Abruf kann später erneut "
            "gestartet werden."
        )
    if kind == "meta_unavailable":
        if isinstance(error, GraphApiError) and error.is_network_error:
            return (
                f"Meta ist nicht erreichbar ({error.message}). Der Abruf kann später erneut "
                "gestartet werden."
            )
        return (
            "Meta hat einen vorübergehenden Fehler gemeldet. Der Abruf kann später erneut "
            "gestartet werden."
        )
    if isinstance(error, GraphApiError):
        return "Unbekannter Fehler der Graph API."
    return f"Unerwarteter Fehler beim Aufruf der Graph API: {error}"


def describe_error(error: Exception) -> tuple[str, str]:
    """Übersetzt einen Fehler in (Code, Meldung): Was ist passiert, was ist zu tun?

    Die Originalmeldung von Meta wird zur Fehlersuche angehängt.
    """
    kind = classify(error)
    message = _message(kind, error)
    if isinstance(error, GraphApiError) and not error.is_network_error:
        detail = f"Code {error.code}" if error.code is not None else ""
        if error.subcode is not None:
            detail += f"/{error.subcode}"
        message += f" (Meta: „{error.message}“{', ' + detail if detail else ''})"
    return kind, message
