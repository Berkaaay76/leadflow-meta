import { GraphApiError } from './graph-client.js';
import { LeadFetchError, type LeadFetchErrorCode } from './lead-fetcher.js';

/**
 * Übersetzt Fehler der Graph API in verständliche Meldungen: Was ist passiert, was fehlt,
 * was ist zu tun? Die Originalmeldung von Meta wird zur Fehlersuche angehängt.
 *
 * Fehlercodes: https://developers.facebook.com/docs/graph-api/guides/error-handling
 */
export function describeGraphError(error: unknown): { code: LeadFetchErrorCode; message: string } {
  if (!(error instanceof GraphApiError)) {
    return {
      code: 'unknown',
      message: `Unerwarteter Fehler beim Aufruf der Graph API: ${String(error)}`,
    };
  }

  const detail = error.isNetworkError
    ? ''
    : ` (Meta: „${error.message}“${error.code !== undefined ? `, Code ${error.code}` : ''}${
        error.subcode !== undefined ? `/${error.subcode}` : ''
      })`;

  const code = classify(error);
  return { code, message: `${MESSAGES[code](error)}${detail}` };
}

export function toLeadFetchError(error: unknown): LeadFetchError {
  const { code, message } = describeGraphError(error);
  return new LeadFetchError(code, message, error instanceof GraphApiError ? error.code : undefined);
}

function classify(error: GraphApiError): LeadFetchErrorCode {
  const { code, subcode, status } = error;

  if (error.isNetworkError) return 'meta_unavailable';
  // 190 = Token ungültig/abgelaufen, 102 = Sitzung ungültig
  if (code === 190 || code === 102) return 'token_invalid';
  // 10 und 200–299 = fehlende Berechtigung
  if (code === 10 || (code !== undefined && code >= 200 && code <= 299)) {
    return 'permission_missing';
  }
  // 100/33 = Objekt existiert nicht oder ist mit diesem Token nicht sichtbar
  if (code === 100 && subcode === 33) return 'lead_not_found';
  // 4, 17, 32, 613 = Rate Limits
  if (code !== undefined && [4, 17, 32, 613].includes(code)) return 'rate_limited';
  if (code === 1 || code === 2 || status >= 500 || error.isTransient) return 'meta_unavailable';

  return 'unknown';
}

const MESSAGES: Record<LeadFetchErrorCode, (error: GraphApiError) => string> = {
  token_invalid: (error) =>
    error.subcode === 463
      ? 'Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist abgelaufen. Erzeuge einen dauerhaften Seiten-Token (npm run meta:token) und starte den Dienst neu.'
      : 'Der Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist ungültig oder wurde widerrufen, z. B. durch eine Passwortänderung oder entfernte App-Rechte. Erzeuge einen neuen Seiten-Token (npm run meta:token) und starte den Dienst neu.',
  permission_missing: () =>
    'Der App fehlt eine Berechtigung, meist „leads_retrieval“ – oder dein Konto hat über den Leads Access Manager keinen Zugriff auf die Leads dieser Seite. Prüfe die Rechte mit „npm run meta:check“.',
  lead_not_found: () =>
    'Der Lead existiert nicht (mehr) oder ist mit diesem Token nicht sichtbar – etwa weil er zu einer anderen Seite gehört oder der Test-Lead inzwischen gelöscht wurde.',
  rate_limited: () =>
    'Meta hat zu viele Anfragen gemeldet (Rate Limit). Der Abruf kann später erneut gestartet werden.',
  meta_unavailable: (error) =>
    error.isNetworkError
      ? `Meta ist nicht erreichbar (${error.message}). Der Abruf kann später erneut gestartet werden.`
      : 'Meta hat einen vorübergehenden Fehler gemeldet. Der Abruf kann später erneut gestartet werden.',
  not_configured: () => 'Lead-Abruf ist nicht konfiguriert: META_PAGE_ACCESS_TOKEN fehlt.',
  unknown: () => 'Unbekannter Fehler der Graph API.',
};
