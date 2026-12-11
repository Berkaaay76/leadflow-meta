"""Abfragen für das Dashboard: Kennzahlen, Tagesverlauf, gefilterte Lead-Liste."""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from django.db.models import Count, Max, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from leads.models import Lead

UNASSIGNED = "unassigned"


@dataclass
class Totals:
    all: int
    last24h: int
    unassigned: int
    failed: int
    pending: int
    by_campaign: dict[str, int]
    unassigned_by_reason: dict[str, int]

    @property
    def assigned(self) -> int:
        return self.all - self.unassigned

    @property
    def fetched(self) -> int:
        return self.all - self.failed - self.pending


def totals(now: datetime | None = None) -> Totals:
    now = now or timezone.now()
    counts = Lead.objects.aggregate(
        all=Count("id"),
        last24h=Count("id", filter=Q(received_at__gte=now - timedelta(hours=24))),
        unassigned=Count("id", filter=Q(campaign_key__isnull=True)),
        failed=Count("id", filter=Q(fetch_status=Lead.FetchStatus.FAILED)),
        pending=Count("id", filter=Q(fetch_status=Lead.FetchStatus.PENDING)),
    )
    by_campaign = dict(
        Lead.objects.filter(campaign_key__isnull=False)
        .values_list("campaign_key")
        .annotate(n=Count("id"))
        .values_list("campaign_key", "n")
    )
    by_reason = {reason: 0 for reason in Lead.UnassignedReason.values}
    for reason, n in (
        Lead.objects.filter(campaign_key__isnull=True)
        .values_list("unassigned_reason")
        .annotate(n=Count("id"))
        .values_list("unassigned_reason", "n")
    ):
        by_reason[reason] = n
    return Totals(**counts, by_campaign=by_campaign, unassigned_by_reason=by_reason)


@dataclass
class Day:
    date: date
    counts: dict[str, int] = field(default_factory=dict)

    @property
    def total(self) -> int:
        return sum(self.counts.values())


@dataclass
class Activity:
    days: list[Day]
    previous: int  # gleich langer Zeitraum davor

    @property
    def current(self) -> int:
        return sum(day.total for day in self.days)


def activity(days: int, now: datetime | None = None) -> Activity:
    """Leads pro Tag der letzten `days` Tage (inkl. heute), nach Kampagne.

    Tagesgrenzen gelten in der Zeitzone des Dashboards (TIME_ZONE, Standard Europe/Berlin).
    """
    local_now = timezone.localtime(now or timezone.now())
    today = local_now.date()
    first = today - timedelta(days=days - 1)
    start = timezone.make_aware(datetime.combine(first, datetime.min.time()))
    previous_start = start - timedelta(days=days)

    result = [Day(first + timedelta(days=offset)) for offset in range(days)]
    by_date = {day.date: day for day in result}
    rows = (
        Lead.objects.filter(received_at__gte=start)
        .annotate(day=TruncDate("received_at"))
        .values("day", "campaign_key")
        .annotate(n=Count("id"))
    )
    for row in rows:
        day = by_date.get(row["day"])
        if day is not None:
            key = row["campaign_key"] or UNASSIGNED
            day.counts[key] = day.counts.get(key, 0) + row["n"]

    previous = Lead.objects.filter(received_at__gte=previous_start, received_at__lt=start).count()
    return Activity(result, previous)


@dataclass
class LeadFilter:
    campaign: str = "all"  # Kampagnen-Key, `unassigned` oder `all`
    status: str = "all"
    q: str = ""


def filtered_leads(f: LeadFilter):
    leads = Lead.objects.all()
    if f.campaign == UNASSIGNED:
        leads = leads.filter(campaign_key__isnull=True)
    elif f.campaign != "all":
        leads = leads.filter(campaign_key=f.campaign)
    if f.status != "all":
        leads = leads.filter(fetch_status=f.status)
    if f.q.strip():
        # icontains maskiert % und _ – die Eingabe wird wörtlich gesucht.
        term = f.q.strip()
        leads = leads.filter(
            Q(full_name__icontains=term) | Q(email__icontains=term) | Q(phone__icontains=term)
        )
    return leads


def change_marker() -> str:
    """Ändert sich, sobald ein Lead hinzukommt oder aktualisiert wird (für die Live-Abfrage)."""
    state = Lead.objects.aggregate(max_id=Max("id"), max_updated=Max("updated_at"))
    updated = state["max_updated"].timestamp() if state["max_updated"] else 0
    return f"{state['max_id'] or 0}-{int(updated * 1000)}"
