"""Schwärzt Zugangsdaten in Log-Zeilen.

Meta schickt das Verify Token bei der Webhook-Prüfung als Query-Parameter. Der
Entwicklungsserver und Fehlermeldungen schreiben die URL ins Log; dort soll es nicht landen.
"""

import logging
import re

REDACTED = "REDACTED"

_SECRET_PARAM = re.compile(
    r"(?P<key>hub[._]verify_token|access_token|appsecret_proof|input_token|fb_exchange_token|client_secret)"
    r"=(?P<value>[^&\s\"']*)",
    re.IGNORECASE,
)


def redact(text: str) -> str:
    return _SECRET_PARAM.sub(lambda m: f"{m.group('key')}={REDACTED}", text)


class RedactSecretsFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        redacted = redact(message)
        if redacted != message:
            record.msg, record.args = redacted, None
        return True
