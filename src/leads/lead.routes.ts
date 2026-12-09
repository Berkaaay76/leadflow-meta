import type { FastifyPluginAsync } from 'fastify';

import type { LeadRepository } from './lead.repository.js';
import type { LeadService } from './lead.service.js';

interface LeadRoutesOptions {
  repository: LeadRepository;
  service: LeadService;
}

/**
 * `POST /api/leads/:id/refetch`     – Lead erneut bei Meta abrufen
 * `POST /api/leads/refetch-failed`  – alle fehlgeschlagenen Abrufe wiederholen, z. B. nach Token-Erneuerung
 */
export const leadRoutes: FastifyPluginAsync<LeadRoutesOptions> = async (
  app,
  { repository, service },
) => {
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
