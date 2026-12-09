/**
 * Anforderung 5 – Richtig zuordnen:
 * Formular A → Kampagne A, Formular B → Kampagne B. Leads aus unbekannten Formularen
 * oder von fremden Seiten landen in keiner Kampagne und sind als „nicht zugeordnet“ markiert.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { ConfigError } from '../src/server/config.js';
import { parseCampaignConfig } from '../src/leads/campaign-config.js';
import { resolveCampaign } from '../src/leads/campaign-resolver.js';
import {
  createTestApp,
  FOREIGN_PAGE_ID,
  FORM_A,
  FORM_B,
  leadgenPayload,
  PAGE_ID,
  postWebhook,
  testCampaigns,
  UNKNOWN_FORM,
} from './helpers.js';

describe('resolveCampaign', () => {
  it('ordnet Formular A der Kampagne A zu', () => {
    expect(resolveCampaign(PAGE_ID, FORM_A, testCampaigns)).toEqual({
      status: 'assigned',
      campaignKey: 'kampagne-a',
      campaignName: 'Kampagne A',
      formName: 'Formular A',
    });
  });

  it('ordnet Formular B der Kampagne B zu', () => {
    expect(resolveCampaign(PAGE_ID, FORM_B, testCampaigns)).toMatchObject({
      status: 'assigned',
      campaignKey: 'kampagne-b',
    });
  });

  it('markiert ein unbekanntes Formular als nicht zugeordnet', () => {
    expect(resolveCampaign(PAGE_ID, UNKNOWN_FORM, testCampaigns)).toEqual({
      status: 'unassigned',
      reason: 'unknown_form',
      formName: null,
    });
  });

  it('markiert Leads einer fremden Seite als nicht zugeordnet', () => {
    expect(resolveCampaign(FOREIGN_PAGE_ID, UNKNOWN_FORM, testCampaigns)).toMatchObject({
      status: 'unassigned',
      reason: 'foreign_page',
    });
  });

  it('vertraut einer fremden Seite auch dann nicht, wenn die Formular-ID bekannt ist', () => {
    expect(resolveCampaign(FOREIGN_PAGE_ID, FORM_A, testCampaigns)).toMatchObject({
      status: 'unassigned',
      reason: 'foreign_page',
    });
  });

  it('markiert alle Leads als nicht zugeordnet, solange keine Konfiguration existiert', () => {
    expect(resolveCampaign(PAGE_ID, FORM_A, null)).toMatchObject({
      status: 'unassigned',
      reason: 'not_configured',
    });
  });
});

describe('Kampagnen-Konfiguration', () => {
  it('lehnt ein Formular ab, das mehreren Kampagnen zugeordnet ist', () => {
    const ambiguous = structuredClone(testCampaigns);
    ambiguous.campaigns[1]?.forms.push({ id: FORM_A, name: 'Kopie von Formular A' });

    expect(() => parseCampaignConfig(ambiguous)).toThrow(ConfigError);
    expect(() => parseCampaignConfig(ambiguous)).toThrow(/mehreren Kampagnen/);
  });

  it('lehnt nicht-numerische IDs ab', () => {
    expect(() => parseCampaignConfig({ ...testCampaigns, pageId: 'meine-seite' })).toThrow(
      ConfigError,
    );
  });
});

describe('Zuordnung beim Webhook-Eingang', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ['Formular A', { formId: FORM_A }, { campaignKey: 'kampagne-a', formName: 'Formular A' }],
    ['Formular B', { formId: FORM_B }, { campaignKey: 'kampagne-b', formName: 'Formular B' }],
    [
      'einem unbekannten Formular',
      { formId: UNKNOWN_FORM },
      { campaignKey: null, unassignedReason: 'unknown_form' },
    ],
    [
      'einer fremden Seite',
      { pageId: FOREIGN_PAGE_ID, formId: FORM_A },
      { campaignKey: null, unassignedReason: 'foreign_page' },
    ],
  ])(
    'speichert einen Lead aus %s mit der richtigen Zuordnung',
    async (_label, change, expected) => {
      app = await createTestApp();

      await postWebhook(app, leadgenPayload({ leadgenId: 'lead-1', ...change }));

      expect(app.leads.repository.findByLeadgenId('lead-1')).toMatchObject(expected);
    },
  );
});
