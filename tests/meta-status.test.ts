/**
 * Anforderung 6 – Fehler sichtbar machen:
 * Abgelaufener Token, fehlende Rechte oder ein fehlendes Webhook-Abo werden verständlich gemeldet.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { REQUIRED_PERMISSIONS } from '../src/meta/meta-status.js';
import {
  APP_ID,
  createFakeGraph,
  createTestApp,
  FOREIGN_PAGE_ID,
  graphError,
  PAGE_ID,
} from './helpers.js';

const NOW_IN_SECONDS = Math.floor(Date.now() / 1000);

/** Antworten einer vollständig eingerichteten Meta-App. */
function healthyGraph() {
  return {
    'GET /me': { body: { id: PAGE_ID, name: 'Testseite' } },
    'GET /debug_token': {
      body: {
        data: {
          app_id: APP_ID,
          type: 'PAGE',
          is_valid: true,
          expires_at: 0,
          profile_id: PAGE_ID,
          scopes: [...REQUIRED_PERMISSIONS],
        },
      },
    },
    [`GET /${APP_ID}/subscriptions`]: {
      body: {
        data: [
          {
            object: 'page',
            callback_url: 'https://leadflow.ngrok-free.app/webhooks/meta',
            active: true,
            fields: [{ name: 'leadgen', version: 'v27.0' }],
          },
        ],
      },
    },
    [`GET /${PAGE_ID}/subscribed_apps`]: {
      body: { data: [{ id: APP_ID, name: 'Leadflow Dev', subscribed_fields: ['leadgen'] }] },
    },
  };
}

describe('GET /api/meta/status', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  async function status(overrides: Record<string, unknown> = {}) {
    const graph = createFakeGraph({ ...healthyGraph(), ...overrides } as never);
    app = await createTestApp({ graphFetch: graph.fetchImpl });
    const response = await app.inject({ method: 'GET', url: '/api/meta/status' });
    const body = response.json();
    const check = (id: string) => body.checks.find((c: { id: string }) => c.id === id);
    return { response, body, check, calls: graph.calls };
  }

  it('meldet „ok“, wenn alles eingerichtet ist', async () => {
    const { response, body, check } = await status();

    expect(response.statusCode).toBe(200);
    expect(body.state).toBe('ok');
    expect(body.page).toEqual({ id: PAGE_ID, name: 'Testseite' });
    expect(check('callback').message).toContain('https://leadflow.ngrok-free.app/webhooks/meta');
  });

  it('meldet einen abgelaufenen Token verständlich', async () => {
    const { body, check } = await status({
      'GET /me': graphError(190, 'Error validating access token: Session has expired', 463, 401),
    });

    expect(body.state).toBe('error');
    expect(check('token')).toMatchObject({ state: 'error' });
    expect(check('token').message).toContain('abgelaufen');
    expect(check('subscription').state).toBe('skipped');
  });

  it('listet fehlende Berechtigungen auf', async () => {
    const { check } = await status({
      'GET /debug_token': {
        body: {
          data: { app_id: APP_ID, type: 'PAGE', is_valid: true, scopes: ['pages_show_list'] },
        },
      },
    });

    expect(check('token').state).toBe('error');
    expect(check('token').message).toContain('leads_retrieval');
    expect(check('token').message).toContain('pages_manage_metadata');
  });

  it('erkennt einen Nutzer-Token statt eines Seiten-Tokens', async () => {
    const { check } = await status({
      'GET /debug_token': {
        body: {
          data: { app_id: APP_ID, type: 'USER', is_valid: true, scopes: [...REQUIRED_PERMISSIONS] },
        },
      },
    });

    expect(check('token')).toMatchObject({ state: 'error' });
    expect(check('token').message).toContain('Seiten-Token');
  });

  it('warnt, wenn der Token bald abläuft', async () => {
    const { check } = await status({
      'GET /debug_token': {
        body: {
          data: {
            app_id: APP_ID,
            type: 'PAGE',
            is_valid: true,
            expires_at: NOW_IN_SECONDS + 2 * 86_400,
            scopes: [...REQUIRED_PERMISSIONS],
          },
        },
      },
    });

    expect(check('token').state).toBe('warning');
    expect(check('token').message).toContain('Läuft ab am');
  });

  it('erkennt einen Token für eine andere Seite als konfiguriert', async () => {
    const { check } = await status({
      'GET /me': { body: { id: FOREIGN_PAGE_ID, name: 'Andere Seite' } },
      [`GET /${FOREIGN_PAGE_ID}/subscribed_apps`]: { body: { data: [] } },
    });

    expect(check('page').state).toBe('error');
    expect(check('page').message).toContain(PAGE_ID);
  });

  it('meldet, wenn im Webhooks-Produkt kein leadgen-Abo eingerichtet ist', async () => {
    const { check } = await status({ [`GET /${APP_ID}/subscriptions`]: { body: { data: [] } } });

    expect(check('callback').state).toBe('error');
    expect(check('callback').hint).toContain('webhooks/meta');
  });

  it('meldet, wenn die App nicht für die Seite abonniert ist', async () => {
    const { check } = await status({
      [`GET /${PAGE_ID}/subscribed_apps`]: { body: { data: [] } },
    });

    expect(check('subscription').state).toBe('error');
    expect(check('subscription').message).toContain('keine Lead-Webhooks');
  });

  it('meldet fehlende Konfiguration, ohne Meta aufzurufen', async () => {
    const graph = createFakeGraph({});
    app = await createTestApp({ graphFetch: graph.fetchImpl, env: { META_PAGE_ACCESS_TOKEN: '' } });

    const body = (await app.inject({ method: 'GET', url: '/api/meta/status' })).json();

    expect(body.state).toBe('error');
    expect(body.checks[0].message).toContain('META_PAGE_ACCESS_TOKEN');
    expect(graph.calls).toHaveLength(0);
  });

  it('speichert das Ergebnis zwischen und fragt mit refresh=true neu ab', async () => {
    const graph = createFakeGraph(healthyGraph() as never);
    app = await createTestApp({ graphFetch: graph.fetchImpl });

    await app.inject({ method: 'GET', url: '/api/meta/status' });
    const afterFirst = graph.calls.length;
    await app.inject({ method: 'GET', url: '/api/meta/status' });
    expect(graph.calls).toHaveLength(afterFirst);

    await app.inject({ method: 'GET', url: '/api/meta/status?refresh=true' });
    expect(graph.calls.length).toBeGreaterThan(afterFirst);
  });
});

describe('POST /api/meta/subscribe', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('abonniert die App für leadgen-Webhooks der Seite', async () => {
    const graph = createFakeGraph({
      ...healthyGraph(),
      [`POST /${PAGE_ID}/subscribed_apps`]: { body: { success: true } },
    } as never);
    app = await createTestApp({ graphFetch: graph.fetchImpl });

    const response = await app.inject({ method: 'POST', url: '/api/meta/subscribe' });

    expect(response.statusCode).toBe(200);
    const post = graph.calls.find((call) => call.method === 'POST');
    expect(post?.path).toBe(`/${PAGE_ID}/subscribed_apps`);
    expect(post?.url.searchParams.get('subscribed_fields')).toBe('leadgen');
  });

  it('meldet einen Fehler beim Abonnieren verständlich', async () => {
    const graph = createFakeGraph({
      ...healthyGraph(),
      [`POST /${PAGE_ID}/subscribed_apps`]: graphError(200, 'Requires pages_manage_metadata'),
    } as never);
    app = await createTestApp({ graphFetch: graph.fetchImpl });

    const response = await app.inject({ method: 'POST', url: '/api/meta/subscribe' });

    expect(response.statusCode).toBe(502);
    expect(response.json().message).toContain('Berechtigung');
  });
});
