"""Prüft die Meta-Anbindung von der Kommandozeile – die erste Anlaufstelle, wenn keine Leads ankommen.

    python manage.py meta_check

Exit-Code 1, wenn mindestens eine Prüfung fehlschlägt (nutzbar in Skripten).
"""

import sys

from django.conf import settings
from django.core.management.base import BaseCommand

from meta.status import get_status

SYMBOLS = {
    "ok": "\x1b[32m✔\x1b[0m",
    "warning": "\x1b[33m!\x1b[0m",
    "error": "\x1b[31m✖\x1b[0m",
    "skipped": "\x1b[90m–\x1b[0m",
}
SUMMARY = {"ok": "alles bereit", "warning": "mit Warnungen", "error": "Fehler gefunden"}


class Command(BaseCommand):
    help = "Prüft Zugangsdaten, Token, Seite, Webhook-URL und Seiten-Abo bei Meta."

    def handle(self, *args, **options):
        status = get_status(refresh=True)
        self.stdout.write(f"\nMeta-Anbindung (Graph API {settings.META.graph_api_version})\n")
        for check in status.checks:
            self.stdout.write(f"  {SYMBOLS[check.state]} {check.title:<18} {check.message}")
            if check.hint and check.state in ("error", "warning"):
                self.stdout.write(f"  {'':21}\x1b[90m→ {check.hint}\x1b[0m")
        self.stdout.write(f"\n  Gesamt: {SUMMARY[status.state]}\n")
        if status.state == "error":
            sys.exit(1)
