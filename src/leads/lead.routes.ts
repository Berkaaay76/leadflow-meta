import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import type { LeadRepository } from './lead.repository.js';
import type { LeadService } from './lead.service.js';

interface LeadRoutesOptions {
  repository: LeadRepository;
  service: LeadService;
}

const listQuerySchema = z.object({
  campaign: z.string().max(64).optional(),
  status: z.enum(['pending', 'fetched', 'failed']).optional(),
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/**
 * `GET  /api/leads`                 – Leads, neueste zuerst; Filter: campaign, status, q, limit, offset
 * `GET  /api/leads/:id`             – ein Lead mit allen Formularfeldern
 * `POST /api/leads/:id/refetch`     – Lead erneut bei Meta abrufen
 * `POST /api/leads/refetch-failed`  – alle fehlgeschlagenen Abrufe wiederholen, z. B. nach Token-Erneuerung
 */
export const leadRoutes: FastifyPluginAsync<LeadRoutesOptions> = async (
  app,
  { repository, service },
) => {
  app.get('/', async (request, reply) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply
        .code(400)
        .send({ error: 'invalid_query', message: query.error.issues[0]?.message });
    }
    const { campaign, status, q, limit, offset } = query.data;
    return repository.list({ campaign, status, search: q, limit, offset });
  });

  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const lead = Number.isInteger(id) ? repository.findById(id) : null;
    return lead ?? reply.code(404).send({ error: 'not_found', message: 'Lead nicht gefunden' });
  });

  app.post<{ Params: { id: string } }>('/:id/refetch', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || !repository.findById(id)) {
      return reply.code(404).send({ error: 'not_found', message: 'Lead nicht gefunden' });
    }

    await service.retryFetch(id);
    return repository.findById(id);
  });

  app.post('/refetch-failed', async () => {
    const ids = repository.findIdsByFetchStatus('failed');

    // Nacheinander statt parallel – schont das Rate Limit der Graph API.
    for (const id of ids) {
      await service.retryFetch(id);
    }

    const stillFailed = ids.filter((id) => repository.findById(id)?.fetchStatus === 'failed');
    return {
      retried: ids.length,
      fetched: ids.length - stillFailed.length,
      failed: stillFailed.length,
    };
  });
};
