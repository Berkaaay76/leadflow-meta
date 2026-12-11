import re
from datetime import datetime, timedelta
from functools import cache
from pathlib import Path

from django import template
from django.utils import timezone
from django.utils.html import format_html
from django.utils.safestring import mark_safe

register = template.Library()

ICON_DIR = Path(__file__).resolve().parent.parent / "static" / "dashboard" / "icons"
MONTHS = [
    "Jan.",
    "Feb.",
    "März",
    "Apr.",
    "Mai",
    "Juni",
    "Juli",
    "Aug.",
    "Sept.",
    "Okt.",
    "Nov.",
    "Dez.",
]
WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
MONTHS_LONG = [
    "Januar", "Februar", "März", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Dezember",
]  # fmt: skip


@cache
def _icon_svg(name: str) -> str:
    return (ICON_DIR / f"{name}.svg").read_text().strip()


@register.simple_tag
def icon(name: str, css: str = "size-4") -> str:
    """Lucide-Icon als Inline-SVG: `{% icon "inbox" "size-4 text-faint" %}`."""
    svg = _icon_svg(name).replace("<svg ", f'<svg class="{css}" aria-hidden="true" ', 1)
    return mark_safe(svg)


@register.filter
def number(value) -> str:
    """1234 → „1.234“"""
    return f"{int(value or 0):,}".replace(",", ".")


@register.filter
def percent(part, whole) -> str:
    return f"{round((part or 0) / whole * 100)} %" if whole else "–"


@register.filter
def share(part, whole) -> str:
    """Anteil in Prozent für CSS-Breiten, z. B. `width: {{ a|share:b }}%`."""
    return f"{(part or 0) / whole * 100:.1f}" if whole else "0"


@register.filter
def relative(value: datetime | None) -> str:
    """„gerade eben“, „vor 5 Min.“, „vor 3 Std.“, „gestern, 14:05“, „7. Dez., 09:30“"""
    if not value:
        return ""
    now = timezone.localtime()
    local = timezone.localtime(value)
    diff = (now - local).total_seconds()
    if diff < 60:
        return "gerade eben"
    if diff < 3600:
        return f"vor {int(diff // 60)} Min."
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if local >= today:
        return f"vor {int(diff // 3600)} Std."
    if local >= today - timedelta(days=1):
        return f"gestern, {local:%H:%M}"
    return f"{local.day}. {MONTHS[local.month - 1]}, {local:%H:%M}"


@register.filter
def datetime_de(value: datetime | None) -> str:
    """„09.12.2026, 14:05 Uhr“"""
    if not value:
        return ""
    return f"{timezone.localtime(value):%d.%m.%Y, %H:%M} Uhr"


@register.filter
def day_long(value) -> str:
    """„Dienstag, 8. Dezember“"""
    return f"{WEEKDAYS[value.weekday()]}, {value.day}. {MONTHS_LONG[value.month - 1]}"


@register.filter
def iso(value: datetime | None) -> str:
    return value.isoformat() if value else ""


FIELD_LABELS = {
    "full_name": "Vollständiger Name",
    "first_name": "Vorname",
    "last_name": "Nachname",
    "email": "E-Mail",
    "phone_number": "Telefon",
    "phone": "Telefon",
    "city": "Stadt",
    "zip_code": "PLZ",
    "post_code": "PLZ",
    "street_address": "Adresse",
    "country": "Land",
    "company_name": "Unternehmen",
    "job_title": "Position",
    "date_of_birth": "Geburtsdatum",
}


@register.filter
def field_label(name: str) -> str:
    """Meta-Feldnamen lesbar machen: `wofür_interessierst_du_dich?` → „Wofür interessierst du dich?“"""
    if name in FIELD_LABELS:
        return FIELD_LABELS[name]
    text = name.replace("_", " ").strip()
    return text[:1].upper() + text[1:]


@register.filter
def answer(values: list) -> str:
    """Multiple-Choice-Antworten kommen als Schlüssel (`social_media`) – lesbar machen."""

    def label(value: str) -> str:
        if re.fullmatch(r"[a-z0-9_]+", value):
            value = value.replace("_", " ")
            return value[:1].upper() + value[1:]
        return value

    return ", ".join(label(str(v)) for v in values) if values else "–"


@register.filter
def initials(name: str | None) -> str:
    if not name:
        return "?"
    parts = name.split()
    first = parts[0][:1]
    last = parts[-1][:1] if len(parts) > 1 else ""
    return (first + last).upper()


AVATAR_TONES = [
    "bg-blue-500/12 text-blue-700 dark:text-blue-300",
    "bg-teal-500/12 text-teal-700 dark:text-teal-300",
    "bg-violet-500/12 text-violet-700 dark:text-violet-300",
    "bg-orange-500/12 text-orange-700 dark:text-orange-300",
    "bg-pink-500/12 text-pink-700 dark:text-pink-300",
    "bg-sky-500/12 text-sky-700 dark:text-sky-300",
]


@register.filter
def avatar_tone(name: str | None) -> str:
    if not name:
        return "bg-surface-3 text-faint"
    return AVATAR_TONES[sum(ord(char) for char in name) % len(AVATAR_TONES)]


@register.filter
def plural(count, forms: str) -> str:
    """`{{ n|plural:"Lead,Leads" }}` → „1 Lead“, „3 Leads“"""
    singular, plural_form = forms.split(",")
    return f"{number(count)} {singular if count == 1 else plural_form}"


@register.filter
def get_item(mapping: dict, key):
    return mapping.get(key) if mapping else None


@register.simple_tag
def query(request, **changes) -> str:
    """Aktuelle Query mit geänderten Werten, z. B. für Seiten-Links: `?{% query request seite=2 %}`."""
    params = request.GET.copy()
    for key, value in changes.items():
        if value in (None, "", "all"):
            params.pop(key, None)
        else:
            params[key] = value
    return params.urlencode()


@register.simple_tag
def bar_style(height: float) -> str:
    return format_html("height: {}%", f"{height:.2f}")
