from django.db import models
from django.db.models import Q


class Lead(models.Model):
    class FetchStatus(models.TextChoices):
        PENDING = "pending", "Wird abgerufen"
        FETCHED = "fetched", "Vollständig"
        FAILED = "failed", "Fehlgeschlagen"

    class UnassignedReason(models.TextChoices):
        FOREIGN_PAGE = "foreign_page", "Fremde Seite"
        UNKNOWN_FORM = "unknown_form", "Unbekanntes Formular"
        NOT_CONFIGURED = "not_configured", "Keine Konfiguration"

    # Die Meta-Lead-ID ist eindeutig: Der UNIQUE-Index verhindert Dubletten auch dann,
    # wenn Meta dieselbe Meldung mehrfach oder gleichzeitig schickt.
    leadgen_id = models.CharField(max_length=64, unique=True)
    page_id = models.CharField(max_length=64)
    form_id = models.CharField(max_length=64)
    ad_id = models.CharField(max_length=64, null=True, blank=True)
    adgroup_id = models.CharField(max_length=64, null=True, blank=True)

    campaign_key = models.CharField(max_length=64, null=True, blank=True, db_index=True)
    campaign_name = models.CharField(max_length=200, null=True, blank=True)
    form_name = models.CharField(max_length=200, null=True, blank=True)
    unassigned_reason = models.CharField(
        max_length=20, choices=UnassignedReason.choices, null=True, blank=True
    )

    fetch_status = models.CharField(
        max_length=10, choices=FetchStatus.choices, default=FetchStatus.PENDING
    )
    fetch_error_code = models.CharField(max_length=40, null=True, blank=True)
    fetch_error_message = models.TextField(null=True, blank=True)
    fetch_attempts = models.PositiveIntegerField(default=0)

    full_name = models.CharField(max_length=200, null=True, blank=True)
    email = models.CharField(max_length=254, null=True, blank=True)
    phone = models.CharField(max_length=64, null=True, blank=True)
    # Alle Formularfelder, wie Meta sie liefert: [{"name": ..., "values": [...]}]
    field_data = models.JSONField(default=list)

    meta_created_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(db_index=True)
    updated_at = models.DateTimeField()

    class Meta:
        ordering = ["-received_at", "-id"]
        constraints = [
            # Entweder einer Kampagne zugeordnet oder mit Begründung nicht zugeordnet.
            models.CheckConstraint(
                condition=Q(campaign_key__isnull=True, unassigned_reason__isnull=False)
                | Q(campaign_key__isnull=False, unassigned_reason__isnull=True),
                name="lead_assigned_xor_reason",
            )
        ]

    def __str__(self) -> str:
        return f"{self.full_name or 'Lead'} ({self.leadgen_id})"

    @property
    def answers(self) -> list[dict]:
        """Formularantworten ohne die Kontaktfelder, die schon oben stehen."""
        return [field for field in self.field_data if field.get("name") not in CONTACT_FIELDS]


CONTACT_FIELDS = {"full_name", "first_name", "last_name", "email", "phone_number", "phone"}


class WebhookEvent(models.Model):
    """Protokoll jeder leadgen-Meldung, auch der doppelten – hilft bei der Fehlersuche."""

    class Outcome(models.TextChoices):
        CREATED = "created", "Neu"
        DUPLICATE = "duplicate", "Doppelt"

    received_at = models.DateTimeField()
    leadgen_id = models.CharField(max_length=64, db_index=True)
    page_id = models.CharField(max_length=64)
    form_id = models.CharField(max_length=64)
    outcome = models.CharField(max_length=10, choices=Outcome.choices)
    payload = models.JSONField()

    def __str__(self) -> str:
        return f"{self.leadgen_id} ({self.get_outcome_display()})"
