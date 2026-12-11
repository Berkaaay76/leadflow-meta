"""Aufbereitung für die Templates: Farben je Kampagne, Diagramm, Kennzahlen."""

import math
from dataclasses import dataclass

from leads.campaigns import CampaignConfig
from leads.models import Lead

from .queries import UNASSIGNED, Activity, Totals

# Feste Reihenfolge: erste Kampagne = Farbe 1 usw. Mit dem Palette-Validator für Hell und
# Dunkel auf Farbfehlsichtigkeit geprüft. „Nicht zugeordnet“ hat die Warnfarbe.
SLOTS = [
    ("var(--series-1)", "bg-series-1"),
    ("var(--series-2)", "bg-series-2"),
    ("var(--series-3)", "bg-series-3"),
    ("var(--series-4)", "bg-series-4"),
]


@dataclass(frozen=True)
class Series:
    key: str
    label: str
    color: str
    dot: str


UNASSIGNED_SERIES = Series(UNASSIGNED, "Nicht zugeordnet", "var(--series-u)", "bg-series-u")


def build_series(config: CampaignConfig | None) -> list[Series]:
    campaigns = config.campaigns if config else ()
    series = [
        Series(campaign.key, campaign.name, *SLOTS[min(index, len(SLOTS) - 1)])
        for index, campaign in enumerate(campaigns)
    ]
    return [*series, UNASSIGNED_SERIES]


def series_lookup(series: list[Series]) -> dict[str, Series]:
    return {entry.key: entry for entry in series}


def nice_scale(maximum: int) -> tuple[int, list[int]]:
    """Achsenobergrenze mit ganzzahligen Schritten (1, 2, 5 × 10ⁿ)."""
    if maximum <= 0:
        return 4, [0, 1, 2, 3, 4]
    rough = maximum / 4
    magnitude = 10 ** math.floor(math.log10(rough)) if rough >= 1 else 1
    step = max(1, next(f * magnitude for f in (1, 2, 5, 10) if f * magnitude >= rough))
    top = math.ceil(maximum / step) * step
    return top, list(range(0, top + 1, step))


def build_chart(activity: Activity, series: list[Series]) -> dict:
    totals = {s.key: sum(day.counts.get(s.key, 0) for day in activity.days) for s in series}
    visible = [s for s in series if s.key != UNASSIGNED or totals[s.key] > 0]
    top, ticks = nice_scale(max((day.total for day in activity.days), default=0))
    count = len(activity.days)
    label_every = 1 if count <= 14 else math.ceil(count / 8)

    columns = []
    for index, day in enumerate(activity.days):
        is_today = index == count - 1
        columns.append(
            {
                "day": day,
                "height": day.total / top * 100,
                # Von unten nach oben in fester Reihenfolge, leere Segmente fallen weg.
                "segments": [(s, day.counts[s.key]) for s in visible if day.counts.get(s.key)],
                "values": [(s, day.counts.get(s.key, 0)) for s in visible],
                "label": "Heute" if is_today else f"{day.date.day}.{day.date.month}.",
                "show_label": (count - 1 - index) % label_every == 0,
                # Tooltip neben die Spalte, damit der Balken sichtbar bleibt.
                "tooltip_left": index >= count / 2,
            }
        )
    return {
        "columns": columns,
        "ticks": [{"value": t, "bottom": t / top * 100} for t in ticks],
        "legend": [(s, totals[s.key]) for s in visible],
        "total": sum(day.total for day in activity.days),
    }


def change(current: int, previous: int) -> dict | None:
    """Veränderung gegenüber dem Vorzeitraum, z. B. „+25 %“."""
    if previous == 0:
        return None if current == 0 else {"label": "neu", "trend": "up"}
    ratio = (current - previous) / previous
    if ratio == 0:
        return {"label": "±0 %", "trend": "flat"}
    sign = "+" if ratio > 0 else "−"
    return {"label": f"{sign}{round(abs(ratio) * 100)} %", "trend": "up" if ratio > 0 else "down"}


def sparkline(values: list[int], width: int = 72, height: int = 28) -> dict | None:
    if not any(values):
        return None
    peak = max(values)
    step = width / (len(values) - 1) if len(values) > 1 else width
    points = [(i * step, height - 2 - v / peak * (height - 4)) for i, v in enumerate(values)]
    line = " ".join(f"{'L' if i else 'M'}{x:.1f},{y:.1f}" for i, (x, y) in enumerate(points))
    return {
        "line": line,
        "area": f"{line} L{width},{height} L0,{height} Z",
        "width": width,
        "height": height,
    }


def campaign_rows(
    config: CampaignConfig | None, totals: Totals, series: list[Series]
) -> list[dict]:
    lookup = series_lookup(series)
    total = max(totals.all, 1)
    rows = [
        {
            "key": campaign.key,
            "name": campaign.name,
            "detail": ", ".join(form.name for form in campaign.forms),
            "count": totals.by_campaign.get(campaign.key, 0),
            "dot": lookup[campaign.key].dot,
        }
        for campaign in (config.campaigns if config else ())
    ]
    reasons = [
        f"{n}× {Lead.UnassignedReason(reason).label}"
        for reason, n in totals.unassigned_by_reason.items()
        if n
    ]
    rows.append(
        {
            "key": UNASSIGNED,
            "name": "Nicht zugeordnet",
            "detail": " · ".join(reasons) or "Alle Formulare sind einer Kampagne zugeordnet",
            "count": totals.unassigned,
            "dot": UNASSIGNED_SERIES.dot,
        }
    )
    for row in rows:
        row["share"] = row["count"] / total * 100
    return rows
