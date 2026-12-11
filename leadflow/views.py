import time

from django.conf import settings
from django.http import JsonResponse

from leadflow.env import missing_meta_settings
from leads.campaigns import get_campaign_config

STARTED = time.monotonic()


def health(request):
    """Liveness-Check für Docker. Antwortet immer mit 200, solange der Prozess läuft:
    Fehlende Meta-Zugangsdaten sind kein Grund für einen Neustart, werden aber gemeldet."""
    missing = missing_meta_settings(settings.META)
    campaigns = get_campaign_config()
    return JsonResponse(
        {
            "status": "ok",
            "uptimeSeconds": round(time.monotonic() - STARTED),
            "meta": {
                "configured": not missing,
                "missing": missing,
                "graphApiVersion": settings.META.graph_api_version,
            },
            "campaigns": {
                "configured": campaigns is not None,
                "count": len(campaigns.campaigns) if campaigns else 0,
            },
        }
    )
