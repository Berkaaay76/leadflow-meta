import { EventEmitter } from 'node:events';

import type { FastifyBaseLogger } from 'fastify';

import { LeadFetchError, type LeadFetcher } from '../meta/lead-fetcher.js';
import type { LeadgenNotification } from '../meta/webhook.schema.js';
import type { CampaignConfig } from './campaign-config.js';
import { resolveCampaign } from './campaign-resolver.js';
import { extractContact } from './lead-fields.js';
import type { Lead, LeadRepository } from './lead.repository.js';

export interface LeadServiceDeps {
  repository: LeadRepository;
  campaigns: CampaignConfig | null;
  /** `null`, solange kein Page Access Token konfiguriert ist. */
  fetcher: LeadFetcher | null;
  logger: FastifyBaseLogger;
  now?: () => Date;
}

export type IngestOutcome = 'created' | 'duplicate';

/** Änderung an einem Lead – speist die Live-Aktualisierung des Dashboards. */
export interface LeadEvent {
  type: 'created' | 'updated';
  lead: Lead;
}

/**
 * Fachlogik für eingehende Leads:
 *   1. Kampagne zuordnen
 *   2. Lead speichern – genau einmal pro `leadgen_id`
 *   3. Vollständigen Lead im Hintergrund bei Meta abrufen
 *
 * Schritt 3 läuft bewusst nach der Antwort an Meta: Meta erwartet schnell ein 200 OK
 * und wiederholt die Meldung sonst bis zu 36 Stunden lang.
 */
export class LeadService {
  /** Meldet neue und aktualisierte Leads (`'lead'`), z. B. an verbundene Dashboards. */
  readonly events = new EventEmitter<{ lead: [LeadEvent] }>();

  private readonly inFlight = new Set<Promise<void>>();
  private readonly now: () => Date;

  constructor(private readonly deps: LeadServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  ingest(
    notification: LeadgenNotification,
    rawValue: unknown,
  ): { outcome: IngestOutcome; lead: Lead } {
    const assignment = resolveCampaign(
      notification.pageId,
      notification.formId,
      this.deps.campaigns,
    );
    const receivedAt = this.now().toISOString();

    const { created, lead } = this.deps.repository.transaction(() => {
      const result = this.deps.repository.insertIfNew({
        leadgenId: notification.leadgenId,
        pageId: notification.pageId,
        formId: notification.formId,
        adId: notification.adId,
        adgroupId: notification.adgroupId,
        campaignKey: assignment.status === 'assigned' ? assignment.campaignKey : null,
        campaignName: assignment.status === 'assigned' ? assignment.campaignName : null,
        formName: assignment.formName,
        unassignedReason: assignment.status === 'unassigned' ? assignment.reason : null,
        metaCreatedAt:
          notification.createdTime !== null
            ? new Date(notification.createdTime * 1000).toISOString()
            : null,
        receivedAt,
      });

      this.deps.repository.recordWebhookEvent({
        receivedAt,
        leadgenId: notification.leadgenId,
        pageId: notification.pageId,
        formId: notification.formId,
        outcome: result.created ? 'created' : 'duplicate',
        payload: rawValue,
      });

      return result;
    });

    const log = this.deps.logger.child({ leadgenId: lead.leadgenId, leadId: lead.id });

    if (created) {
      log.info(
        { campaign: lead.campaignKey ?? `nicht zugeordnet (${lead.unassignedReason})` },
        'Neuer Lead gespeichert',
      );
      this.events.emit('lead', { type: 'created', lead });
      this.scheduleFetch(lead.id);
    } else {
      log.info('Doppelte Meldung – Lead existiert bereits, wird nicht erneut gespeichert');
      // Eine erneute Meldung ist eine gute Gelegenheit, einen fehlgeschlagenen Abruf nachzuholen.
      if (lead.fetchStatus === 'failed') this.scheduleFetch(lead.id);
    }

    return { outcome: created ? 'created' : 'duplicate', lead };
  }

  /** Startet den Abruf eines Leads erneut (z. B. nach Erneuern des Tokens). */
  retryFetch(leadId: number): Promise<void> {
    return this.scheduleFetch(leadId);
  }

  /** Wartet, bis alle laufenden Hintergrund-Abrufe fertig sind (Tests, Herunterfahren). */
  async whenIdle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  private scheduleFetch(leadId: number): Promise<void> {
    const task = this.fetchAndStore(leadId)
      .then(() => this.emitUpdated(leadId))
      .finally(() => this.inFlight.delete(task));
    this.inFlight.add(task);
    return task;
  }

  private emitUpdated(leadId: number): void {
    const lead = this.deps.repository.findById(leadId);
    if (lead) this.events.emit('lead', { type: 'updated', lead });
  }

  private async fetchAndStore(leadId: number): Promise<void> {
    const { repository, fetcher, logger } = this.deps;
    const lead = repository.findById(leadId);
    if (!lead) return;

    const log = logger.child({ leadgenId: lead.leadgenId, leadId });

    if (!fetcher) {
      repository.markFetchFailed(
        leadId,
        {
          code: 'not_configured',
          message:
            'Lead-Details können nicht abgerufen werden: META_PAGE_ACCESS_TOKEN ist nicht gesetzt.',
        },
        this.now().toISOString(),
      );
      log.warn('Lead-Abruf übersprungen – kein Page Access Token konfiguriert');
      return;
    }

    try {
      const data = await fetcher.fetchLead(lead.leadgenId);
      repository.markFetched(
        leadId,
        {
          ...extractContact(data.fieldData),
          fieldData: data.fieldData,
          metaCreatedAt: data.createdTime,
        },
        this.now().toISOString(),
      );
      log.info('Lead-Details von Meta abgerufen');
    } catch (error) {
      const fetchError =
        error instanceof LeadFetchError
          ? error
          : new LeadFetchError('unknown', `Unerwarteter Fehler beim Abruf: ${String(error)}`);

      repository.markFetchFailed(
        leadId,
        { code: fetchError.code, message: fetchError.message },
        this.now().toISOString(),
      );
      log.error(
        { code: fetchError.code, metaErrorCode: fetchError.metaErrorCode },
        `Lead-Abruf fehlgeschlagen: ${fetchError.message}`,
      );
    }
  }
}
