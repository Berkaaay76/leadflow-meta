import base64
import hmac

from django.conf import settings
from django.http import HttpResponse


class DashboardBasicAuthMiddleware:
    """Schützt das Dashboard per HTTP Basic Auth, sobald DASHBOARD_USER/-PASSWORD gesetzt sind.

    Leads sind personenbezogene Daten und dürfen auf einem öffentlichen Server nicht frei
    erreichbar sein. Webhook und Health-Check bleiben offen: Den Webhook sichert die
    Meta-Signatur ab.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        credentials = settings.DASHBOARD_AUTH
        protected = credentials and not request.path.startswith(settings.PUBLIC_PATH_PREFIXES)
        if protected and not self._authorized(request, credentials):
            response = HttpResponse("Anmeldung erforderlich", status=401)
            response["WWW-Authenticate"] = 'Basic realm="leadflow", charset="UTF-8"'
            return response
        return self.get_response(request)

    @staticmethod
    def _authorized(request, credentials: tuple[str, str]) -> bool:
        scheme, _, encoded = request.headers.get("Authorization", "").partition(" ")
        if scheme != "Basic":
            return False
        try:
            provided = base64.b64decode(encoded).decode()
        except ValueError:
            return False
        expected = f"{credentials[0]}:{credentials[1]}"
        return hmac.compare_digest(provided.encode(), expected.encode())
