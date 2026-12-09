import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { ConfigError } from '../server/config.js';

/**
 * Zuordnung Formular → Kampagne (`config/campaigns.json`).
 *
 * Test-Leads aus dem Lead Ads Testing Tool sind keiner Meta-Werbekampagne zugeordnet
 * (kein `ad_id`). Die Kampagne ergibt sich deshalb fachlich aus dem Formular:
 * Formular A → Kampagne A, Formular B → Kampagne B.
 */
const metaId = z.string().regex(/^\d+$/, 'muss eine numerische Meta-ID sein');

const campaignConfigSchema = z
  .object({
    pageId: metaId,
    pageName: z.string().min(1).optional(),
    campaigns: z
      .array(
        z.object({
          key: z.string().regex(/^[a-z0-9-]+$/, 'nur Kleinbuchstaben, Ziffern und Bindestriche'),
          name: z.string().min(1),
          forms: z.array(z.object({ id: metaId, name: z.string().min(1) })).min(1),
        }),
      )
      .min(1),
  })
  .superRefine((config, ctx) => {
    const keys = new Set<string>();
    const formIds = new Set<string>();

    for (const campaign of config.campaigns) {
      if (keys.has(campaign.key)) {
        ctx.addIssue({ code: 'custom', message: `Kampagnen-Key "${campaign.key}" ist doppelt` });
      }
      keys.add(campaign.key);

      for (const form of campaign.forms) {
        if (formIds.has(form.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Formular ${form.id} ist mehreren Kampagnen zugeordnet – Zuordnung wäre nicht eindeutig`,
          });
        }
        formIds.add(form.id);
      }
    }
  });

export type CampaignConfig = z.infer<typeof campaignConfigSchema>;

export function parseCampaignConfig(input: unknown): CampaignConfig {
  const result = campaignConfigSchema.safeParse(input);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map(
        (issue) =>
          `campaigns.json${issue.path.length ? `.${issue.path.join('.')}` : ''}: ${issue.message}`,
      ),
    );
  }
  return result.data;
}

/**
 * Lädt die Kampagnen-Konfiguration. Fehlt die Datei, läuft der Dienst trotzdem –
 * alle Leads werden dann sichtbar als „nicht zugeordnet“ markiert. Eine vorhandene,
 * aber fehlerhafte Datei bricht den Start dagegen ab: Falsche Zuordnungen wären schlimmer.
 */
export function loadCampaignConfig(path: string): CampaignConfig | null {
  if (!existsSync(path)) return null;

  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new ConfigError([`${path}: kein gültiges JSON (${(error as Error).message})`]);
  }

  return parseCampaignConfig(json);
}
