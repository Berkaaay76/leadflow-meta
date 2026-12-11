"""Anforderung 4 – Dedup: Meta stellt Meldungen mitunter mehrfach zu, gespeichert wird einmal."""

import threading

import pytest
from django.db import close_old_connections

from leads.models import Lead, WebhookEvent
from leads.services import LeadNotification, ingest

from .conftest import FORM_A, PAGE_ID, graph_error, lead_response, leadgen_payload, post_webhook


@pytest.mark.django_db
def test_speichert_einen_lead_bei_doppelter_meldung_nur_einmal(client):
    payload = leadgen_payload({"leadgen_id": "3001"})

    first = post_webhook(client, payload)
    second = post_webhook(client, payload)

    assert first.json()["created"] == 1
    assert second.status_code == 200  # Meta soll nicht erneut zustellen
    assert second.json()["duplicate"] == 1
    assert Lead.objects.count() == 1
    assert list(WebhookEvent.objects.values_list("outcome", flat=True).order_by("id")) == [
        "created",
        "duplicate",
    ]


@pytest.mark.django_db
def test_erkennt_dubletten_innerhalb_einer_gebuendelten_meldung(client):
    payload = leadgen_payload({"leadgen_id": "3002"}, {"leadgen_id": "3002"})
    response = post_webhook(client, payload)
    assert response.json() == {"received": 2, "created": 1, "duplicate": 1, "ignored": 0}
    assert Lead.objects.count() == 1


@pytest.mark.django_db
def test_speichert_unterschiedliche_leads_getrennt(client):
    post_webhook(client, leadgen_payload({"leadgen_id": "3003"}, {"leadgen_id": "3004"}))
    assert Lead.objects.count() == 2


@pytest.mark.django_db
def test_holt_einen_fehlgeschlagenen_abruf_bei_erneuter_meldung_nach(client, graph):
    graph.routes["GET /3005"] = [
        graph_error(2, "Service temporarily unavailable", status=503)
    ] * 3 + [lead_response("3005")]
    payload = leadgen_payload({"leadgen_id": "3005"})

    post_webhook(client, payload)
    assert Lead.objects.get().fetch_status == Lead.FetchStatus.FAILED

    post_webhook(client, payload)
    lead = Lead.objects.get()
    assert lead.fetch_status == Lead.FetchStatus.FETCHED
    assert lead.fetch_attempts == 2
    assert Lead.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_bleibt_bei_gleichzeitig_eintreffenden_meldungen_eindeutig():
    notification = LeadNotification(leadgen_id="3006", page_id=PAGE_ID, form_id=FORM_A)
    barrier = threading.Barrier(4)
    outcomes = []

    def deliver():
        barrier.wait()
        try:
            outcomes.append(ingest(notification, {})[0])
        finally:
            close_old_connections()

    threads = [threading.Thread(target=deliver) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert sorted(outcomes) == ["created", "duplicate", "duplicate", "duplicate"]
    assert Lead.objects.filter(leadgen_id="3006").count() == 1
