import json

from django.core.paginator import Paginator
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404, render
from django.views.decorators.http import require_GET, require_POST

from leads.campaigns import get_campaign_config
from leads.models import Lead
from leads.services import fetch_and_store, refetch_failed
from meta import status as meta_status
from meta.graph import describe_error

from . import presenters, queries

RANGES = (7, 14, 30)
DAYS_COOKIE = "leadflow-days"
PAGE_SIZE = 25
STATUS_OPTIONS = [("all", "Alle Status"), *Lead.FetchStatus.choices]


def _trigger(response: HttpResponse, **events) -> HttpResponse:
    """Löst Ereignisse im Browser aus (htmx `HX-Trigger`), z. B. einen Hinweis oder ein Neuladen."""
    response["HX-Trigger"] = json.dumps(events)
    return response


def _toast(tone: str, title: str, text: str | None = None) -> dict:
    return {"tone": tone, "title": title, "text": text}


# --- Übersicht --------------------------------------------------------------------------


@require_GET
def overview(request: HttpRequest) -> HttpResponse:
    try:
        days = int(request.GET.get("tage") or request.COOKIES.get(DAYS_COOKIE) or 14)
    except ValueError:
        days = 14
    days = days if days in RANGES else 14

    config = get_campaign_config()
    series = presenters.build_series(config)
    totals = queries.totals()
    activity = queries.activity(days)

    response = render(
        request,
        "dashboard/overview.html",
        {
            "days": days,
            "ranges": RANGES,
            "totals": totals,
            "activity": activity,
            "change": presenters.change(activity.current, activity.previous),
            "sparkline": presenters.sparkline([day.total for day in activity.days]),
            "chart": presenters.build_chart(activity, series),
            "campaign_rows": presenters.campaign_rows(config, totals, series),
            "recent_leads": Lead.objects.all()[:6],
            "series": presenters.series_lookup(series),
            # Nur für den Leerzustand nötig (Schritt „Meta verbinden“), dann aus dem Cache.
            "meta": meta_status.get_status() if totals.all == 0 else None,
        },
    )
    response.set_cookie(DAYS_COOKIE, str(days), max_age=365 * 86_400, samesite="Lax")
    return response


# --- Leads ------------------------------------------------------------------------------


@require_GET
def lead_list(request: HttpRequest) -> HttpResponse:
    config = get_campaign_config()
    series = presenters.build_series(config)
    valid_campaigns = {"all", *(s.key for s in series)}
    valid_status = {value for value, _ in STATUS_OPTIONS}

    lead_filter = queries.LeadFilter(
        campaign=request.GET.get("kampagne")
        if request.GET.get("kampagne") in valid_campaigns
        else "all",
        status=request.GET.get("status") if request.GET.get("status") in valid_status else "all",
        q=request.GET.get("q", "")[:100],
    )
    page = Paginator(queries.filtered_leads(lead_filter), PAGE_SIZE).get_page(
        request.GET.get("seite")
    )
    totals = queries.totals()

    tabs = [{"key": "all", "label": "Alle", "count": totals.all, "dot": None}]
    tabs += [
        {"key": s.key, "label": s.label, "count": totals.by_campaign.get(s.key, 0), "dot": s.dot}
        for s in series
        if s.key != queries.UNASSIGNED
    ]
    tabs.append(
        {
            "key": queries.UNASSIGNED,
            "label": "Nicht zugeordnet",
            "count": totals.unassigned,
            "dot": presenters.UNASSIGNED_SERIES.dot,
        }
    )

    return render(
        request,
        "dashboard/leads.html",
        {
            "filter": lead_filter,
            "is_filtered": lead_filter != queries.LeadFilter(),
            "page": page,
            "tabs": tabs,
            "status_options": STATUS_OPTIONS,
            "totals": totals,
            "series": presenters.series_lookup(series),
        },
    )


@require_GET
def lead_detail(request: HttpRequest, lead_id: int) -> HttpResponse:
    return _render_detail(request, get_object_or_404(Lead, pk=lead_id))


@require_POST
def lead_refetch(request: HttpRequest, lead_id: int) -> HttpResponse:
    get_object_or_404(Lead, pk=lead_id)
    lead = fetch_and_store(lead_id)
    toast = (
        _toast("success", "Lead vollständig abgerufen")
        if lead.fetch_status == Lead.FetchStatus.FETCHED
        else _toast("error", "Abruf erneut fehlgeschlagen", lead.fetch_error_message)
    )
    return _trigger(_render_detail(request, lead), toast=toast, **{"leads-changed": {}})


def _render_detail(request: HttpRequest, lead: Lead) -> HttpResponse:
    series = presenters.series_lookup(presenters.build_series(get_campaign_config()))
    # Im Panel wird nur der Inhalt nachgeladen, direkt aufgerufen die ganze Seite.
    template = "dashboard/partials/lead_detail.html" if request.htmx else "dashboard/lead_page.html"
    return render(request, template, {"lead": lead, "series": series})


@require_POST
def leads_refetch_failed(request: HttpRequest) -> HttpResponse:
    result = refetch_failed()
    toast = _toast(
        "success" if result["failed"] == 0 else "error",
        f"{result['fetched']} von {result['retried']} Leads abgerufen",
        "Der Grund steht bei den betroffenen Leads." if result["failed"] else None,
    )
    return _trigger(HttpResponse(status=204), toast=toast, **{"leads-changed": {}})


# --- Verbindung -------------------------------------------------------------------------


def _connection(request: HttpRequest, status, **events) -> HttpResponse:
    config = get_campaign_config()
    response = render(
        request,
        "dashboard/connection.html",
        {
            "status": status,
            "config": config,
            "series": presenters.series_lookup(presenters.build_series(config)),
        },
    )
    return _trigger(response, **events) if events else response


@require_GET
def connection(request: HttpRequest) -> HttpResponse:
    return _connection(request, meta_status.get_status())


@require_POST
def connection_refresh(request: HttpRequest) -> HttpResponse:
    return _connection(request, meta_status.get_status(refresh=True))


@require_POST
def connection_subscribe(request: HttpRequest) -> HttpResponse:
    try:
        meta_status.subscribe_page()
    except Exception as error:
        message = str(error) if isinstance(error, RuntimeError) else describe_error(error)[1]
        return _connection(
            request,
            meta_status.get_status(),
            toast=_toast("error", "Abonnieren fehlgeschlagen", message),
        )
    return _connection(
        request,
        meta_status.get_status(refresh=True),
        toast=_toast("success", "Seite abonniert", "Meta sendet jetzt Lead-Webhooks."),
    )


# --- Bausteine, die nachgeladen werden ---------------------------------------------------


@require_GET
def alerts(request: HttpRequest) -> HttpResponse:
    """Hinweise oben auf jeder Seite. Lädt nach, damit die Meta-Prüfung den Seitenaufbau nicht bremst."""
    return render(
        request,
        "dashboard/partials/alerts.html",
        {"meta": meta_status.get_status(), "failed": queries.totals().failed},
    )


@require_GET
def live(request: HttpRequest) -> HttpResponse:
    """Live-Aktualisierung per Abfrage alle paar Sekunden.

    Unverändert: 204, htmx tut nichts. Sonst kommt ein neuer Abfrage-Baustein mit neuem Stand
    zurück, und `leads-changed` lässt die sichtbaren Bereiche neu laden.
    """
    previous = request.GET.get("stand", "")
    marker = queries.change_marker()
    if marker == previous:
        return HttpResponse(status=204)

    response = render(request, "dashboard/partials/live.html", {"marker": marker, "oob": True})
    if not previous:
        return response

    try:
        last_id = int(previous.split("-")[0])
    except ValueError:
        last_id = 0
    new_leads = list(Lead.objects.filter(id__gt=last_id).order_by("-id")[:3])
    events: dict = {"leads-changed": {"new": [lead.pk for lead in new_leads]}}
    if new_leads:
        lead = new_leads[0]
        events["toast"] = _toast(
            "success",
            f"Neuer Lead: {lead.full_name}" if lead.full_name else "Neuer Lead eingegangen",
            lead.campaign_name or "Nicht zugeordnet",
        )
    return _trigger(response, **events)
