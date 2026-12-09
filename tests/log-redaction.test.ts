/**
 * Anforderung „Zugangsschlüssel gehören nicht in den Code“ – und auch nicht ins Log.
 */
import { describe, expect, it } from 'vitest';

import { REDACTED, redactUrl } from '../src/server/log-redaction.js';

describe('redactUrl', () => {
  it('schwärzt das Verify Token in beiden Schreibweisen, die Meta schickt', () => {
    const url = redactUrl(
      '/webhooks/meta?hub.mode=subscribe&hub.verify_token=geheim&hub.challenge=42&hub_verify_token=geheim',
    );

    expect(url).not.toContain('geheim');
    expect(url).toContain(`hub.verify_token=${REDACTED}`);
    expect(url).toContain(`hub_verify_token=${REDACTED}`);
    expect(url).toContain('hub.challenge=42');
  });

  it('schwärzt Access Token und appsecret_proof', () => {
    const url = redactUrl('/x?access_token=EAAgeheim&appsecret_proof=abc&fields=id');

    expect(url).not.toMatch(/EAAgeheim|=abc/);
    expect(url).toContain('fields=id');
  });

  it('lässt URLs ohne Geheimnisse unverändert', () => {
    expect(redactUrl('/api/leads?campaign=kampagne-a&q=M%C3%BCller')).toBe(
      '/api/leads?campaign=kampagne-a&q=M%C3%BCller',
    );
    expect(redactUrl('/api/health')).toBe('/api/health');
  });
});
