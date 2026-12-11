"""Schickt eine korrekt signierte leadgen-Meldung an den laufenden Dienst – so, wie Meta es tut.

    python manage.py simulate_webhook --form a             Lead aus Formular A
    python manage.py simulate_webhook --form b --twice     Formular B, Meldung doppelt (Duplikat)
    python manage.py simulate_webhook --form unknown       unbekanntes Formular
    python manage.py simulate_webhook --foreign-page       Lead von einer fremden Seite
    python manage.py simulate_webhook --bad-signature      gefälschte Signatur (wird abgelehnt)

Die Lead-ID ist erfunden. Der anschließende Abruf bei Meta schlägt deshalb erwartungsgemäß
fehl – Zuordnung, Duplikatschutz und Speicherung lassen sich trotzdem prüfen.
"""

import json
import time

import httpx
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from leads.campaigns import get_campaign_config
from meta.signature import SIGNATURE_HEADER, sign

FOREIGN_PAGE = "999999999999999"
UNKNOWN_FORM = "209999999999999"


class Command(BaseCommand):
    help = "Sendet eine signierte Test-Meldung an /webhooks/meta."

    def add_arguments(self, parser):
        parser.add_argument("--form", default="a", help="a, b, unknown oder eine Formular-ID")
        parser.add_argument("--foreign-page", action="store_true")
        parser.add_argument("--bad-signature", action="store_true")
        parser.add_argument("--twice", action="store_true", help="Meldung zweimal senden")
        parser.add_argument("--lead", help="eigene Lead-ID statt einer erfundenen")
        parser.add_argument("--url", default="http://localhost:3000/webhooks/meta")

    def handle(self, *args, **options):
        app_secret = settings.META.app_secret
        if not app_secret:
            raise CommandError("META_APP_SECRET fehlt in der .env – ohne Secret keine Signatur.")

        config = get_campaign_config()
        forms = [campaign.forms[0].id for campaign in config.campaigns] if config else []
        by_option = {"a": forms[0] if forms else None, "b": forms[1] if len(forms) > 1 else None}
        by_option["unknown"] = UNKNOWN_FORM
        form_id = by_option.get(options["form"].lower()) or options["form"]
        page_id = (
            FOREIGN_PAGE
            if options["foreign_page"]
            else (config.page_id if config else "100000000000001")
        )

        now = int(time.time())
        leadgen_id = options["lead"] or f"sim-{now}"
        change = {
            "leadgen_id": leadgen_id,
            "page_id": page_id,
            "form_id": form_id,
            "created_time": now,
        }
        body = json.dumps(
            {
                "object": "page",
                "entry": [
                    {"id": page_id, "time": now, "changes": [{"field": "leadgen", "value": change}]}
                ],
            }
        ).encode()
        signature = sign(body, "falsches-secret" if options["bad_signature"] else app_secret)

        for attempt in range(1, 3 if options["twice"] else 2):
            response = httpx.post(
                options["url"],
                content=body,
                headers={"Content-Type": "application/json", SIGNATURE_HEADER: signature},
            )
            self.stdout.write(
                f"#{attempt} leadgen_id={leadgen_id} page={page_id} form={form_id} "
                f"→ {response.status_code} {response.text}"
            )
