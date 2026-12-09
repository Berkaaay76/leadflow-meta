/**
 * Anforderung 4 – Keine Dubletten:
 * Kommt dieselbe Meldung zweimal, wird der Lead trotzdem nur einmal gespeichert.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestApp, FakeLeadFetcher, leadgenPayload, postWebhook } from './helpers.js';

describe('Duplikatschutz', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('speichert einen Lead bei doppelter Meldung nur einmal', async () => {
    const fetcher = new FakeLeadFetcher();
    app = await createTestApp({ fetcher });
    const payload = leadgenPayload({ leadgenId: 'lead-dup' });

    const first = await postWebhook(app, payload);
    const second = await postWebhook(app, payload);
    await app.leads.service.whenIdle();

    // Beide Meldungen werden mit 200 bestätigt, sonst wiederholt Meta sie bis zu 36 Stunden.
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ created: 1, duplicate: 0 });
    expect(second.json()).toMatchObject({ created: 0, duplicate: 1 });

    expect(app.leads.repository.count()).toBe(1);
    expect(app.leads.repository.countWebhookEvents('lead-dup')).toEqual({
      created: 1,
      duplicate: 1,
    });
    // Der Lead wird auch nur einmal bei Meta abgerufen.
    expect(fetcher.calls).toEqual(['lead-dup']);
  });

  it('erkennt Dubletten auch innerhalb einer gebündelten Meldung', async () => {
    app = await createTestApp();

    const response = await postWebhook(
      app,
      leadgenPayload({ leadgenId: 'lead-batch' }, { leadgenId: 'lead-batch' }),
    );

    expect(response.json()).toMatchObject({ created: 1, duplicate: 1 });
    expect(app.leads.repository.count()).toBe(1);
  });

  it('bleibt bei gleichzeitig eintreffenden Meldungen eindeutig', async () => {
    app = await createTestApp();
    const payload = leadgenPayload({ leadgenId: 'lead-parallel' });

    const responses = await Promise.all(Array.from({ length: 5 }, () => postWebhook(app, payload)));

    expect(responses.every((response) => response.statusCode === 200)).toBe(true);
    expect(app.leads.repository.count()).toBe(1);
  });

  it('speichert unterschiedliche Leads getrennt', async () => {
    app = await createTestApp();

    await postWebhook(app, leadgenPayload({ leadgenId: 'lead-1' }, { leadgenId: 'lead-2' }));

    expect(app.leads.repository.count()).toBe(2);
  });

  it('holt einen fehlgeschlagenen Abruf bei erneuter Meldung nach – ohne neuen Datensatz', async () => {
    const fetcher = new FakeLeadFetcher();
    fetcher.failWith('token_invalid', 'Token abgelaufen');
    app = await createTestApp({ fetcher });
    const payload = leadgenPayload({ leadgenId: 'lead-retry' });

    await postWebhook(app, payload);
    await app.leads.service.whenIdle();
    expect(app.leads.repository.findByLeadgenId('lead-retry')?.fetchStatus).toBe('failed');

    fetcher.error = null; // z. B. Token wurde erneuert
    await postWebhook(app, payload);
    await app.leads.service.whenIdle();

    const lead = app.leads.repository.findByLeadgenId('lead-retry');
    expect(app.leads.repository.count()).toBe(1);
    expect(lead).toMatchObject({ fetchStatus: 'fetched', fetchAttempts: 2 });
  });
});
