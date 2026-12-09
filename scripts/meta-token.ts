/**
 * Erzeugt aus einem kurzlebigen Nutzer-Token (Graph API Explorer) einen dauerhaften
 * Seiten-Token – Schritt 7 der Meta-Einrichtung in einem Befehl.
 *
 *   npm run meta:token            Token abfragen, Ergebnis anzeigen
 *   npm run meta:token -- --write Ergebnis direkt als META_PAGE_ACCESS_TOKEN in .env schreiben
 *
 * Ablauf:
 *   1. Nutzer-Token (ca. 1–2 h gültig) → langlebiger Nutzer-Token (ca. 60 Tage)
 *      GET /oauth/access_token?grant_type=fb_exchange_token
 *   2. Langlebiger Nutzer-Token → Seiten-Token der verwalteten Seiten (ohne Ablaufdatum)
 *      GET /me/accounts
 *
 * Der Token wird nicht als Argument übergeben, sondern abgefragt – so landet er nicht in
 * der Shell-Historie.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import { loadCampaignConfig } from '../src/leads/campaign-config.js';
import { GraphClient } from '../src/meta/graph-client.js';
import { describeGraphError } from '../src/meta/graph-errors.js';
import { REQUIRED_PERMISSIONS } from '../src/meta/meta-status.js';
import { loadConfig } from '../src/server/config.js';

const { values } = parseArgs({ options: { write: { type: 'boolean', default: false } } });

const config = loadConfig();
const { appId, appSecret, graphApiVersion } = config.meta;

if (!appId || !appSecret) {
  fail(
    'META_APP_ID und META_APP_SECRET müssen in der .env stehen (App-Dashboard → Einstellungen → Allgemeines).',
  );
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log(`
Graph API Explorer öffnen: https://developers.facebook.com/tools/explorer
  1. Rechts deine App auswählen, „Nutzer-Token“
  2. Berechtigungen: ${REQUIRED_PERMISSIONS.join(', ')}
  3. „Generate Access Token“ → Testseite auswählen und bestätigen
`);
const shortLivedToken = (await rl.question('Nutzer-Token einfügen: ')).trim();
if (!shortLivedToken) fail('Kein Token eingegeben.');

const client = new GraphClient({ apiVersion: graphApiVersion, accessToken: null, appSecret });

try {
  // 1. Kurzlebigen gegen langlebigen Nutzer-Token tauschen
  const { access_token: longLivedUserToken } = await client.get<{ access_token: string }>(
    'oauth/access_token',
    {
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: shortLivedToken,
    },
  );
  console.log('✔ Langlebigen Nutzer-Token erhalten');

  // 2. Seiten-Tokens abrufen
  const { data: pages } = await client.get<{
    data: Array<{ id: string; name: string; access_token: string }>;
  }>('me/accounts', { fields: 'id,name,access_token' }, { accessToken: longLivedUserToken });

  if (pages.length === 0) {
    fail('Der Token hat Zugriff auf keine Seite. Im Explorer-Dialog die Testseite auswählen.');
  }

  const configuredPageId = loadCampaignConfig(config.campaignsConfigPath)?.pageId;
  let page = pages.find((candidate) => candidate.id === configuredPageId);

  if (!page && pages.length === 1) page = pages[0];
  if (!page) {
    console.log('\nVerfügbare Seiten:');
    pages.forEach((candidate, index) =>
      console.log(`  ${index + 1}) ${candidate.name} (${candidate.id})`),
    );
    const choice = Number(await rl.question('Nummer der Seite: '));
    page = pages[choice - 1];
    if (!page) fail('Ungültige Auswahl.');
  }

  // 3. Ergebnis prüfen
  const { data: debug } = await client.get<{ data: { expires_at?: number; type?: string } }>(
    'debug_token',
    { input_token: page.access_token },
    { accessToken: `${appId}|${appSecret}` },
  );
  const expiry = debug.expires_at
    ? `läuft ab am ${new Date(debug.expires_at * 1000).toLocaleString('de-DE')}`
    : 'läuft nicht ab';

  console.log(
    `✔ Seiten-Token für „${page.name}“ (${page.id}) – ${debug.type ?? 'PAGE'}, ${expiry}`,
  );

  if (values.write) {
    writeEnv('META_PAGE_ACCESS_TOKEN', page.access_token);
    console.log(
      '✔ META_PAGE_ACCESS_TOKEN in .env gespeichert. Dienst neu starten, dann: npm run meta:check',
    );
  } else {
    console.log(
      `\nIn die .env eintragen (oder erneut mit --write ausführen):\n\nMETA_PAGE_ACCESS_TOKEN=${page.access_token}\n`,
    );
  }
  if (configuredPageId && configuredPageId !== page.id) {
    console.log(`! Achtung: config/campaigns.json erwartet Seite ${configuredPageId}.`);
  }
} catch (error) {
  fail(describeGraphError(error).message);
} finally {
  rl.close();
}

function writeEnv(key: string, value: string): void {
  const path = '.env';
  const content = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  writeFileSync(
    path,
    pattern.test(content) ? content.replace(pattern, line) : `${content.trimEnd()}\n${line}\n`,
  );
}

function fail(message: string): never {
  console.error(`✖ ${message}`);
  process.exit(1);
}
