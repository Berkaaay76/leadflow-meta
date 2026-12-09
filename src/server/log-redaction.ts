import type { FastifyRequest } from 'fastify';

/**
 * Query-Parameter mit Geheimnissen. Meta schickt das Verify Token bei der Webhook-Prüfung
 * sowohl als `hub.verify_token` als auch als `hub_verify_token` mit.
 */
const SECRET_QUERY_PARAMS = /^(hub[._]verify_token|access_token|appsecret_proof)$/i;

export const REDACTED = 'REDACTED';

/** Ersetzt geheime Query-Parameter einer URL, damit sie nicht im Log landen. */
export function redactUrl(url: string): string {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return url;

  const params = new URLSearchParams(url.slice(queryStart + 1));
  let changed = false;
  for (const key of new Set(params.keys())) {
    if (SECRET_QUERY_PARAMS.test(key)) {
      params.set(key, REDACTED);
      changed = true;
    }
  }
  return changed ? `${url.slice(0, queryStart)}?${params.toString()}` : url;
}

/** Wie Fastifys Standard-Serializer für Requests, nur mit bereinigter URL. */
export function serializeRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: redactUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}
