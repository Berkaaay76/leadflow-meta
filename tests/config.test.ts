import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig, missingMetaSettings } from '../src/server/config.js';

describe('loadConfig', () => {
  it('setzt sinnvolle Standardwerte', () => {
    const config = loadConfig({});

    expect(config.port).toBe(3000);
    expect(config.meta.graphApiVersion).toMatch(/^v\d+\.\d+$/);
    expect(config.dashboardAuth).toBeUndefined();
  });

  it('behandelt leere Werte aus der .env wie nicht gesetzt', () => {
    const config = loadConfig({ META_APP_SECRET: '', META_VERIFY_TOKEN: '   ' });

    expect(config.meta.appSecret).toBeUndefined();
    expect(config.meta.verifyToken).toBeUndefined();
  });

  it('meldet fehlende Meta-Zugangsdaten verständlich', () => {
    const config = loadConfig({ META_APP_SECRET: 'secret' });

    expect(missingMetaSettings(config)).toEqual(['META_VERIFY_TOKEN', 'META_PAGE_ACCESS_TOKEN']);
  });

  it('lehnt ungültige Werte mit einer lesbaren Fehlermeldung ab', () => {
    expect(() => loadConfig({ PORT: 'abc', META_GRAPH_API_VERSION: '27' })).toThrow(ConfigError);
  });

  it('verlangt Benutzer und Passwort für das Dashboard nur gemeinsam', () => {
    expect(() => loadConfig({ DASHBOARD_USER: 'admin' })).toThrow(/gemeinsam/);
    expect(loadConfig({ DASHBOARD_USER: 'admin', DASHBOARD_PASSWORD: 'pw' }).dashboardAuth).toEqual(
      { user: 'admin', password: 'pw' },
    );
  });
});
