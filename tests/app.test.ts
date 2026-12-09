import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';

describe('HTTP-Server', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/health meldet Status und fehlende Meta-Konfiguration', async () => {
    app = await buildApp(loadConfig({ NODE_ENV: 'test' }), { logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      meta: { configured: false, missing: expect.arrayContaining(['META_APP_SECRET']) },
    });
  });

  it('antwortet auf unbekannte API-Routen mit 404 als JSON', async () => {
    app = await buildApp(loadConfig({ NODE_ENV: 'test' }), { logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/gibt-es-nicht' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: 'not_found' });
  });

  describe('Dashboard-Login', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DASHBOARD_USER: 'admin',
      DASHBOARD_PASSWORD: 'geheim',
    });
    const basic = (credentials: string) => `Basic ${Buffer.from(credentials).toString('base64')}`;

    it('verlangt Anmeldung für geschützte Routen', async () => {
      app = await buildApp(config, { logger: false });

      const response = await app.inject({ method: 'GET', url: '/api/leads' });

      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toContain('Basic');
    });

    it('lehnt falsche Zugangsdaten ab und akzeptiert richtige', async () => {
      app = await buildApp(config, { logger: false });

      const wrong = await app.inject({
        method: 'GET',
        url: '/api/leads',
        headers: { authorization: basic('admin:falsch') },
      });
      const right = await app.inject({
        method: 'GET',
        url: '/api/leads',
        headers: { authorization: basic('admin:geheim') },
      });

      expect(wrong.statusCode).toBe(401);
      expect(right.statusCode).toBe(404); // angemeldet, Route existiert nur noch nicht
    });

    it('lässt Health-Check und Webhook ohne Anmeldung durch', async () => {
      app = await buildApp(config, { logger: false });

      const health = await app.inject({ method: 'GET', url: '/api/health' });
      const webhook = await app.inject({ method: 'GET', url: '/webhooks/meta' });

      expect(health.statusCode).toBe(200);
      expect(webhook.statusCode).not.toBe(401);
    });
  });
});
