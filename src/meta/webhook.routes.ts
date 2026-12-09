import { timingSafeEqual } from 'node:crypto';

import type { FastifyPluginAsync } from 'fastify';

import type { LeadService } from '../leads/lead.service.js';
import { SIGNATURE_HEADER, verifyMetaSignature } from './signature.js';
import { leadgenValueSchema, toNotification, webhookEnvelopeSchema } from './webhook.schema.js';

interface WebhookRoutesOptions {
  appSecret: string | undefined;
  verifyToken: string | undefined;
  leadService: LeadService;
}

const SIGNATURE_ERRORS = {
  missing: 'Signatur fehlt (Header X-Hub-Signature-256)',
  malformed: 'Signatur hat ein ungültiges Format',
  mismatch: 'Signatur stimmt nicht – Meldung stammt nicht von Meta oder App Secret ist falsch',
} as const;

/**
 * Webhook-Endpunkt für Meta: `GET` zur Verifizierung, `POST` für Lead-Meldungen.
 */
export const webhookRoutes: FastifyPluginAsync<WebhookRoutesOptions> = async (app, options) => {
  const { appSecret, verifyToken, leadService } = options;

  // Für die Signaturprüfung wird der unveränderte Body gebraucht. Dieser Parser gilt nur
  // innerhalb dieses Plugins; alle anderen Routen parsen JSON wie gewohnt.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );

  /**
   * Verifizierung der Callback-URL: Meta ruft einmalig
   * `GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…` auf und erwartet die
   * Challenge als Antwort – aber nur, wenn das Verify Token übereinstimmt.
   */
  app.get<{ Querystring: Record<string, string | undefined> }>('/meta', async (request, reply) => {
    if (!verifyToken) {
      request.log.error('Webhook-Verifizierung nicht möglich: META_VERIFY_TOKEN ist nicht gesetzt');
      return reply.code(503).send({
        error: 'meta_not_configured',
        message: 'META_VERIFY_TOKEN ist nicht gesetzt',
      });
    }

    const mode = request.query['hub.mode'];
    const token = request.query['hub.verify_token'] ?? '';
    const challenge = request.query['hub.challenge'];

    if (mode !== 'subscribe' || !challenge || !safeEqual(token, verifyToken)) {
      request.log.warn({ mode }, 'Webhook-Verifizierung abgelehnt (Verify Token stimmt nicht)');
      return reply.code(403).send({ error: 'forbidden', message: 'Verifizierung fehlgeschlagen' });
    }

    request.log.info('Webhook-URL erfolgreich von Meta verifiziert');
    return reply.type('text/plain').send(challenge);
  });

  app.post('/meta', async (request, reply) => {
    if (!appSecret) {
      request.log.error('Webhook abgelehnt: META_APP_SECRET ist nicht gesetzt');
      return reply.code(503).send({
        error: 'meta_not_configured',
        message: 'META_APP_SECRET ist nicht gesetzt – Signatur kann nicht geprüft werden',
      });
    }

    const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const signature = verifyMetaSignature(
      rawBody,
      request.headers[SIGNATURE_HEADER] as string | undefined,
      appSecret,
    );

    if (!signature.valid) {
      request.log.warn({ reason: signature.reason }, 'Webhook mit ungültiger Signatur abgelehnt');
      return reply
        .code(401)
        .send({ error: 'invalid_signature', message: SIGNATURE_ERRORS[signature.reason] });
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return reply
        .code(400)
        .send({ error: 'invalid_json', message: 'Body ist kein gültiges JSON' });
    }

    const envelope = webhookEnvelopeSchema.safeParse(json);
    if (!envelope.success) {
      request.log.warn({ issues: envelope.error.issues }, 'Webhook mit unerwartetem Aufbau');
      return reply.code(400).send({ error: 'invalid_payload', message: 'Unerwarteter Aufbau' });
    }

    if (envelope.data.object !== 'page') {
      request.log.info({ object: envelope.data.object }, 'Webhook für anderes Objekt ignoriert');
      return reply.send({ received: 0 });
    }

    const result = { created: 0, duplicate: 0, ignored: 0 };

    for (const entry of envelope.data.entry) {
      for (const change of entry.changes) {
        if (change.field !== 'leadgen') {
          result.ignored++;
          continue;
        }

        const value = leadgenValueSchema.safeParse(change.value);
        if (!value.success) {
          // Nicht den ganzen Batch scheitern lassen – sonst wiederholt Meta auch die gültigen Leads.
          request.log.warn(
            { issues: value.error.issues },
            'leadgen-Änderung ohne Pflichtfelder übersprungen',
          );
          result.ignored++;
          continue;
        }

        const { outcome } = leadService.ingest(toNotification(value.data), change.value);
        result[outcome]++;
      }
    }

    return reply.send({ received: result.created + result.duplicate, ...result });
  });
};

function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}
