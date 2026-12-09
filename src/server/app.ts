import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

import { type Db, openDatabase } from '../db/database.js';
import { type CampaignConfig, loadCampaignConfig } from '../leads/campaign-config.js';
import { dashboardRoutes } from '../leads/dashboard.routes.js';
import { LeadRepository } from '../leads/lead.repository.js';
import { leadRoutes } from '../leads/lead.routes.js';
import { LeadService } from '../leads/lead.service.js';
import { GraphClient } from '../meta/graph-client.js';
import { GraphLeadFetcher } from '../meta/graph-lead-fetcher.js';
import type { LeadFetcher } from '../meta/lead-fetcher.js';
import { MetaStatusService } from '../meta/meta-status.js';
import { metaRoutes } from '../meta/meta.routes.js';
import { webhookRoutes } from '../meta/webhook.routes.js';
import { registerBasicAuth } from './basic-auth.js';
import type { AppConfig } from './config.js';
import { healthRoutes } from './health.routes.js';
import { serializeRequest } from './log-redaction.js';

declare module 'fastify' {
  interface FastifyInstance {
    leads: { repository: LeadRepository; service: LeadService };
    metaStatus: MetaStatusService;
  }
}

export interface BuildAppOptions {
  /** Überschreibt das Logging, z. B. `false` in Tests. */
  logger?: FastifyServerOptions['logger'];
  /** Verzeichnis mit dem gebauten Frontend. Standard: `dist/web` neben dem Server-Build. */
  webRoot?: string;
  /** Bestehende Datenbank verwenden (Tests: `openDatabase(':memory:')`). */
  db?: Db;
  /** Kampagnen-Konfiguration direkt übergeben statt aus `campaigns.json` zu laden. */
  campaigns?: CampaignConfig | null;
  /** Lead-Abruf bei Meta; `null` = nicht konfiguriert. Standard: Graph API, falls Token gesetzt. */
  leadFetcher?: LeadFetcher | null;
  /** `fetch`-Ersatz für alle Graph-API-Aufrufe (Tests). */
  graphFetch?: typeof fetch;
  /** Wartezeiten für Wiederholungen bei Graph-Fehlern (Tests: `[]`). */
  graphRetryDelaysMs?: number[];
}

const DEFAULT_WEB_ROOT = fileURLToPath(new URL('../web/', import.meta.url));

/** Pfade, die nie hinter dem Dashboard-Login liegen dürfen (Meta muss sie erreichen). */
const PUBLIC_PATH_PREFIXES = ['/webhooks/', '/api/health', '/datenschutz'];

export async function buildApp(
  config: AppConfig,
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? createLoggerOptions(config),
    // Hinter Caddy/ngrok kommt die echte Client-IP über X-Forwarded-For.
    trustProxy: true,
  });

  if (config.dashboardAuth) {
    registerBasicAuth(app, config.dashboardAuth, PUBLIC_PATH_PREFIXES);
  }

  const db = options.db ?? openDatabase(config.databasePath);
  const campaigns =
    options.campaigns !== undefined
      ? options.campaigns
      : loadCampaignConfig(config.campaignsConfigPath);

  if (!campaigns) {
    app.log.warn(
      { path: config.campaignsConfigPath },
      'Keine Kampagnen-Konfiguration gefunden – alle Leads werden als „nicht zugeordnet“ markiert',
    );
  }

  const graphClient = config.meta.pageAccessToken
    ? new GraphClient({
        apiVersion: config.meta.graphApiVersion,
        accessToken: config.meta.pageAccessToken,
        appSecret: config.meta.appSecret,
        fetchImpl: options.graphFetch,
        retryDelaysMs: options.graphRetryDelaysMs,
      })
    : null;

  const repository = new LeadRepository(db);
  const service = new LeadService({
    repository,
    campaigns,
    fetcher:
      options.leadFetcher !== undefined
        ? options.leadFetcher
        : graphClient && new GraphLeadFetcher(graphClient),
    logger: app.log,
  });
  const metaStatus = new MetaStatusService({ config, campaigns, client: graphClient });

  app.decorate('leads', { repository, service });
  app.decorate('metaStatus', metaStatus);

  app.addHook('onClose', async () => {
    // Laufende Lead-Abrufe noch abschließen, bevor die Datenbank geschlossen wird.
    await service.whenIdle();
    if (!options.db) db.close();
  });

  await app.register(healthRoutes, { prefix: '/api', config, campaigns });
  await app.register(metaRoutes, { prefix: '/api/meta', status: metaStatus });
  await app.register(leadRoutes, { prefix: '/api/leads', repository, service });
  await app.register(dashboardRoutes, {
    prefix: '/api',
    repository,
    service,
    campaigns,
    graphApiVersion: config.meta.graphApiVersion,
  });
  await app.register(webhookRoutes, {
    prefix: '/webhooks',
    appSecret: config.meta.appSecret,
    verifyToken: config.meta.verifyToken,
    leadService: service,
  });

  await registerFrontend(app, options.webRoot ?? DEFAULT_WEB_ROOT);

  return app;
}

function createLoggerOptions(config: AppConfig): FastifyServerOptions['logger'] {
  return {
    level: config.logLevel,
    // Zugangsdaten und Signaturen landen nie im Log.
    redact: ['req.headers.authorization', 'req.headers["x-hub-signature-256"]'],
    // Das Verify Token steht in der URL der Webhook-Prüfung – auch das wird geschwärzt.
    serializers: { req: serializeRequest },
    ...(config.env === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } } }
      : {}),
  };
}

/**
 * Liefert das gebaute React-Frontend aus (nur im Produktions-Build vorhanden).
 * In der Entwicklung übernimmt das der Vite-Dev-Server mit Proxy auf diese API.
 */
async function registerFrontend(app: FastifyInstance, webRoot: string): Promise<void> {
  const hasFrontend = existsSync(webRoot);

  if (hasFrontend) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    const isApiCall = path.startsWith('/api/') || path.startsWith('/webhooks/');
    // Fehlende Dateien (z. B. veraltete /assets/*.js) bekommen ein echtes 404 statt der HTML-Seite.
    const isFile = /\.[a-z0-9]+$/i.test(path);

    if (hasFrontend && request.method === 'GET' && !isApiCall && !isFile) {
      // Single-Page-App: unbekannte Pfade rendert das Frontend selbst.
      return reply.sendFile('index.html');
    }

    return reply.code(404).send({ error: 'not_found', message: 'Route nicht gefunden' });
  });
}
