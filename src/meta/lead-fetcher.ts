/**
 * Schnittstelle zum Abruf eines vollständigen Leads bei Meta.
 *
 * Der Lead-Service kennt nur diese Schnittstelle. Die echte Implementierung spricht die
 * Graph API an; in Tests wird ein Fake verwendet. So lässt sich die gesamte Verarbeitung
 * ohne Meta-Konto und ohne Netzwerk testen.
 */
export interface LeadFetcher {
  fetchLead(leadgenId: string): Promise<MetaLeadData>;
}

export interface MetaLeadField {
  name: string;
  values: string[];
}

export interface MetaLeadData {
  id: string;
  /** ISO-8601-Zeitpunkt laut Meta */
  createdTime: string | null;
  adId: string | null;
  campaignId: string | null;
  formId: string | null;
  fieldData: MetaLeadField[];
}

export type LeadFetchErrorCode =
  | 'not_configured'
  | 'token_invalid'
  | 'permission_missing'
  | 'lead_not_found'
  | 'rate_limited'
  | 'meta_unavailable'
  | 'unknown';

/**
 * Fehler beim Lead-Abruf mit einem stabilen Code (für Logik und Anzeige) und einer
 * verständlichen deutschen Meldung, die sagt, was fehlt und was zu tun ist.
 */
export class LeadFetchError extends Error {
  constructor(
    public readonly code: LeadFetchErrorCode,
    message: string,
    public readonly metaErrorCode?: number,
  ) {
    super(message);
    this.name = 'LeadFetchError';
  }
}
