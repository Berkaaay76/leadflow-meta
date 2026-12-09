import type { FastifyInstance } from 'fastify';

import { openDatabase } from '../src/db/database.js';
import type { CampaignConfig } from '../src/leads/campaign-config.js';
import { LeadFetchError, type LeadFetcher, type MetaLeadData } from '../src/meta/lead-fetcher.js';
import { signPayload } from '../src/meta/signature.js';
import { buildApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';

export const APP_SECRET = 'test-app-secret';
export const VERIFY_TOKEN = 'test-verify-token';

export const PAGE_ID = '111111111111111';
export const FOREIGN_PAGE_ID = '999999999999999';
export const FORM_A = '201000000000001';
export const FORM_B = '202000000000002';
export const UNKNOWN_FORM = '209000000000009';

export const testCampaigns: CampaignConfig = {
  pageId: PAGE_ID,
  pageName: 'Testseite',
  campaigns: [
    {
      key: 'kampagne-a',
      name: 'Kampagne A',
      forms: [{ id: FORM_A, name: 'Formular A' }],
    },
    {
      key: 'kampagne-b',
      name: 'Kampagne B',
      forms: [{ id: FORM_B, name: 'Formular B' }],
    },
  ],
};

interface LeadgenChange {
  leadgenId: string;
  pageId?: string;
  formId?: string;
}

/** Baut eine Webhook-Meldung im Format von Meta. */
export function leadgenPayload(...changes: LeadgenChange[]) {
  return {
    object: 'page',
    entry: changes.map((change) => ({
      id: change.pageId ?? PAGE_ID,
      time: 1_765_000_000,
      changes: [
        {
          field: 'leadgen',
          value: {
            leadgen_id: change.leadgenId,
            page_id: change.pageId ?? PAGE_ID,
            form_id: change.formId ?? FORM_A,
            created_time: 1_765_000_000,
          },
        },
      ],
    })),
  };
}

/** Sendet eine korrekt signierte Webhook-Meldung an die App. */
export function postWebhook(
  app: FastifyInstance,
  payload: unknown,
  options: { signature?: string | null; secret?: string } = {},
) {
  const body = JSON.stringify(payload);
  const signature =
    options.signature === undefined
      ? signPayload(body, options.secret ?? APP_SECRET)
      : options.signature;

  return app.inject({
    method: 'POST',
    url: '/webhooks/meta',
    headers: {
      'content-type': 'application/json',
      ...(signature === null ? {} : { 'x-hub-signature-256': signature }),
    },
    body,
  });
}

/** Ersetzt die Graph API in Tests: zählt Aufrufe und liefert Testdaten oder einen Fehler. */
export class FakeLeadFetcher implements LeadFetcher {
  calls: string[] = [];
  error: LeadFetchError | null = null;

  async fetchLead(leadgenId: string): Promise<MetaLeadData> {
    this.calls.push(leadgenId);
    if (this.error) throw this.error;

    return {
      id: leadgenId,
      createdTime: '2026-12-09T10:00:00.000Z',
      adId: null,
      formId: FORM_A,
      fieldData: [
        { name: 'full_name', values: ['Erika Mustermann'] },
        { name: 'email', values: ['erika@example.com'] },
        { name: 'phone_number', values: ['+49 151 00000000'] },
        { name: 'wofür_interessierst_du_dich?', values: ['Website'] },
      ],
    };
  }

  failWith(code: LeadFetchError['code'], message = 'Testfehler'): void {
    this.error = new LeadFetchError(code, message);
  }
}

export const APP_ID = '123456789';
export const PAGE_TOKEN = 'page-access-token';

/**
 * Baut die App für Tests: In-Memory-Datenbank, Test-Kampagnen, kein Logging.
 * - Standard: `FakeLeadFetcher` statt Graph API
 * - Mit `graphFetch`: echte Graph-Anbindung gegen eine simulierte Graph API
 */
export async function createTestApp(
  options: {
    env?: NodeJS.ProcessEnv;
    campaigns?: CampaignConfig | null;
    fetcher?: LeadFetcher | null;
    graphFetch?: typeof fetch;
    webRoot?: string;
  } = {},
): Promise<FastifyInstance> {
  const config = loadConfig({
    NODE_ENV: 'test',
    META_APP_SECRET: APP_SECRET,
    META_VERIFY_TOKEN: VERIFY_TOKEN,
    ...(options.graphFetch ? { META_APP_ID: APP_ID, META_PAGE_ACCESS_TOKEN: PAGE_TOKEN } : {}),
    ...options.env,
  });

  return buildApp(config, {
    logger: false,
    db: openDatabase(':memory:'),
    ...(options.webRoot ? { webRoot: options.webRoot } : {}),
    campaigns: options.campaigns === undefined ? testCampaigns : options.campaigns,
    ...(options.graphFetch
      ? { graphFetch: options.graphFetch, graphRetryDelaysMs: [] }
      : { leadFetcher: options.fetcher === undefined ? new FakeLeadFetcher() : options.fetcher }),
  });
}

type FakeResponse = { status?: number; body: unknown } | Error;
type FakeRoute = FakeResponse | ((url: URL) => FakeResponse);

export interface FakeGraphCall {
  method: string;
  path: string;
  url: URL;
  headers: Record<string, string>;
}

/**
 * Simuliert die Graph API: Antworten werden pro `"METHODE /pfad"` (ohne API-Version)
 * hinterlegt. Ein Array wird der Reihe nach abgearbeitet (z. B. erst Fehler, dann Erfolg).
 */
export function createFakeGraph(routes: Record<string, FakeRoute | FakeRoute[]>) {
  const calls: FakeGraphCall[] = [];

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace(/^\/v\d+\.\d+/, '');
    calls.push({ method, path, url, headers: (init?.headers ?? {}) as Record<string, string> });

    const route = routes[`${method} ${path}`];
    const next = Array.isArray(route) ? route.shift() : route;
    if (next === undefined) {
      return Response.json(
        { error: { message: `Keine Fake-Antwort für ${method} ${path}`, code: 100 } },
        { status: 400 },
      );
    }
    const result = typeof next === 'function' ? next(url) : next;
    if (result instanceof Error) throw result;
    return Response.json(result.body, { status: result.status ?? 200 });
  }) as typeof fetch;

  return { fetchImpl, calls };
}

/** Graph-Fehlerantwort im Format von Meta. */
export function graphError(code: number, message: string, subcode?: number, status = 400) {
  return {
    status,
    body: {
      error: { message, type: 'OAuthException', code, error_subcode: subcode, fbtrace_id: 'A1' },
    },
  };
}
