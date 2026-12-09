import type { FastifyPluginAsync } from 'fastify';

import { describeGraphError } from './graph-errors.js';
import type { MetaStatusService } from './meta-status.js';

interface MetaRoutesOptions {
  status: MetaStatusService;
}

/**
 * `GET  /api/meta/status`     – Zustand der Meta-Anbindung (`?refresh=true` umgeht den Cache)
 * `POST /api/meta/subscribe`  – App für leadgen-Webhooks der Seite abonnieren
 */
export const metaRoutes: FastifyPluginAsync<MetaRoutesOptions> = async (app, { status }) => {
  app.get<{ Querystring: { refresh?: string } }>('/status', async (request) =>
    status.getStatus({ refresh: request.query.refresh === 'true' }),
  );

  app.post('/subscribe', async (request, reply) => {
    try {
      const { pageId } = await status.subscribePage();
      request.log.info({ pageId }, 'App für leadgen-Webhooks der Seite abonniert');
      return await status.getStatus({ refresh: true });
    } catch (error) {
      const { message } = describeGraphError(error);
      request.log.error({ err: error }, 'Abonnieren der Seite fehlgeschlagen');
      return reply.code(502).send({ error: 'subscribe_failed', message });
    }
  });
};
