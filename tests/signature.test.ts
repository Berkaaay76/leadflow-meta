/**
 * Anforderung 2 – Echtheit prüfen:
 * Meldungen ohne gültige Signatur von Meta werden abgelehnt.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { signPayload, verifyMetaSignature } from '../src/meta/signature.js';
import { APP_SECRET, createTestApp, leadgenPayload, postWebhook } from './helpers.js';

describe('verifyMetaSignature', () => {
  const body = Buffer.from(JSON.stringify(leadgenPayload({ leadgenId: '1' })));

  it('akzeptiert eine korrekte Signatur', () => {
    expect(verifyMetaSignature(body, signPayload(body, APP_SECRET), APP_SECRET)).toEqual({
      valid: true,
    });
  });

  it('lehnt eine fehlende Signatur ab', () => {
    expect(verifyMetaSignature(body, undefined, APP_SECRET)).toEqual({
      valid: false,
      reason: 'missing',
    });
  });

  it.each([
    ['ohne sha256-Präfix', 'abc123'],
    ['mit altem sha1-Verfahren', `sha1=${'a'.repeat(40)}`],
    ['mit falscher Länge', `sha256=${'a'.repeat(63)}`],
    ['mit Nicht-Hex-Zeichen', `sha256=${'z'.repeat(64)}`],
  ])('lehnt eine Signatur %s als fehlerhaft ab', (_label, header) => {
    expect(verifyMetaSignature(body, header, APP_SECRET)).toEqual({
      valid: false,
      reason: 'malformed',
    });
  });

  it('lehnt eine Signatur mit falschem App Secret ab', () => {
    expect(verifyMetaSignature(body, signPayload(body, 'anderes-secret'), APP_SECRET)).toEqual({
      valid: false,
      reason: 'mismatch',
    });
  });

  it('lehnt einen nachträglich veränderten Body ab', () => {
    const signature = signPayload(body, APP_SECRET);
    const tampered = Buffer.from(body.toString().replace('"leadgen_id":"1"', '"leadgen_id":"2"'));

    expect(verifyMetaSignature(tampered, signature, APP_SECRET)).toMatchObject({ valid: false });
  });

  it('prüft die Roh-Bytes – schon andere Formatierung macht die Signatur ungültig', () => {
    const signature = signPayload(body, APP_SECRET);
    const reformatted = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2));

    expect(verifyMetaSignature(reformatted, signature, APP_SECRET)).toMatchObject({
      valid: false,
    });
  });
});

describe('POST /webhooks/meta – Signaturprüfung', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('nimmt eine korrekt signierte Meldung an und speichert den Lead', async () => {
    app = await createTestApp();

    const response = await postWebhook(app, leadgenPayload({ leadgenId: 'lead-ok' }));

    expect(response.statusCode).toBe(200);
    expect(app.leads.repository.findByLeadgenId('lead-ok')).not.toBeNull();
  });

  it.each([
    ['ohne Signatur', { signature: null }, 'Signatur fehlt'],
    ['mit gefälschter Signatur', { secret: 'falsches-secret' }, 'Signatur stimmt nicht'],
    ['mit kaputtem Signatur-Header', { signature: 'kaputt' }, 'ungültiges Format'],
  ])('lehnt eine Meldung %s mit 401 ab und speichert nichts', async (_label, options, message) => {
    app = await createTestApp();

    const response = await postWebhook(app, leadgenPayload({ leadgenId: 'lead-fake' }), options);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: 'invalid_signature' });
    expect(response.json().message).toContain(message);
    expect(app.leads.repository.count()).toBe(0);
  });

  it('lehnt alle Meldungen ab, solange kein App Secret konfiguriert ist', async () => {
    app = await createTestApp({ env: { META_APP_SECRET: '' } });

    const response = await postWebhook(app, leadgenPayload({ leadgenId: 'lead-x' }));

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: 'meta_not_configured' });
    expect(app.leads.repository.count()).toBe(0);
  });
});
