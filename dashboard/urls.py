from django.urls import path

from . import views

urlpatterns = [
    path("", views.overview, name="overview"),
    path("leads", views.lead_list, name="leads"),
    path("leads/abrufen", views.leads_refetch_failed, name="leads-refetch-failed"),
    path("leads/<int:lead_id>", views.lead_detail, name="lead"),
    path("leads/<int:lead_id>/abrufen", views.lead_refetch, name="lead-refetch"),
    path("teile/hinweise", views.alerts, name="alerts"),
    path("teile/live", views.live, name="live"),
]
