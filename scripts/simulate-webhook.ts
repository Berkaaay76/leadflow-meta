/**
 * Schickt eine korrekt signierte leadgen-Meldung an den lokalen Dienst – so, wie Meta es tut.
 * Praktisch, um Signaturprüfung, Duplikatschutz und Kampagnen-Zuordnung ohne Meta zu testen.
 *
 *   npm run webhook:simulate -- --form a               Lead aus Formular A
 *   npm run webhook:simulate -- --form b --twice       Formular B, Meldung doppelt (Duplikat)
 *   npm run webhook:simulate -- --form unknown         unbekanntes Formular
 *   npm run webhook:simulate -- --foreign-page         Lead von einer fremden Seite
 *   npm run webhook:simulate -- --bad-signature        gefälschte Signatur (wird abgelehnt)
 *
 * Hinweis: Die Lead-ID ist erfunden. Der anschließende Abruf bei Meta schlägt deshalb
 * erwartungsgemäß fehl – Zuordnung und Speicherung lassen sich trotzdem prüfen.
 */
import { parseArgs } from 'node:util';

import { loadCampaignConfig } from '../src/leads/campaign-config.js';
import { signPayload } from '../src/meta/signature.js';

const { values } = parseArgs({
  options: {
    form: { type: 'string', default: 'a' },
    'foreign-page': { type: 'boolean', default: false },
    'bad-signature': { type: 'boolean', default: false },
    twice: { type: 'boolean', default: false },
    lead: { type: 'string' },
    url: { type: 'string', default: `http://localhost:${process.env.PORT ?? 3000}/webhooks/meta` },
  },
});

const appSecret = process.env.META_APP_SECRET;
if (!appSecret) {
  console.error('META_APP_SECRET fehlt in .env – ohne Secret kann keine Signatur erzeugt werden.');
  process.exit(1);
}

const campaigns = loadCampaignConfig(
  process.env.CAMPAIGNS_CONFIG_PATH ?? './config/campaigns.json',
);
const pageId = values['foreign-page']
  ? '999999999999999'
  : (campaigns?.pageId ?? '100000000000001');

const formByOption: Record<string, string | undefined> = {
  a: campaigns?.campaigns[0]?.forms[0]?.id,
  b: campaigns?.campaigns[1]?.forms[0]?.id,
  unknown: '209999999999999',
};
const formId = formByOption[values.form.toLowerCase()] ?? values.form;

const leadgenId = values.lead ?? `sim-${Date.now()}`;
const now = Math.floor(Date.now() / 1000);
const body = JSON.stringify({
  object: 'page',
  entry: [
    {
      id: pageId,
      time: now,
      changes: [
        {
          field: 'leadgen',
          value: { leadgen_id: leadgenId, page_id: pageId, form_id: formId, created_time: now },
        },
      ],
    },
  ],
});

const signature = values['bad-signature']
  ? signPayload(body, 'falsches-secret')
  : signPayload(body, appSecret);

for (let attempt = 1; attempt <= (values.twice ? 2 : 1); attempt++) {
  const response = await fetch(values.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    body,
  });
  console.log(
    `#${attempt} leadgen_id=${leadgenId} page=${pageId} form=${formId} → ${response.status} ${await response.text()}`,
  );
}
