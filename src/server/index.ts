import { buildApp } from './app.js';
import { ConfigError, loadConfig, missingMetaSettings } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp(config);

  const missing = missingMetaSettings(config);
  if (missing.length > 0) {
    app.log.warn(
      { missing },
      'Meta ist noch nicht vollständig konfiguriert – Webhooks und Lead-Abruf sind eingeschränkt',
    );
  }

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
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error('Start fehlgeschlagen:', error);
  }
  process.exit(1);
});
