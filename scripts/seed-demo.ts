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

/**
 * Zusätzlicher Verlauf über vier Wochen, damit Tagesdiagramm und Vergleich mit dem
 * Vorzeitraum etwas zeigen. Deterministisch (fester Startwert), damit Screenshots
 * reproduzierbar bleiben; Namen und Adressen sind erfunden (example.com).
 */
const FIRST_NAMES = [
  'Anna',
  'Ben',
  'Clara',
  'David',
  'Eva',
  'Felix',
  'Greta',
  'Hannes',
  'Ida',
  'Jonas',
  'Kira',
  'Leon',
  'Mia',
  'Noah',
  'Paula',
  'Rafael',
];
const LAST_NAMES = [
  'Becker',
  'Schulz',
  'Wagner',
  'Klein',
  'Wolf',
  'Neumann',
  'Schwarz',
  'Braun',
  'Krüger',
  'Hartmann',
  'Lange',
  'Werner',
];
const INTERESTS = ['Website', 'Branding', 'Social Media', 'Beratung'];

function* random(seed: number) {
  for (;;) {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    yield seed / 2_147_483_648;
  }
}
const rand = random(42);
const next = () => rand.next().value as number;

for (let day = 1; day < 28; day++) {
  // Mehr Anfragen unter der Woche und ein leichter Aufwärtstrend zum heutigen Tag hin
  const weekday = new Date(Date.now() - day * 86_400_000).getDay();
  const base = weekday === 0 || weekday === 6 ? 1 : 3;
  const count = Math.max(0, Math.round(base + (28 - day) / 9 + (next() - 0.5) * 3));
  for (let i = 0; i < count; i++) {
    const first = FIRST_NAMES[Math.floor(next() * FIRST_NAMES.length)]!;
    const last = LAST_NAMES[Math.floor(next() * LAST_NAMES.length)]!;
    const roll = next();
    demoLeads.push({
      name: `${first} ${last}`,
      email: `${first}.${last}`.toLowerCase().replace('ü', 'ue') + '@example.com',
      phone: `+49 30 5550 ${String(1000 + Math.floor(next() * 9000))}`,
      formId: roll < 0.55 ? formA : roll < 0.93 ? formB : '200000000000099',
      minutesAgo: day * 24 * 60 + Math.floor(next() * 10 * 60) + 7 * 60,
      answers: {
        'wofür_interessierst_du_dich?': INTERESTS[Math.floor(next() * INTERESTS.length)]!,
      },
      failed: next() < 0.03,
    });
  }
}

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
