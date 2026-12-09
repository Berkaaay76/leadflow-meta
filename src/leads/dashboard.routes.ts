import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import type { CampaignConfig } from './campaign-config.js';
import type { LeadRepository } from './lead.repository.js';
import type { LeadEvent, LeadService } from './lead.service.js';

interface DashboardRoutesOptions {
  repository: LeadRepository;
  service: LeadService;
  campaigns: CampaignConfig | null;
  graphApiVersion: string;
}

/** Abstand der Keep-alive-Kommentare – hält Proxys (Caddy, ngrok) die Verbindung offen. */
const KEEP_ALIVE_MS = 25_000;

/**
 * `GET /api/overview` – Kennzahlen und Kampagnen für Kopfbereich und Filter
 * `GET /api/events`   – Server-Sent Events: neue und aktualisierte Leads in Echtzeit
 */
export const dashboardRoutes: FastifyPluginAsync<DashboardRoutesOptions> = async (
  app,
  { repository, service, campaigns, graphApiVersion },
) => {
  /**
   * Offene Live-Verbindungen. `preClose` schließt sie, bevor der Server auf das Ende aller
   * Verbindungen wartet – sonst würde ein offenes Dashboard das Herunterfahren blockieren.
   */
  const openStreams = new Set<() => void>();
  app.addHook('preClose', async () => {
    for (const closeStream of openStreams) closeStream();
  });

  const overviewQuery = z.object({
    days: z.coerce.number().int().min(1).max(90).default(14),
    // Minuten östlich von UTC, wie `-new Date().getTimezoneOffset()` im Browser
    tz: z.coerce.number().int().min(-840).max(840).default(0),
  });

  app.get('/overview', async (request, reply) => {
    const query = overviewQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: 'invalid_query', message: 'Ungültige Parameter' });
    }
    const now = new Date();
    const counts = repository.counts(now);
    const activity = repository.activity(now, query.data.days, query.data.tz);

    return {
      page: campaigns ? { id: campaigns.pageId, name: campaigns.pageName ?? null } : null,
      campaigns: (campaigns?.campaigns ?? []).map((campaign) => ({
        key: campaign.key,
        name: campaign.name,
        forms: campaign.forms,
        count: counts.byCampaign[campaign.key] ?? 0,
      })),
      totals: {
        all: counts.total,
        last24h: counts.last24h,
        unassigned: counts.unassigned,
        failed: counts.failed,
        pending: counts.pending,
      },
      unassignedByReason: counts.unassignedByReason,
      activity,
      graphApiVersion,
    };
  });

  app.get('/events', (request, reply) => {
    reply.hijack();
    const stream = reply.raw;

    stream.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Verhindert Pufferung durch Reverse Proxys wie nginx.
      'x-accel-buffering': 'no',
    });
    stream.write('retry: 3000\n\n');

    const send = (event: LeadEvent) => {
      try {
        const payload = {
          type: event.type,
          lead: {
            id: event.lead.id,
            fullName: event.lead.fullName,
            campaignKey: event.lead.campaignKey,
            campaignName: event.lead.campaignName,
            fetchStatus: event.lead.fetchStatus,
          },
        };
        stream.write(`event: lead\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (error) {
        request.log.warn({ err: error }, 'Live-Event konnte nicht gesendet werden');
      }
    };

    const keepAlive = setInterval(() => stream.write(': ping\n\n'), KEEP_ALIVE_MS);
    service.events.on('lead', send);

    const close = () => {
      clearInterval(keepAlive);
      service.events.off('lead', send);
      openStreams.delete(close);
      if (!stream.writableEnded) stream.end();
    };
    openStreams.add(close);
    request.raw.on('close', close);
  });
};
