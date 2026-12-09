/**
 * Füllt die Datenbank mit erfundenen Demo-Leads – zum Entwickeln und Ausprobieren des
 * Dashboards ohne Meta-Konto. Alle Demo-Leads haben eine `leadgen_id` mit Präfix `demo-`.
 *
 *   npm run demo:seed            Demo-Leads anlegen (vorhandene bleiben unverändert)
 *   npm run demo:seed -- --reset Demo-Leads vorher löschen
 *   npm run demo:seed -- --clear Nur löschen
 *
 * Für Abgabe-Screenshots stattdessen echte Test-Leads aus dem Lead Ads Testing Tool verwenden.
 */
import { parseArgs } from 'node:util';

import { openDatabase } from '../src/db/database.js';
import { loadCampaignConfig } from '../src/leads/campaign-config.js';
import { resolveCampaign } from '../src/leads/campaign-resolver.js';
import { extractContact } from '../src/leads/lead-fields.js';
import { LeadRepository } from '../src/leads/lead.repository.js';
import type { MetaLeadField } from '../src/meta/lead-fetcher.js';
import { loadConfig } from '../src/server/config.js';

const { values } = parseArgs({
  options: {
    reset: { type: 'boolean', default: false },
    clear: { type: 'boolean', default: false },
  },
});

const config = loadConfig();
const campaigns = loadCampaignConfig(config.campaignsConfigPath);
const db = openDatabase(config.databasePath);
const repository = new LeadRepository(db);

if (values.reset || values.clear) {
  const { changes } = db.prepare("DELETE FROM leads WHERE leadgen_id LIKE 'demo-%'").run();
  db.prepare("DELETE FROM webhook_events WHERE leadgen_id LIKE 'demo-%'").run();
  console.log(`${changes} Demo-Leads gelöscht`);
  if (values.clear) process.exit(0);
}

const pageId = campaigns?.pageId ?? '100000000000001';
const formA = campaigns?.campaigns[0]?.forms[0]?.id ?? '200000000000001';
const formB = campaigns?.campaigns[1]?.forms[0]?.id ?? '200000000000002';

interface DemoLead {
  name: string;
  email: string;
  phone: string;
  formId: string;
  pageId?: string;
  minutesAgo: number;
  answers: Record<string, string>;
  failed?: boolean;
}

const demoLeads: DemoLead[] = [
  {
    name: 'Lena Hoffmann',
    email: 'lena.hoffmann@example.com',
    phone: '+49 151 23456789',
    formId: formA,
    minutesAgo: 4,
    answers: { 'wofür_interessierst_du_dich?': 'Neue Website' },
  },
  {
    name: 'Jonas Becker',
    email: 'jonas.becker@example.com',
    phone: '+49 160 98765432',
    formId: formB,
    minutesAgo: 38,
    answers: { 'wann_dürfen_wir_dich_anrufen?': 'Vormittags (9–12 Uhr)' },
  },
  {
    name: 'Sophie Wagner',
    email: 'sophie.wagner@example.com',
    phone: '+49 171 55501234',
    formId: formA,
    minutesAgo: 95,
    answers: { 'wofür_interessierst_du_dich?': 'Social-Media-Kampagne' },
  },
  {
    name: 'Can Yilmaz',
    email: 'can.yilmaz@example.com',
    phone: '+49 152 44403321',
    formId: formA,
    minutesAgo: 60 * 5,
    answers: { 'wofür_interessierst_du_dich?': 'SEO' },
    failed: true,
  },
  {
    name: 'Mia Schulz',
    email: 'mia.schulz@example.com',
    phone: '+49 176 33302211',
    formId: formB,
    minutesAgo: 60 * 26,
    answers: { 'wann_dürfen_wir_dich_anrufen?': 'Nachmittags (14–18 Uhr)' },
  },
  {
    name: 'Paul Neumann',
    email: 'paul.neumann@example.com',
    phone: '+49 157 11109876',
    formId: '209999999999999',
    minutesAgo: 60 * 30,
    answers: { budget: '5.000–10.000 €' },
  },
  {
    name: 'Emma Fischer',
    email: 'emma.fischer@example.com',
    phone: '+49 162 77708899',
    formId: formA,
    minutesAgo: 60 * 49,
    answers: { 'wofür_interessierst_du_dich?': 'Neue Website' },
  },
  {
    name: 'Noah Richter',
    email: 'noah.richter@example.com',
    phone: '+49 155 22233344',
    formId: formB,
    minutesAgo: 60 * 73,
    answers: { 'wann_dürfen_wir_dich_anrufen?': 'Abends (ab 18 Uhr)' },
  },
  {
    name: 'Hannah Klein',
    email: 'hannah.klein@example.com',
    phone: '+49 173 66655544',
    formId: formA,
    pageId: '999999999999999',
    minutesAgo: 60 * 98,
    answers: { 'wofür_interessierst_du_dich?': 'Branding' },
  },
];

const now = Date.now();
let created = 0;

for (const [index, demo] of demoLeads.entries()) {
  const leadPageId = demo.pageId ?? pageId;
  const assignment = resolveCampaign(leadPageId, demo.formId, campaigns);
  const receivedAt = new Date(now - demo.minutesAgo * 60_000).toISOString();

  const { created: isNew, lead } = repository.insertIfNew({
    leadgenId: `demo-${index + 1}`,
    pageId: leadPageId,
    formId: demo.formId,
    adId: null,
    adgroupId: null,
    campaignKey: assignment.status === 'assigned' ? assignment.campaignKey : null,
    campaignName: assignment.status === 'assigned' ? assignment.campaignName : null,
    formName: assignment.formName,
    unassignedReason: assignment.status === 'unassigned' ? assignment.reason : null,
    metaCreatedAt: receivedAt,
    receivedAt,
  });
  if (!isNew) continue;
  created++;

  if (demo.failed) {
    repository.markFetchFailed(
      lead.id,
      {
        code: 'token_invalid',
        message:
          'Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist abgelaufen. Erzeuge einen dauerhaften Seiten-Token (npm run meta:token) und starte den Dienst neu. (Meta: „Error validating access token: Session has expired“, Code 190/463)',
      },
      receivedAt,
    );
    continue;
  }

  const fieldData: MetaLeadField[] = [
    { name: 'full_name', values: [demo.name] },
    { name: 'email', values: [demo.email] },
    { name: 'phone_number', values: [demo.phone] },
    ...Object.entries(demo.answers).map(([name, value]) => ({ name, values: [value] })),
  ];
  repository.markFetched(
    lead.id,
    { ...extractContact(fieldData), fieldData, metaCreatedAt: receivedAt },
    receivedAt,
  );
}

console.log(`${created} Demo-Leads angelegt (${config.databasePath})`);
db.close();
