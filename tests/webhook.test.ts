/**
 * Anforderung 1 und 3 – Webhook empfangen und Lead abrufen.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createTestApp,
  FakeLeadFetcher,
  FORM_B,
  leadgenPayload,
  postWebhook,
  VERIFY_TOKEN,
} from './helpers.js';

describe('GET /webhooks/meta – Verifizierung der Callback-URL', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  const verify = (query: Record<string, string>) =>
    app.inject({ method: 'GET', url: '/webhooks/meta', query });

  it('antwortet mit der Challenge, wenn das Verify Token stimmt', async () => {
    app = await createTestApp();

    const response = await verify({
      'hub.mode': 'subscribe',
      'hub.verify_token': VERIFY_TOKEN,
      'hub.challenge': '1158201444',
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('1158201444');
    expect(response.headers['content-type']).toContain('text/plain');
  });

  it('lehnt ein falsches Verify Token ab', async () => {
    app = await createTestApp();

    const response = await verify({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'falsch',
      'hub.challenge': '1158201444',
    });

    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain('1158201444');
  });

  it('lehnt Aufrufe ohne hub.mode=subscribe ab', async () => {
    app = await createTestApp();

    const response = await verify({ 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '1' });

    expect(response.statusCode).toBe(403);
  });

  it('meldet verständlich, wenn kein Verify Token konfiguriert ist', async () => {
    app = await createTestApp({ env: { META_VERIFY_TOKEN: '' } });

    const response = await verify({ 'hub.mode': 'subscribe', 'hub.challenge': '1' });

    expect(response.statusCode).toBe(503);
    expect(response.json().message).toContain('META_VERIFY_TOKEN');
  });
});

describe('POST /webhooks/meta – Verarbeitung', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('ruft den vollständigen Lead bei Meta ab und speichert Kontaktdaten und Formularfelder', async () => {
    const fetcher = new FakeLeadFetcher();
    app = await createTestApp({ fetcher });

    await postWebhook(app, leadgenPayload({ leadgenId: 'lead-full', formId: FORM_B }));
    await app.leads.service.whenIdle();

    expect(fetcher.calls).toEqual(['lead-full']);
    expect(app.leads.repository.findByLeadgenId('lead-full')).toMatchObject({
      fetchStatus: 'fetched',
      campaignKey: 'kampagne-b',
      fullName: 'Erika Mustermann',
      email: 'erika@example.com',
      phone: '+49 151 00000000',
      metaCreatedAt: '2026-12-09T10:00:00.000Z',
      fieldData: expect.arrayContaining([
        { name: 'wofür_interessierst_du_dich?', values: ['Website'] },
      ]),
    });
  });

  it('speichert den Lead trotzdem, wenn der Abruf scheitert, und hält den Grund fest', async () => {
    const fetcher = new FakeLeadFetcher();
    fetcher.failWith('permission_missing', 'Berechtigung leads_retrieval fehlt');
    app = await createTestApp({ fetcher });

    const response = await postWebhook(app, leadgenPayload({ leadgenId: 'lead-err' }));
    await app.leads.service.whenIdle();

    expect(response.statusCode).toBe(200);
    expect(app.leads.repository.findByLeadgenId('lead-err')).toMatchObject({
      fetchStatus: 'failed',
      fetchErrorCode: 'permission_missing',
      fetchErrorMessage: 'Berechtigung leads_retrieval fehlt',
      campaignKey: 'kampagne-a',
    });
  });

  it('markiert den Abruf als nicht konfiguriert, solange kein Page Access Token gesetzt ist', async () => {
    app = await createTestApp({ fetcher: null });

    await postWebhook(app, leadgenPayload({ leadgenId: 'lead-no-token' }));
    await app.leads.service.whenIdle();

    const lead = app.leads.repository.findByLeadgenId('lead-no-token');
    expect(lead).toMatchObject({ fetchStatus: 'failed', fetchErrorCode: 'not_configured' });
    expect(lead?.fetchErrorMessage).toContain('META_PAGE_ACCESS_TOKEN');
  });

  it('ignoriert Änderungen an anderen Feldern als leadgen', async () => {
    app = await createTestApp();

    const response = await postWebhook(app, {
      object: 'page',
      entry: [{ id: '1', time: 1, changes: [{ field: 'feed', value: { item: 'post' } }] }],
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ received: 0, ignored: 1 });
  });

  it('überspringt unvollständige leadgen-Änderungen, ohne den Rest des Batches zu verwerfen', async () => {
    app = await createTestApp();
    const payload = leadgenPayload({ leadgenId: 'lead-valid' });
    payload.entry.push({
      id: '1',
      time: 1,
      changes: [{ field: 'leadgen', value: { page_id: '1' } as never }],
    });

    const response = await postWebhook(app, payload);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ created: 1, ignored: 1 });
  });

  it('antwortet mit 400 auf eine signierte, aber kaputte Meldung', async () => {
    app = await createTestApp();

    const response = await postWebhook(app, { kein: 'webhook' });

    expect(response.statusCode).toBe(400);
  });
});
