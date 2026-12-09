/**
 * Prüft die Meta-Anbindung von der Kommandozeile – die erste Anlaufstelle,
 * wenn „keine Leads ankommen“.
 *
 *   npm run meta:check
 *
 * Exit-Code 1, wenn mindestens eine Prüfung fehlschlägt (nutzbar in Skripten/CI).
 */
import { loadCampaignConfig } from '../src/leads/campaign-config.js';
import { GraphClient } from '../src/meta/graph-client.js';
import { type CheckState, MetaStatusService } from '../src/meta/meta-status.js';
import { loadConfig } from '../src/server/config.js';

const SYMBOLS: Record<CheckState, string> = {
  ok: '\x1b[32m✔\x1b[0m',
  warning: '\x1b[33m!\x1b[0m',
  error: '\x1b[31m✖\x1b[0m',
  skipped: '\x1b[90m–\x1b[0m',
};

const config = loadConfig();
const campaigns = loadCampaignConfig(config.campaignsConfigPath);
const client = config.meta.pageAccessToken
  ? new GraphClient({
      apiVersion: config.meta.graphApiVersion,
      accessToken: config.meta.pageAccessToken,
      appSecret: config.meta.appSecret,
    })
  : null;

const status = await new MetaStatusService({ config, campaigns, client }).getStatus();

console.log(`\nMeta-Anbindung (Graph API ${config.meta.graphApiVersion})\n`);
for (const check of status.checks) {
  console.log(`  ${SYMBOLS[check.state]} ${check.title.padEnd(18)} ${check.message}`);
  if (check.hint && (check.state === 'error' || check.state === 'warning')) {
    console.log(`  ${' '.repeat(21)}\x1b[90m→ ${check.hint}\x1b[0m`);
  }
}
console.log(
  `\n  Gesamt: ${status.state === 'ok' ? 'alles bereit' : status.state === 'warning' ? 'mit Warnungen' : 'Fehler gefunden'}\n`,
);

process.exit(status.state === 'error' ? 1 : 0);
