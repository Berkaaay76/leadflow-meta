import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance } from 'fastify';

/**
 * Einfacher Zugangsschutz für das Dashboard per HTTP Basic Auth.
 *
 * Leads sind personenbezogene Daten. Läuft der Dienst öffentlich (z. B. auf Hetzner),
 * darf das Dashboard nicht frei erreichbar sein. Der Webhook bleibt ausgenommen,
 * denn er wird über die Meta-Signatur abgesichert.
 */
export function registerBasicAuth(
  app: FastifyInstance,
  credentials: { user: string; password: string },
  publicPathPrefixes: string[],
): void {
  const expected = Buffer.from(`${credentials.user}:${credentials.password}`);

  app.addHook('onRequest', async (request, reply) => {
    if (publicPathPrefixes.some((prefix) => request.url.startsWith(prefix))) {
      return;
    }

    const header = request.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');
    const provided = Buffer.from(
      scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString() : '',
    );

    if (!safeEqual(provided, expected)) {
      return reply
        .code(401)
        .header('WWW-Authenticate', 'Basic realm="leadflow", charset="UTF-8"')
        .send({ error: 'unauthorized', message: 'Anmeldung erforderlich' });
    }
  });
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  // timingSafeEqual verlangt gleich lange Buffer; die Länge allein verrät nichts Relevantes.
  return a.length === b.length && timingSafeEqual(a, b);
}
