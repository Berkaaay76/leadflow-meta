from leads.campaigns import get_campaign_config
from leads.models import Lead

from .queries import change_marker


def dashboard(request):
    """Werte für Seitenleiste und Rahmen, auf jeder Dashboard-Seite gebraucht."""
    if request.path.startswith(("/webhooks/", "/api/")):
        return {}
    config = get_campaign_config()
    return {
        "nav_lead_count": Lead.objects.count(),
        "page_name": config.page_name if config else None,
        "live_marker": change_marker(),
    }
