"""Legt über die Graph API einen echten Test-Lead bei Meta an – Alternative zum Lead Ads Testing Tool.

    python manage.py meta_test_lead --form a       Formular von Kampagne A
    python manage.py meta_test_lead --form b       Formular von Kampagne B
    python manage.py meta_test_lead --form <ID>    beliebiges Formular der Seite
    python manage.py meta_test_lead --list         Formulare der Seite mit Zuordnung anzeigen

Meta erlaubt pro Formular nur einen Test-Lead, ein vorhandener wird deshalb vorher gelöscht.
Danach schickt Meta den leadgen-Webhook wie bei einem echten Lead. Die Angaben sind erfunden.
"""

import json

from django.core.management.base import BaseCommand, CommandError
from django.utils.text import slugify

from leads.campaigns import get_campaign_config, resolve_campaign
from leads.models import Lead
from meta.graph import GraphApiError, describe_error, page_client

DEFAULT_NAME = "Erika Musterfrau"
TEST_PHONE = "+49 30 55501234"
# Meta antwortet hier mit „Unsupported post request“ (Code 100), obwohl das Formular existiert.
NOT_ALLOWED = (
    "Meta lässt für dieses Formular gerade keine Test-Leads zu. Meist fehlt die Lead-Berechtigung: "
    "In den Unternehmenseinstellungen unter Integrationen → Leads-Zugriff die Seite wählen und dich "
    "selbst (Personen) sowie die App (CRMs) freigeben. Danach zeigt das Testing Tool unter "
    "„Page Diagnostics“ keine Warnungen mehr."
)


class Command(BaseCommand):
    help = "Erzeugt über die Graph API einen Test-Lead, Meta schickt dazu den Webhook."

    def add_arguments(self, parser):
        parser.add_argument("--form", default="a", help="a, b oder eine Formular-ID (Standard: a)")
        parser.add_argument("--name", default=DEFAULT_NAME, help="Name im Test-Lead")
        parser.add_argument("--list", action="store_true", help="nur die Formulare anzeigen")

    def handle(self, *args, **options):
        client = page_client()
        if client is None:
            raise CommandError("META_PAGE_ACCESS_TOKEN fehlt in der .env.")
        config = get_campaign_config()
        try:
            page_id = config.page_id if config else client.get("me", {"fields": "id"})["id"]
            if options["list"]:
                self.list_forms(client, page_id)
            else:
                self.create(client, page_id, self.form_id(options["form"]), options["name"])
        except GraphApiError as error:
            raise CommandError(describe_error(error)[1]) from error

    def form_id(self, option: str) -> str:
        config = get_campaign_config()
        forms = [campaign.forms[0].id for campaign in config.campaigns] if config else []
        shortcuts = {key: form for key, form in zip("ab", forms, strict=False)}
        form_id = shortcuts.get(option.lower(), option)
        if not form_id.isdigit():
            raise CommandError(f"Unbekanntes Formular „{option}“ – erlaubt sind a, b oder eine ID.")
        return form_id

    def list_forms(self, client, page_id: str) -> None:
        forms = client.get(f"{page_id}/leadgen_forms", {"fields": "id,name,status"})["data"]
        for form in forms:
            self.stdout.write(
                f"  {form['id']}  {form['name']}  ({form['status']}) → {self.expected(page_id, form['id'])}"
            )

    def create(self, client, page_id: str, form_id: str, name: str) -> None:
        form = client.get(form_id, {"fields": "name,questions"})
        for old in client.get(f"{form_id}/test_leads", {"fields": "id"}).get("data", []):
            client.delete(old["id"])
            self.stdout.write(f"Vorhandenen Test-Lead {old['id']} gelöscht.")

        field_data = [answer(question, name) for question in form.get("questions", [])]
        try:
            created = client.post(f"{form_id}/test_leads", {"field_data": json.dumps(field_data)})
        except GraphApiError as error:
            if error.code == 100:
                raise CommandError(NOT_ALLOWED + f" (Meta: „{error.message[:80]}…“)") from error
            raise
        self.stdout.write(
            self.style.SUCCESS(f"Test-Lead {created['id']} für „{form['name']}“ angelegt.")
        )
        self.stdout.write(f"Erwartet im Dashboard: {self.expected(page_id, form_id)}")

    def expected(self, page_id: str, form_id: str) -> str:
        assignment = resolve_campaign(page_id, form_id, get_campaign_config())
        if assignment.assigned:
            return assignment.campaign_name
        reason = Lead.UnassignedReason(assignment.unassigned_reason).label
        return f"nicht zugeordnet ({reason})"


def answer(question: dict, name: str) -> dict:
    """Erfundene Antwort passend zum Fragetyp; Auswahlfragen bekommen die erste Option."""
    first, _, last = name.partition(" ")
    email = f"{slugify(name).replace('-', '.')}@example.com"
    by_type = {
        "FULL_NAME": name,
        "FIRST_NAME": first,
        "LAST_NAME": last or first,
        "EMAIL": email,
        "PHONE": TEST_PHONE,
    }
    options = question.get("options") or []
    value = by_type.get(question.get("type"), options[0]["key"] if options else "Test")
    return {"name": question["key"], "values": [value]}
