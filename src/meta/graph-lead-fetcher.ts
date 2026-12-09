import type { GraphClient } from './graph-client.js';
import { toLeadFetchError } from './graph-errors.js';
import type { LeadFetcher, MetaLeadData, MetaLeadField } from './lead-fetcher.js';

/**
 * Bewusst nur Felder, die mit `leads_retrieval` lesbar sind. Werbefelder wie
 * `campaign_id` bräuchten zusätzlich `ads_management` und fehlen bei Test-Leads ohnehin.
 */
const LEAD_FIELDS = 'id,created_time,ad_id,form_id,field_data';

interface RawLead {
  id: string;
  created_time?: string;
  ad_id?: string;
  form_id?: string;
  field_data?: Array<{ name: string; values?: unknown[] }>;
}

/** Ruft einen vollständigen Lead über `GET /{leadgen_id}` ab. */
export class GraphLeadFetcher implements LeadFetcher {
  constructor(private readonly client: GraphClient) {}

  async fetchLead(leadgenId: string): Promise<MetaLeadData> {
    let raw: RawLead;
    try {
      raw = await this.client.get<RawLead>(encodeURIComponent(leadgenId), { fields: LEAD_FIELDS });
    } catch (error) {
      throw toLeadFetchError(error);
    }

    return {
      id: raw.id,
      createdTime: raw.created_time ? toIsoDate(raw.created_time) : null,
      adId: raw.ad_id ?? null,
      formId: raw.form_id ?? null,
      fieldData: (raw.field_data ?? []).map((field): MetaLeadField => ({
        name: field.name,
        values: (field.values ?? []).map(String),
      })),
    };
  }
}

/** Meta liefert `2026-12-09T10:00:00+0000`; daraus wird ein normales ISO-8601-Datum. */
export function toIsoDate(metaDate: string): string | null {
  const normalized = metaDate.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
