from django.conf import settings
from django.core.cache import cache

from leads.campaigns import get_campaign_config
from leads.models import Lead
from meta.status import CACHE_KEY

from .queries import change_marker


def dashboard(request):
    """Werte für Seitenleiste und Rahmen, auf jeder Dashboard-Seite gebraucht."""
    if request.path.startswith(("/webhooks/", "/api/")):
        return {}
    config = get_campaign_config()
    return {
        "nav_lead_count": Lead.objects.count(),
        "page_name": config.page_name if config else None,
        "graph_api_version": settings.META.graph_api_version,
        "live_marker": change_marker(),
        # Nur aus dem Cache – die eigentliche Prüfung lädt nach und würde den Seitenaufbau bremsen.
        "nav_meta_state": getattr(cache.get(CACHE_KEY), "state", None),
    }
