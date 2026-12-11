"""Erzeugt aus einem kurzlebigen Nutzer-Token (Graph API Explorer) einen dauerhaften Seiten-Token.

    python manage.py meta_token            Token abfragen, Ergebnis anzeigen
    python manage.py meta_token --write    Ergebnis direkt als META_PAGE_ACCESS_TOKEN in .env schreiben

Ablauf:
  1. Nutzer-Token (1–2 Std. gültig) → langlebiger Nutzer-Token (ca. 60 Tage)
     GET /oauth/access_token?grant_type=fb_exchange_token
  2. Langlebiger Nutzer-Token → Seiten-Token der verwalteten Seiten (ohne Ablaufdatum)
     GET /me/accounts

Der Token wird abgefragt statt als Argument übergeben – so landet er nicht in der Shell-Historie.
"""

import re
from datetime import datetime
from getpass import getpass
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from leads.campaigns import get_campaign_config
from meta.graph import GraphClient, describe_error
from meta.status import REQUIRED_PERMISSIONS


class Command(BaseCommand):
    help = "Tauscht einen Nutzer-Token gegen einen dauerhaften Seiten-Token."

    def add_arguments(self, parser):
        parser.add_argument("--write", action="store_true", help="Token in .env speichern")

    def handle(self, *args, write: bool, **options):
        meta = settings.META
        if not meta.app_id or not meta.app_secret:
            raise CommandError(
                "META_APP_ID und META_APP_SECRET müssen in der .env stehen "
                "(App-Dashboard → App-Einstellungen → Allgemeines)."
            )

        self.stdout.write(
            "\nGraph API Explorer öffnen: https://developers.facebook.com/tools/explorer\n"
            "  1. Rechts die App auswählen, „Nutzer-Token“\n"
            f"  2. Berechtigungen: {', '.join(REQUIRED_PERMISSIONS)}\n"
            "  3. „Generate Access Token“ → Testseite auswählen und bestätigen\n"
        )
        short_lived = getpass("Nutzer-Token einfügen (Eingabe bleibt unsichtbar): ").strip()
        if not short_lived:
            raise CommandError("Kein Token eingegeben.")

        client = GraphClient(None, app_secret=meta.app_secret)
        try:
            long_lived = client.get(
                "oauth/access_token",
                {
                    "grant_type": "fb_exchange_token",
                    "client_id": meta.app_id,
                    "client_secret": meta.app_secret,
                    "fb_exchange_token": short_lived,
                },
            )["access_token"]
            self.stdout.write("✔ Langlebigen Nutzer-Token erhalten")

            pages = client.get(
                "me/accounts", {"fields": "id,name,access_token"}, access_token=long_lived
            )["data"]
            page = self.choose_page(pages)

            debug = client.get(
                "debug_token",
                {"input_token": page["access_token"]},
                access_token=f"{meta.app_id}|{meta.app_secret}",
            )["data"]
        except CommandError:
            raise
        except Exception as error:
            raise CommandError(describe_error(error)[1]) from error

        expires = debug.get("expires_at") or 0
        expiry = (
            f"läuft ab am {datetime.fromtimestamp(expires):%d.%m.%Y %H:%M}"
            if expires
            else "läuft nicht ab"
        )
        self.stdout.write(
            f"✔ Seiten-Token für „{page['name']}“ ({page['id']}) – {debug.get('type', 'PAGE')}, {expiry}"
        )

        if write:
            write_env(
                Path(settings.BASE_DIR) / ".env", "META_PAGE_ACCESS_TOKEN", page["access_token"]
            )
            self.stdout.write(
                "✔ META_PAGE_ACCESS_TOKEN in .env gespeichert. "
                "Dienst neu starten, dann: python manage.py meta_check"
            )
        else:
            self.stdout.write(
                "\nIn die .env eintragen (oder erneut mit --write ausführen):\n\n"
                f"META_PAGE_ACCESS_TOKEN={page['access_token']}\n"
            )

    def choose_page(self, pages: list[dict]) -> dict:
        if not pages:
            raise CommandError(
                "Der Token hat Zugriff auf keine Seite. Im Explorer-Dialog die Testseite auswählen."
            )
        config = get_campaign_config()
        configured = config.page_id if config else None
        page = next((p for p in pages if p["id"] == configured), None)
        if page is None and len(pages) == 1:
            page = pages[0]
        if page is None:
            self.stdout.write("\nVerfügbare Seiten:")
            for index, candidate in enumerate(pages, start=1):
                self.stdout.write(f"  {index}) {candidate['name']} ({candidate['id']})")
            try:
                page = pages[int(input("Nummer der Seite: ")) - 1]
            except (ValueError, IndexError) as error:
                raise CommandError("Ungültige Auswahl.") from error
        if configured and configured != page["id"]:
            self.stdout.write(f"! Achtung: config/campaigns.json erwartet Seite {configured}.")
        return page


def write_env(path: Path, key: str, value: str) -> None:
    content = path.read_text() if path.exists() else ""
    line = f"{key}={value}"
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.M)
    if pattern.search(content):
        content = pattern.sub(lambda _: line, content)
    else:
        content = f"{content.rstrip()}\n{line}\n"
    path.write_text(content)
