"""Prüft, ob ein Webhook wirklich von Meta stammt.

Meta signiert jede Meldung mit HMAC-SHA256 über den unveränderten Request-Body; Schlüssel ist
das App Secret. Header: `X-Hub-Signature-256: sha256=<hex>`. Es muss der Roh-Body sein: Schon
erneut serialisiertes JSON (andere Leerzeichen, Unicode-Escapes) hat eine andere Signatur.
"""

import hashlib
import hmac
import re

SIGNATURE_HEADER = "X-Hub-Signature-256"
_FORMAT = re.compile(r"^sha256=([0-9a-f]{64})$", re.IGNORECASE)


def verify_signature(raw_body: bytes, header: str | None, app_secret: str) -> str | None:
    """Gibt `None` zurück, wenn die Signatur stimmt, sonst den Grund der Ablehnung."""
    if not header:
        return "missing"
    match = _FORMAT.match(header.strip())
    if not match:
        return "malformed"
    expected = hmac.new(app_secret.encode(), raw_body, hashlib.sha256).hexdigest()
    # Vergleich in konstanter Zeit, damit sich die Signatur nicht per Timing erraten lässt.
    if not hmac.compare_digest(expected, match.group(1).lower()):
        return "mismatch"
    return None


def sign(raw_body: bytes, app_secret: str) -> str:
    """Signiert wie Meta – für Tests und `manage.py simulate_webhook`."""
    return "sha256=" + hmac.new(app_secret.encode(), raw_body, hashlib.sha256).hexdigest()
