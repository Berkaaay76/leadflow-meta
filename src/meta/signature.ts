import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-hub-signature-256';

export type SignatureCheck =
  { valid: true } | { valid: false; reason: 'missing' | 'malformed' | 'mismatch' };

/**
 * Prüft, ob ein Webhook wirklich von Meta stammt.
 *
 * Meta signiert jede Meldung mit HMAC-SHA256 über den **unveränderten** Request-Body,
 * Schlüssel ist das App Secret. Der Header lautet `X-Hub-Signature-256: sha256=<hex>`.
 * Wichtig: Es muss der Roh-Body sein – schon ein erneutes `JSON.stringify` würde
 * Leerzeichen oder Unicode-Escapes verändern und die Signatur ungültig machen.
 */
export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): SignatureCheck {
  if (!signatureHeader) {
    return { valid: false, reason: 'missing' };
  }

  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim());
  if (!match?.[1]) {
    return { valid: false, reason: 'malformed' };
  }

  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const provided = Buffer.from(match[1], 'hex');

  // Vergleich in konstanter Zeit, damit sich die Signatur nicht per Timing erraten lässt.
  return timingSafeEqual(expected, provided)
    ? { valid: true }
    : { valid: false, reason: 'mismatch' };
}

/** Erzeugt eine Signatur wie Meta – für Tests und das Simulations-Skript. */
export function signPayload(rawBody: Buffer | string, appSecret: string): string {
  return `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
}
