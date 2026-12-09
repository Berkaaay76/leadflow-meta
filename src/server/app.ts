import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

import { registerBasicAuth } from './basic-auth.js';
import type { AppConfig } from './config.js';
import { healthRoutes } from './health.routes.js';

export interface BuildAppOptions {
  /** Überschreibt das Logging, z. B. `false` in Tests. */
  logger?: FastifyServerOptions['logger'];
  /** Verzeichnis mit dem gebauten Frontend. Standard: `dist/web` neben dem Server-Build. */
  webRoot?: string;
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

  await app.register(healthRoutes, { prefix: '/api', config });

  await registerFrontend(app, options.webRoot ?? DEFAULT_WEB_ROOT);

  return app;
}

function createLoggerOptions(config: AppConfig): FastifyServerOptions['logger'] {
  return {
    level: config.logLevel,
    // Zugangsdaten und Signaturen landen nie im Log.
    redact: ['req.headers.authorization', 'req.headers["x-hub-signature-256"]'],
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
    const isApiCall = request.url.startsWith('/api/') || request.url.startsWith('/webhooks/');

    if (hasFrontend && request.method === 'GET' && !isApiCall) {
      // Single-Page-App: unbekannte Pfade rendert das Frontend selbst.
      return reply.sendFile('index.html');
    }

    return reply.code(404).send({ error: 'not_found', message: 'Route nicht gefunden' });
  });
}
