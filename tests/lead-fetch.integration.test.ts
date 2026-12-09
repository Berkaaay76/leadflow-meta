/**
 * Anforderung 3 und 6 im Zusammenspiel: Webhook → Graph API → Datenbank,
 * inklusive abgelaufenem Token und erneutem Abruf nach der Token-Erneuerung.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createFakeGraph,
  createTestApp,
  FORM_B,
  graphError,
  leadgenPayload,
  postWebhook,
} from './helpers.js';

const lead = (id: string) => ({
  body: {
    id,
    created_time: '2026-12-09T10:15:30+0000',
    form_id: FORM_B,
    field_data: [
      { name: 'full_name', values: ['Max Mustermann'] },
      { name: 'email', values: ['max@example.com'] },
      { name: 'phone_number', values: ['+4915100000000'] },
    ],
  },
});

describe('Lead-Abruf über die Graph API', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('speichert den vollständigen Lead nach dem Webhook', async () => {
    const graph = createFakeGraph({ 'GET /lead-g1': lead('lead-g1') });
    app = await createTestApp({ graphFetch: graph.fetchImpl });

    await postWebhook(app, leadgenPayload({ leadgenId: 'lead-g1', formId: FORM_B }));
    await app.leads.service.whenIdle();

    expect(app.leads.repository.findByLeadgenId('lead-g1')).toMatchObject({
      fetchStatus: 'fetched',
      campaignKey: 'kampagne-b',
      fullName: 'Max Mustermann',
      email: 'max@example.com',
      phone: '+4915100000000',
    });
  });

  it('meldet einen abgelaufenen Token am Lead und holt den Abruf später nach', async () => {
    const graph = createFakeGraph({
      'GET /lead-g2': [graphError(190, 'Session has expired', 463, 401), lead('lead-g2')],
    });
    app = await createTestApp({ graphFetch: graph.fetchImpl });

    // Webhook kommt an, Token ist abgelaufen: Dienst stürzt nicht ab, Lead bleibt erhalten.
    const webhook = await postWebhook(app, leadgenPayload({ leadgenId: 'lead-g2' }));
    await app.leads.service.whenIdle();

    expect(webhook.statusCode).toBe(200);
    const failed = app.leads.repository.findByLeadgenId('lead-g2');
    expect(failed).toMatchObject({ fetchStatus: 'failed', fetchErrorCode: 'token_invalid' });
    expect(failed?.fetchErrorMessage).toContain('abgelaufen');

    // Nach der Token-Erneuerung: alle fehlgeschlagenen Abrufe wiederholen.
    const retry = await app.inject({ method: 'POST', url: '/api/leads/refetch-failed' });

    expect(retry.json()).toEqual({ retried: 1, fetched: 1, failed: 0 });
    expect(app.leads.repository.findByLeadgenId('lead-g2')).toMatchObject({
      fetchStatus: 'fetched',
      fetchErrorCode: null,
      fullName: 'Max Mustermann',
    });
  });

  it('ruft einen einzelnen Lead erneut ab', async () => {
    const graph = createFakeGraph({
      'GET /lead-g3': [graphError(200, 'Requires leads_retrieval permission'), lead('lead-g3')],
    });
    app = await createTestApp({ graphFetch: graph.fetchImpl });
    await postWebhook(app, leadgenPayload({ leadgenId: 'lead-g3' }));
    await app.leads.service.whenIdle();
    const id = app.leads.repository.findByLeadgenId('lead-g3')?.id;

    const response = await app.inject({ method: 'POST', url: `/api/leads/${id}/refetch` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ fetchStatus: 'fetched', fetchAttempts: 2 });
  });

  it('antwortet mit 404 für unbekannte Leads', async () => {
    app = await createTestApp();

    const response = await app.inject({ method: 'POST', url: '/api/leads/999/refetch' });

    expect(response.statusCode).toBe(404);
  });
});
