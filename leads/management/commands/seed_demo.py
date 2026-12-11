"""Füllt die Datenbank mit erfundenen Demo-Leads – zum Ausprobieren des Dashboards ohne Meta-Konto.

    python manage.py seed_demo           Demo-Leads anlegen (vorhandene bleiben unverändert)
    python manage.py seed_demo --reset   Demo-Leads vorher löschen
    python manage.py seed_demo --clear   nur löschen

Alle Demo-Leads haben eine `leadgen_id` mit Präfix `demo-`. Namen und Adressen sind erfunden
(example.com). Für die Abgabe-Screenshots echte Test-Leads aus dem Lead Ads Testing Tool nehmen.
"""

import random
from dataclasses import dataclass, field
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from leads.campaigns import get_campaign_config, resolve_campaign
from leads.models import Lead, WebhookEvent
from leads.services import extract_contact

PREFIX = "demo-"
TOKEN_EXPIRED = (
    "Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist abgelaufen. Erzeuge einen dauerhaften "
    "Seiten-Token (python manage.py meta_token) und starte den Dienst neu. "
    "(Meta: „Error validating access token: Session has expired“, Code 190/463)"
)
INTEREST = "wofür_interessierst_du_dich?"
CALLBACK = "wann_dürfen_wir_dich_anrufen?"


@dataclass
class DemoLead:
    name: str
    form_id: str
    minutes_ago: int
    answers: dict[str, str] = field(default_factory=dict)
    page_id: str | None = None
    failed: bool = False

    @property
    def email(self) -> str:
        local = self.name.lower().replace(" ", ".")
        return local.replace("ü", "ue").replace("ö", "oe").replace("ä", "ae") + "@example.com"


FIRST_NAMES = [
    "Anna", "Ben", "Clara", "David", "Eva", "Felix", "Greta", "Hannes",
    "Ida", "Jonas", "Kira", "Leon", "Mia", "Noah", "Paula", "Rafael",
]  # fmt: skip
LAST_NAMES = [
    "Becker", "Schulz", "Wagner", "Klein", "Wolf", "Neumann",
    "Schwarz", "Braun", "Krüger", "Hartmann", "Lange", "Werner",
]  # fmt: skip
INTERESTS = ["Website", "Branding", "Social Media", "Beratung"]


class Command(BaseCommand):
    help = "Legt erfundene Demo-Leads an (Präfix demo-)."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Demo-Leads vorher löschen")
        parser.add_argument("--clear", action="store_true", help="Demo-Leads nur löschen")

    def handle(self, *args, reset: bool, clear: bool, **options):
        if reset or clear:
            deleted, _ = Lead.objects.filter(leadgen_id__startswith=PREFIX).delete()
            WebhookEvent.objects.filter(leadgen_id__startswith=PREFIX).delete()
            self.stdout.write(f"{deleted} Demo-Leads gelöscht")
            if clear:
                return

        config = get_campaign_config()
        page_id = config.page_id if config else "100000000000001"
        forms = [c.forms[0].id for c in config.campaigns] if config else []
        form_a = forms[0] if forms else "200000000000001"
        form_b = forms[1] if len(forms) > 1 else "200000000000002"

        demo_leads = [
            DemoLead("Lena Hoffmann", form_a, 4, {INTEREST: "Neue Website"}),
            DemoLead("Jonas Becker", form_b, 38, {CALLBACK: "Vormittags (9–12 Uhr)"}),
            DemoLead("Sophie Wagner", form_a, 95, {INTEREST: "Social-Media-Kampagne"}),
            DemoLead("Can Yilmaz", form_a, 60 * 5, {INTEREST: "SEO"}, failed=True),
            DemoLead("Mia Schulz", form_b, 60 * 26, {CALLBACK: "Nachmittags (14–18 Uhr)"}),
            DemoLead("Paul Neumann", "209999999999999", 60 * 30, {"budget": "5.000–10.000 €"}),
            DemoLead("Emma Fischer", form_a, 60 * 49, {INTEREST: "Neue Website"}),
            DemoLead("Noah Richter", form_b, 60 * 73, {CALLBACK: "Abends (ab 18 Uhr)"}),
            DemoLead(
                "Hannah Klein", form_a, 60 * 98, {INTEREST: "Branding"}, page_id="999999999999999"
            ),
        ]
        demo_leads += self.history(form_a, form_b)

        now = timezone.now()
        created = 0
        with transaction.atomic():
            for index, demo in enumerate(demo_leads, start=1):
                lead_page = demo.page_id or page_id
                assignment = resolve_campaign(lead_page, demo.form_id, config)
                received = now - timedelta(minutes=demo.minutes_ago)
                phone = f"+49 30 5550 {1000 + (index * 7919) % 9000}"

                fields = [
                    {"name": "full_name", "values": [demo.name]},
                    {"name": "email", "values": [demo.email]},
                    {"name": "phone_number", "values": [phone]},
                    *({"name": key, "values": [value]} for key, value in demo.answers.items()),
                ]
                name, email, phone = extract_contact(fields)
                lead, is_new = Lead.objects.get_or_create(
                    leadgen_id=f"{PREFIX}{index}",
                    defaults={
                        "page_id": lead_page,
                        "form_id": demo.form_id,
                        "campaign_key": assignment.campaign_key,
                        "campaign_name": assignment.campaign_name,
                        "form_name": assignment.form_name,
                        "unassigned_reason": assignment.unassigned_reason,
                        "meta_created_at": received,
                        "received_at": received,
                        "updated_at": received,
                        "fetch_attempts": 1,
                        **(
                            {
                                "fetch_status": Lead.FetchStatus.FAILED,
                                "fetch_error_code": "token_invalid",
                                "fetch_error_message": TOKEN_EXPIRED,
                            }
                            if demo.failed
                            else {
                                "fetch_status": Lead.FetchStatus.FETCHED,
                                "full_name": name,
                                "email": email,
                                "phone": phone,
                                "field_data": fields,
                            }
                        ),
                    },
                )
                created += is_new

        self.stdout.write(self.style.SUCCESS(f"{created} Demo-Leads angelegt"))

    @staticmethod
    def history(form_a: str, form_b: str) -> list[DemoLead]:
        """Vier Wochen Verlauf für Tagesdiagramm und Vergleich mit dem Vorzeitraum.

        Fester Startwert, damit Screenshots reproduzierbar bleiben. Unter der Woche mehr
        Anfragen, dazu ein leichter Aufwärtstrend zum heutigen Tag hin.
        """
        rng = random.Random(42)
        leads = []
        today = timezone.localdate()
        for day in range(1, 28):
            weekend = (today - timedelta(days=day)).weekday() >= 5
            base = 1 if weekend else 3
            count = max(0, round(base + (28 - day) / 9 + (rng.random() - 0.5) * 3))
            for _ in range(count):
                roll = rng.random()
                form_id = form_a if roll < 0.55 else form_b if roll < 0.93 else "200000000000099"
                leads.append(
                    DemoLead(
                        f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}",
                        form_id,
                        day * 24 * 60 + rng.randrange(10 * 60) + 7 * 60,
                        {INTEREST: rng.choice(INTERESTS)},
                        failed=rng.random() < 0.03,
                    )
                )
        return leads
