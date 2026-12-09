/**
 * Anforderung 3 und 6 – Lead bei Meta abrufen und Fehler verständlich melden.
 */
import { describe, expect, it } from 'vitest';

import { appSecretProof, GraphClient } from '../src/meta/graph-client.js';
import { GraphLeadFetcher, toIsoDate } from '../src/meta/graph-lead-fetcher.js';
import { LeadFetchError } from '../src/meta/lead-fetcher.js';
import { APP_SECRET, createFakeGraph, graphError } from './helpers.js';

const TOKEN = 'page-token-123';

function fetcherFor(routes: Parameters<typeof createFakeGraph>[0]) {
  const graph = createFakeGraph(routes);
  const client = new GraphClient({
    apiVersion: 'v27.0',
    accessToken: TOKEN,
    appSecret: APP_SECRET,
    fetchImpl: graph.fetchImpl,
    retryDelaysMs: [0, 0],
  });
  return { fetcher: new GraphLeadFetcher(client), calls: graph.calls };
}

const LEAD = {
  id: 'lead-1',
  created_time: '2026-12-09T10:15:30+0000',
  form_id: '201',
  field_data: [
    { name: 'full_name', values: ['Erika Mustermann'] },
    { name: 'email', values: ['erika@example.com'] },
  ],
};

describe('GraphLeadFetcher', () => {
  it('ruft den Lead mit Token im Header und appsecret_proof ab', async () => {
    const { fetcher, calls } = fetcherFor({ 'GET /lead-1': { body: LEAD } });

    const lead = await fetcher.fetchLead('lead-1');

    expect(lead).toEqual({
      id: 'lead-1',
      createdTime: '2026-12-09T10:15:30.000Z',
      adId: null,
      formId: '201',
      fieldData: LEAD.field_data,
    });

    const [call] = calls;
    expect(call?.url.pathname).toBe('/v27.0/lead-1');
    expect(call?.url.searchParams.get('fields')).toContain('field_data');
    expect(call?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    // Der Token steht nie in der URL (Logs, Proxies) …
    expect(call?.url.toString()).not.toContain(TOKEN);
    // … der Aufruf ist aber mit dem App Secret signiert.
    expect(call?.url.searchParams.get('appsecret_proof')).toBe(appSecretProof(TOKEN, APP_SECRET));
  });

  it.each([
    [
      'abgelaufenem Token',
      graphError(190, 'Error validating access token: Session has expired', 463, 401),
      'token_invalid',
      /abgelaufen.*npm run meta:token/,
    ],
    [
      'widerrufenem Token',
      graphError(190, 'The user has not authorized application', 458, 401),
      'token_invalid',
      /ungültig oder wurde widerrufen/,
    ],
    [
      'fehlender Berechtigung',
      graphError(200, 'Requires leads_retrieval permission', undefined, 403),
      'permission_missing',
      /leads_retrieval/,
    ],
    [
      'unbekanntem Lead',
      graphError(100, 'Unsupported get request. Object does not exist', 33),
      'lead_not_found',
      /existiert nicht/,
    ],
    [
      'Rate Limit',
      graphError(4, 'Application request limit reached'),
      'rate_limited',
      /Rate Limit/,
    ],
  ])('meldet bei %s einen verständlichen Fehler', async (_label, response, code, message) => {
    const { fetcher } = fetcherFor({ 'GET /lead-1': response });

    const error = await fetcher.fetchLead('lead-1').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LeadFetchError);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).toMatch(message);
    // Die Originalmeldung von Meta wird zur Fehlersuche angehängt.
    expect((error as Error).message).toContain('Meta: „');
  });

  it('wiederholt vorübergehende Fehler und hat dann Erfolg', async () => {
    const { fetcher, calls } = fetcherFor({
      'GET /lead-1': [
        graphError(2, 'Service temporarily unavailable', undefined, 503),
        { body: LEAD },
      ],
    });

    await expect(fetcher.fetchLead('lead-1')).resolves.toMatchObject({ id: 'lead-1' });
    expect(calls).toHaveLength(2);
  });

  it('wiederholt keine dauerhaften Fehler wie einen abgelaufenen Token', async () => {
    const { fetcher, calls } = fetcherFor({
      'GET /lead-1': [graphError(190, 'expired', 463, 401), { body: LEAD }],
    });

    await expect(fetcher.fetchLead('lead-1')).rejects.toMatchObject({ code: 'token_invalid' });
    expect(calls).toHaveLength(1);
  });

  it('meldet, wenn Meta nicht erreichbar ist', async () => {
    const offline = new TypeError('fetch failed');
    const { fetcher, calls } = fetcherFor({ 'GET /lead-1': [offline, offline, offline] });

    await expect(fetcher.fetchLead('lead-1')).rejects.toMatchObject({
      code: 'meta_unavailable',
      message: expect.stringContaining('nicht erreichbar'),
    });
    expect(calls).toHaveLength(3); // erster Versuch + 2 Wiederholungen
  });
});

describe('toIsoDate', () => {
  it('wandelt das Meta-Datumsformat in ISO 8601 um', () => {
    expect(toIsoDate('2026-12-09T10:15:30+0000')).toBe('2026-12-09T10:15:30.000Z');
    expect(toIsoDate('2026-12-09T12:15:30+0200')).toBe('2026-12-09T10:15:30.000Z');
    expect(toIsoDate('kein Datum')).toBeNull();
  });
});
