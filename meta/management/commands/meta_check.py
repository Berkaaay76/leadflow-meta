"""Prüft die Meta-Anbindung von der Kommandozeile – die erste Anlaufstelle, wenn keine Leads ankommen.

    python manage.py meta_check

Exit-Code 1, wenn mindestens eine Prüfung fehlschlägt (nutzbar in Skripten).
"""

import sys

from django.conf import settings
from django.core.management.base import BaseCommand

from meta.status import get_status

SYMBOLS = {"ok": "✔", "warning": "!", "error": "✖", "skipped": "–"}
SUMMARY = {"ok": "alles bereit", "warning": "mit Warnungen", "error": "Fehler gefunden"}


class Command(BaseCommand):
    help = "Prüft Zugangsdaten, Token, Seite, Webhook-URL und Seiten-Abo bei Meta."

    def handle(self, *args, **options):
        status = get_status(refresh=True)
        self.stdout.write(f"\nMeta-Anbindung (Graph API {settings.META.graph_api_version})\n")
        # Django färbt nur im Terminal; in Logs und Pipes bleibt die Ausgabe frei von Steuerzeichen.
        colors = {
            "ok": self.style.SUCCESS,
            "warning": self.style.WARNING,
            "error": self.style.ERROR,
            "skipped": str,
        }
        for check in status.checks:
            symbol = colors[check.state](SYMBOLS[check.state])
            self.stdout.write(f"  {symbol} {check.title:<18} {check.message}")
            if check.hint and check.state in ("error", "warning"):
                self.stdout.write(f"  {'':21}→ {check.hint}")
        self.stdout.write(f"\n  Gesamt: {SUMMARY[status.state]}\n")
        if status.state == "error":
            sys.exit(1)
