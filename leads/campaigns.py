"""Zuordnung Formular → Kampagne aus `config/campaigns.json`.

Test-Leads aus dem Lead Ads Testing Tool hängen an keiner Werbekampagne (kein `ad_id`).
Die Kampagne ergibt sich deshalb aus dem Formular: Formular A → Kampagne A usw.
"""

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from django.conf import settings

from leadflow.env import ConfigError

META_ID = re.compile(r"^\d+$")
CAMPAIGN_KEY = re.compile(r"^[a-z0-9-]+$")


@dataclass(frozen=True)
class Form:
    id: str
    name: str


@dataclass(frozen=True)
class Campaign:
    key: str
    name: str
    forms: tuple[Form, ...]


@dataclass(frozen=True)
class CampaignConfig:
    page_id: str
    page_name: str | None
    campaigns: tuple[Campaign, ...]


@dataclass(frozen=True)
class Assignment:
    campaign_key: str | None
    campaign_name: str | None
    form_name: str | None
    unassigned_reason: str | None

    @property
    def assigned(self) -> bool:
        return self.campaign_key is not None


def parse_campaign_config(data: object) -> CampaignConfig:
    issues: list[str] = []

    def fail(path: str, message: str) -> None:
        issues.append(f"campaigns.json{path}: {message}")

    if not isinstance(data, dict):
        raise ConfigError(["campaigns.json: muss ein Objekt sein"])

    page_id = str(data.get("pageId", ""))
    if not META_ID.match(page_id):
        fail(".pageId", "muss eine numerische Meta-ID sein")
    page_name = data.get("pageName") or None

    raw_campaigns = data.get("campaigns")
    if not isinstance(raw_campaigns, list) or not raw_campaigns:
        fail(".campaigns", "mindestens eine Kampagne angeben")
        raw_campaigns = []

    campaigns: list[Campaign] = []
    keys: set[str] = set()
    form_ids: set[str] = set()
    for index, raw in enumerate(raw_campaigns):
        path = f".campaigns.{index}"
        raw = raw if isinstance(raw, dict) else {}
        key, name = str(raw.get("key", "")), str(raw.get("name", "")).strip()
        if not CAMPAIGN_KEY.match(key):
            fail(f"{path}.key", "nur Kleinbuchstaben, Ziffern und Bindestriche")
        if key in keys:
            fail(f"{path}.key", f'Kampagnen-Key "{key}" ist doppelt')
        keys.add(key)
        if not name:
            fail(f"{path}.name", "darf nicht leer sein")

        forms: list[Form] = []
        raw_forms = raw.get("forms")
        if not isinstance(raw_forms, list) or not raw_forms:
            fail(f"{path}.forms", "mindestens ein Formular angeben")
            raw_forms = []
        for form_index, raw_form in enumerate(raw_forms):
            raw_form = raw_form if isinstance(raw_form, dict) else {}
            form_id = str(raw_form.get("id", ""))
            form_name = str(raw_form.get("name", "")).strip()
            if not META_ID.match(form_id):
                fail(f"{path}.forms.{form_index}.id", "muss eine numerische Meta-ID sein")
            if form_id in form_ids:
                fail(
                    f"{path}.forms.{form_index}.id",
                    f"Formular {form_id} ist mehreren Kampagnen zugeordnet – Zuordnung wäre nicht eindeutig",
                )
            form_ids.add(form_id)
            forms.append(Form(form_id, form_name or form_id))
        campaigns.append(Campaign(key, name, tuple(forms)))

    if issues:
        raise ConfigError(issues)
    return CampaignConfig(page_id, page_name, tuple(campaigns))


def load_campaign_config(path: str | Path) -> CampaignConfig | None:
    """Fehlt die Datei, läuft der Dienst weiter und markiert alle Leads als „nicht zugeordnet“.

    Eine vorhandene, aber fehlerhafte Datei bricht den Start dagegen ab: Falsche Zuordnungen
    wären schlimmer als keine.
    """
    path = Path(path)
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ConfigError([f"{path}: kein gültiges JSON ({error})"]) from error
    return parse_campaign_config(data)


@cache
def _load_cached(path: str) -> CampaignConfig | None:
    return load_campaign_config(path)


def get_campaign_config() -> CampaignConfig | None:
    """Die Konfiguration wird einmal pro Prozess gelesen; Änderungen brauchen einen Neustart."""
    return _load_cached(settings.CAMPAIGNS_CONFIG_PATH)


def resolve_campaign(page_id: str, form_id: str, config: CampaignConfig | None) -> Assignment:
    """Ordnet einen Lead anhand von Seite und Formular einer Kampagne zu.

    1. keine Konfiguration          → nicht zugeordnet (`not_configured`)
    2. Lead von einer fremden Seite → nicht zugeordnet (`foreign_page`), auch wenn die
       Formular-ID zufällig bekannt ist: Die Seite ist die Vertrauensgrenze.
    3. Formular einer Kampagne      → zugeordnet
    4. unbekanntes Formular         → nicht zugeordnet (`unknown_form`)
    """
    if config is None:
        return Assignment(None, None, None, "not_configured")
    if page_id != config.page_id:
        return Assignment(None, None, None, "foreign_page")
    for campaign in config.campaigns:
        for form in campaign.forms:
            if form.id == form_id:
                return Assignment(campaign.key, campaign.name, form.name, None)
    return Assignment(None, None, None, "unknown_form")
