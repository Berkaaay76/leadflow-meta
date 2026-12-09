import type { CampaignConfig } from './campaign-config.js';

export type UnassignedReason = 'foreign_page' | 'unknown_form' | 'not_configured';

export type CampaignAssignment =
  | { status: 'assigned'; campaignKey: string; campaignName: string; formName: string }
  | { status: 'unassigned'; reason: UnassignedReason; formName: null };

/**
 * Ordnet einen Lead anhand von Seite und Formular einer Kampagne zu.
 *
 * Reihenfolge der Prüfung:
 *   1. Keine Konfiguration          → nicht zugeordnet (`not_configured`)
 *   2. Lead von einer fremden Seite → nicht zugeordnet (`foreign_page`), auch wenn die
 *      Formular-ID zufällig bekannt wäre – die Seite ist die Vertrauensgrenze
 *   3. Formular einer Kampagne      → zugeordnet
 *   4. Unbekanntes Formular         → nicht zugeordnet (`unknown_form`)
 *
 * Reine Funktion ohne Seiteneffekte, dadurch vollständig testbar.
 */
export function resolveCampaign(
  pageId: string,
  formId: string,
  config: CampaignConfig | null,
): CampaignAssignment {
  if (!config) {
    return { status: 'unassigned', reason: 'not_configured', formName: null };
  }

  if (pageId !== config.pageId) {
    return { status: 'unassigned', reason: 'foreign_page', formName: null };
  }

  for (const campaign of config.campaigns) {
    const form = campaign.forms.find((candidate) => candidate.id === formId);
    if (form) {
      return {
        status: 'assigned',
        campaignKey: campaign.key,
        campaignName: campaign.name,
        formName: form.name,
      };
    }
  }

  return { status: 'unassigned', reason: 'unknown_form', formName: null };
}
