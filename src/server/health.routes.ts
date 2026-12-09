import type { FastifyPluginAsync } from 'fastify';

import type { CampaignConfig } from '../leads/campaign-config.js';
import { type AppConfig, missingMetaSettings } from './config.js';

interface HealthRoutesOptions {
  config: AppConfig;
  campaigns: CampaignConfig | null;
}

/**
 * `GET /api/health`: Liveness-Check für Docker und Load-Balancer.
 * Antwortet immer mit 200, solange der Prozess läuft. Eine fehlende Meta-Konfiguration
 * ist kein Grund, den Container neu zu starten, wird aber mitgeliefert.
 */
export const healthRoutes: FastifyPluginAsync<HealthRoutesOptions> = async (
  app,
  { config, campaigns },
) => {
  // logLevel 'warn': Der Docker-Healthcheck fragt regelmäßig ab und soll das Log nicht fluten.
  app.get('/health', { logLevel: 'warn' }, async () => {
    const missing = missingMetaSettings(config);

    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      meta: {
        configured: missing.length === 0,
        missing,
        graphApiVersion: config.meta.graphApiVersion,
      },
      campaigns: {
        configured: campaigns !== null,
        count: campaigns?.campaigns.length ?? 0,
      },
    };
  });
};
