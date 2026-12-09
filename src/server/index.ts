import type { FastifyInstance } from 'fastify';

import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp(config);

  // Sauber herunterfahren, wenn Docker den Container stoppt (SIGTERM) oder Strg+C (SIGINT).
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      app.log.info({ signal }, 'Fahre herunter …');
      app
        .close()
        .then(() => process.exit(0))
        .catch((error: unknown) => {
          app.log.error(error, 'Fehler beim Herunterfahren');
          process.exit(1);
        });
    });
  }

  await app.listen({ host: config.host, port: config.port });

  // Im Hintergrund: Eine nicht erreichbare Graph API darf den Start nicht verzögern.
  void logMetaStatus(app);
}

/** Prüft die Meta-Anbindung einmal beim Start und meldet Probleme deutlich im Log. */
async function logMetaStatus(app: FastifyInstance): Promise<void> {
  try {
    const status = await app.metaStatus.getStatus();
    for (const check of status.checks) {
      const message = `Meta ${check.title}: ${check.message}`;
      const context = { check: check.id, hint: check.hint };
      if (check.state === 'error') app.log.error(context, message);
      else if (check.state === 'warning') app.log.warn(context, message);
      else app.log.info(message);
    }
  } catch (error) {
    app.log.warn({ err: error }, 'Meta-Status konnte beim Start nicht geprüft werden');
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error('Start fehlgeschlagen:', error);
  }
  process.exit(1);
});
