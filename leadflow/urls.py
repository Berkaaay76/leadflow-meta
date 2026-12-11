from django.urls import include, path

from leadflow.views import health
from meta.views import webhook

urlpatterns = [
    path("webhooks/meta", webhook, name="webhook"),
    path("api/health", health, name="health"),
    path("", include("dashboard.urls")),
]
