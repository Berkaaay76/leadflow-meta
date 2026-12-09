/**
 * Anforderung 7 – Speichern und anzeigen: API für das Dashboard.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '../src/db/database.js';
import { LeadRepository } from '../src/leads/lead.repository.js';
import {
  createTestApp,
  FakeLeadFetcher,
  FOREIGN_PAGE_ID,
  FORM_A,
  FORM_B,
  leadgenPayload,
  PAGE_ID,
  postWebhook,
  UNKNOWN_FORM,
} from './helpers.js';

describe('Dashboard-API', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = await createTestApp({ fetcher: new FakeLeadFetcher() });

    // Je ein Lead pro Fall, in fester Reihenfolge
    for (const change of [
      { leadgenId: 'a-1', formId: FORM_A },
      { leadgenId: 'a-2', formId: FORM_A },
      { leadgenId: 'b-1', formId: FORM_B },
      { leadgenId: 'x-unknown', formId: UNKNOWN_FORM },
      { leadgenId: 'x-foreign', pageId: FOREIGN_PAGE_ID },
    ]) {
      await postWebhook(app, leadgenPayload(change));
    }
    await app.leads.service.whenIdle();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = async (url: string) => {
    const response = await app.inject({ method: 'GET', url });
    return { status: response.statusCode, body: response.json() };
  };

  describe('GET /api/leads', () => {
    it('liefert alle Leads, neueste zuerst', async () => {
      const { body } = await get('/api/leads');

      expect(body.total).toBe(5);
      expect(body.items.map((lead: { leadgenId: string }) => lead.leadgenId)).toEqual([
        'x-foreign',
        'x-unknown',
        'b-1',
        'a-2',
        'a-1',
      ]);
    });

    it('filtert nach Kampagne', async () => {
      const { body } = await get('/api/leads?campaign=kampagne-a');

      expect(body.total).toBe(2);
      expect(
        body.items.every((lead: { campaignKey: string }) => lead.campaignKey === 'kampagne-a'),
      ).toBe(true);
    });

    it('filtert nicht zugeordnete Leads', async () => {
      const { body } = await get('/api/leads?campaign=unassigned');

      expect(
        body.items.map((lead: { unassignedReason: string }) => lead.unassignedReason).sort(),
      ).toEqual(['foreign_page', 'unknown_form']);
    });

    it('sucht in Name und E-Mail', async () => {
      expect((await get('/api/leads?q=Erika')).body.total).toBe(5);
      expect((await get('/api/leads?q=erika@example')).body.total).toBe(5);
      expect((await get('/api/leads?q=Unbekannt')).body.total).toBe(0);
    });

    it('nimmt Platzhalterzeichen in der Suche wörtlich', async () => {
      expect((await get(`/api/leads?q=${encodeURIComponent('%')}`)).body.total).toBe(0);
      expect((await get('/api/leads?q=_')).body.total).toBe(0);
    });

    it('blättert mit limit und offset', async () => {
      const { body } = await get('/api/leads?limit=2&offset=2');

      expect(body.total).toBe(5);
      expect(body.items.map((lead: { leadgenId: string }) => lead.leadgenId)).toEqual([
        'b-1',
        'a-2',
      ]);
    });

    it('lehnt ungültige Parameter ab', async () => {
      expect((await get('/api/leads?limit=1000')).status).toBe(400);
      expect((await get('/api/leads?status=kaputt')).status).toBe(400);
    });
  });

  describe('GET /api/leads/:id', () => {
    it('liefert einen Lead mit allen Formularfeldern', async () => {
      const id = app.leads.repository.findByLeadgenId('b-1')?.id;

      const { status, body } = await get(`/api/leads/${id}`);

      expect(status).toBe(200);
      expect(body).toMatchObject({
        leadgenId: 'b-1',
        campaignName: 'Kampagne B',
        formName: 'Formular B',
      });
      expect(body.fieldData).toHaveLength(4);
    });

    it('antwortet mit 404 für unbekannte IDs', async () => {
      expect((await get('/api/leads/999')).status).toBe(404);
      expect((await get('/api/leads/abc')).status).toBe(404);
    });
  });

  describe('GET /api/overview', () => {
    it('liefert Kennzahlen je Kampagne und für nicht zugeordnete Leads', async () => {
      const { body } = await get('/api/overview');

      expect(body.page).toMatchObject({ name: 'Testseite' });
      expect(body.campaigns).toEqual([
        expect.objectContaining({ key: 'kampagne-a', name: 'Kampagne A', count: 2 }),
        expect.objectContaining({ key: 'kampagne-b', name: 'Kampagne B', count: 1 }),
      ]);
      expect(body.totals).toEqual({ all: 5, last24h: 5, unassigned: 2, failed: 0, pending: 0 });
      expect(body.unassignedByReason).toEqual({
        foreign_page: 1,
        unknown_form: 1,
        not_configured: 0,
      });
    });
  });
});

describe('Tagesverlauf für das Diagramm', () => {
  const lead = (leadgenId: string, receivedAt: string, campaignKey: string | null) => ({
    leadgenId,
    pageId: PAGE_ID,
    formId: FORM_A,
    adId: null,
    adgroupId: null,
    campaignKey,
    campaignName: campaignKey,
    formName: null,
    unassignedReason: campaignKey ? null : ('unknown_form' as const),
    metaCreatedAt: null,
    receivedAt,
  });

  it('zählt Leads pro Tag in der Zeitzone des Betrachters', () => {
    const repository = new LeadRepository(openDatabase(':memory:'));
    repository.insertIfNew(lead('heute', '2026-12-09T10:00:00.000Z', 'kampagne-a'));
    // 23:30 UTC am 8.12. ist in Berlin (UTC+1) schon der 9.12.
    repository.insertIfNew(lead('spaet', '2026-12-08T23:30:00.000Z', null));
    repository.insertIfNew(lead('gestern', '2026-12-08T12:00:00.000Z', 'kampagne-b'));
    repository.insertIfNew(lead('vorher', '2026-12-01T12:00:00.000Z', 'kampagne-a'));

    const activity = repository.activity(new Date('2026-12-09T15:00:00.000Z'), 7, 60);

    expect(activity.days).toHaveLength(7);
    expect(activity.days.at(-1)).toEqual({
      date: '2026-12-09',
      counts: { 'kampagne-a': 1, unassigned: 1 },
      total: 2,
    });
    expect(activity.days.at(-2)).toMatchObject({ date: '2026-12-08', total: 1 });
    expect(activity.days[0]?.date).toBe('2026-12-03');
    expect(activity.current).toBe(3);
    expect(activity.previous).toBe(1);
  });

  it('liefert den Verlauf in /api/overview und prüft die Parameter', async () => {
    const app = await createTestApp();
    await postWebhook(app, leadgenPayload({ leadgenId: 'v-1', formId: FORM_A }));

    const ok = await app.inject({ method: 'GET', url: '/api/overview?days=7&tz=60' });
    const bad = await app.inject({ method: 'GET', url: '/api/overview?days=0' });

    expect(ok.json().activity.days).toHaveLength(7);
    expect(ok.json().activity.current).toBe(1);
    expect(bad.statusCode).toBe(400);
    await app.close();
  });
});

describe('GET /api/events – Live-Aktualisierung', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('meldet neue und aktualisierte Leads als Server-Sent Events', async () => {
    app = await createTestApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const controller = new AbortController();
    const response = await fetch(`http://127.0.0.1:${port}/api/events`, {
      signal: controller.signal,
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const received: string[] = [];
    const readUntil = async (predicate: (text: string) => boolean) => {
      while (!predicate(received.join(''))) {
        const { value, done } = await reader.read();
        if (done) break;
        received.push(value);
      }
      return received.join('');
    };

    await readUntil((text) => text.includes('retry:'));
    await postWebhook(app, leadgenPayload({ leadgenId: 'live-1', formId: FORM_B }));
    const text = await readUntil((all) => all.includes('"type":"updated"'));

    const events = text
      .split('\n\n')
      .filter((block) => block.startsWith('event: lead'))
      .map((block) => JSON.parse(block.split('data: ')[1]!));

    expect(events[0]).toMatchObject({
      type: 'created',
      lead: { campaignKey: 'kampagne-b', fetchStatus: 'pending' },
    });
    expect(events[1]).toMatchObject({
      type: 'updated',
      lead: { fullName: 'Erika Mustermann', fetchStatus: 'fetched' },
    });

    // Ein offenes Dashboard darf das Herunterfahren nicht blockieren.
    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(1_000);
    controller.abort();
  });
});
