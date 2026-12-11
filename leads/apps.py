from django.apps import AppConfig


class LeadsConfig(AppConfig):
    name = "leads"
    verbose_name = "Leads"

    def ready(self):
        # Eine fehlerhafte campaigns.json soll den Start sofort abbrechen, nicht erst beim ersten Lead.
        from leads.campaigns import get_campaign_config

        get_campaign_config()
