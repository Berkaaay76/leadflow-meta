import type { CampaignConfig } from '../leads/campaign-config.js';
import type { AppConfig } from '../server/config.js';
import { missingMetaSettings } from '../server/config.js';
import type { GraphClient } from './graph-client.js';
import { describeGraphError } from './graph-errors.js';

/**
 * Prüft, ob die Verbindung zu Meta vollständig eingerichtet ist – genau die Fragen, die man
 * sich stellt, wenn „keine Leads ankommen“:
 *
 *   1. Ist alles konfiguriert?            (App Secret, Verify Token, Page Token)
 *   2. Ist der Token gültig?              (nicht abgelaufen, Seiten-Token, alle Rechte)
 *   3. Gehört der Token zur richtigen Seite? (passt zur Kampagnen-Konfiguration)
 *   4. Kennt Meta unsere Webhook-URL?     (App-Abo für Objekt `page`, Feld `leadgen`)
 *   5. Ist die App für die Seite abonniert? (subscribed_apps mit Feld `leadgen`)
 *
 * Das Ergebnis erscheint im Dashboard, unter `GET /api/meta/status` und in `npm run meta:check`.
 */
export const REQUIRED_PERMISSIONS = [
  'leads_retrieval',
  'pages_manage_metadata',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_ads',
] as const;

export type CheckState = 'ok' | 'warning' | 'error' | 'skipped';

export interface StatusCheck {
  id: 'config' | 'token' | 'page' | 'callback' | 'subscription';
  state: CheckState;
  title: string;
  message: string;
  /** Was ist zu tun? Nur bei Warnung oder Fehler. */
  hint?: string;
}

export interface MetaStatus {
  state: Exclude<CheckState, 'skipped'>;
  checkedAt: string;
  page: { id: string; name: string | null } | null;
  checks: StatusCheck[];
}

interface DebugTokenResponse {
  data: {
    app_id?: string;
    type?: string;
    is_valid: boolean;
    expires_at?: number;
    profile_id?: string;
    scopes?: string[];
    error?: { code?: number; message?: string; subcode?: number };
  };
}

interface AppSubscriptionsResponse {
  data: Array<{
    object: string;
    callback_url?: string;
    active?: boolean;
    fields?: Array<{ name: string } | string>;
  }>;
}

interface SubscribedAppsResponse {
  data: Array<{ id: string; name?: string; subscribed_fields?: string[] }>;
}

export interface MetaStatusDeps {
  config: AppConfig;
  campaigns: CampaignConfig | null;
  /** Graph-Client mit dem Page Access Token; `null`, wenn keiner konfiguriert ist. */
  client: GraphClient | null;
  now?: () => Date;
  cacheTtlMs?: number;
}

const EXPIRY_WARNING_DAYS = 7;

export class MetaStatusService {
  private cached: { status: MetaStatus; expiresAt: number } | null = null;
  private readonly now: () => Date;

  constructor(private readonly deps: MetaStatusDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Liefert den Status, standardmäßig für 60 s zwischengespeichert (schont das Rate Limit). */
  async getStatus({ refresh = false } = {}): Promise<MetaStatus> {
    if (!refresh && this.cached && this.cached.expiresAt > Date.now()) {
      return this.cached.status;
    }
    const status = await this.check();
    this.cached = { status, expiresAt: Date.now() + (this.deps.cacheTtlMs ?? 60_000) };
    return status;
  }

  invalidate(): void {
    this.cached = null;
  }

  /** Abonniert die App für `leadgen`-Webhooks der Seite, zu der der Token gehört. */
  async subscribePage(): Promise<{ pageId: string }> {
    const { client } = this.deps;
    if (!client) throw new Error('META_PAGE_ACCESS_TOKEN fehlt');

    const page = await client.get<{ id: string }>('me', { fields: 'id' });
    await client.post(`${page.id}/subscribed_apps`, { subscribed_fields: 'leadgen' });
    this.invalidate();
    return { pageId: page.id };
  }

  private async check(): Promise<MetaStatus> {
    const checks: StatusCheck[] = [this.checkConfig()];

    const token = await this.checkToken();
    checks.push(token.check);
    const { page } = token;

    checks.push(page ? this.checkPage(page) : skipped('page', 'Seite', TOKEN_SKIPPED));
    checks.push(await this.checkCallback());
    checks.push(
      page
        ? await this.checkSubscription(page.id)
        : skipped('subscription', 'Seiten-Abo', TOKEN_SKIPPED),
    );

    return {
      state: checks.some((c) => c.state === 'error')
        ? 'error'
        : checks.some((c) => c.state === 'warning')
          ? 'warning'
          : 'ok',
      checkedAt: this.now().toISOString(),
      page,
      checks,
    };
  }

  private checkConfig(): StatusCheck {
    const missing = missingMetaSettings(this.deps.config);
    if (missing.length > 0) {
      return {
        id: 'config',
        state: 'error',
        title: 'Konfiguration',
        message: `Es fehlen: ${missing.join(', ')}.`,
        hint: 'Werte in der .env eintragen (Anleitung: docs/meta-setup.md) und den Dienst neu starten.',
      };
    }
    if (!this.deps.campaigns) {
      return {
        id: 'config',
        state: 'warning',
        title: 'Konfiguration',
        message:
          'Keine Kampagnen-Konfiguration – alle Leads werden als „nicht zugeordnet“ markiert.',
        hint: 'config/campaigns.example.json nach config/campaigns.json kopieren und IDs eintragen.',
      };
    }
    return {
      id: 'config',
      state: 'ok',
      title: 'Konfiguration',
      message: `Alle Zugangsdaten gesetzt, ${this.deps.campaigns.campaigns.length} Kampagnen konfiguriert.`,
    };
  }

  private async checkToken(): Promise<{ check: StatusCheck; page: MetaStatus['page'] }> {
    const { client, config } = this.deps;
    const title = 'Zugangsschlüssel';

    if (!client || !config.meta.pageAccessToken) {
      return {
        page: null,
        check: {
          id: 'token',
          state: 'error',
          title,
          message: 'Kein Page Access Token konfiguriert – Leads können nicht abgerufen werden.',
          hint: 'Token mit „npm run meta:token“ erzeugen und als META_PAGE_ACCESS_TOKEN eintragen.',
        },
      };
    }

    // Grundprüfung: Funktioniert der Token überhaupt, und zu welcher Seite gehört er?
    let me: { id: string; name?: string };
    try {
      me = await client.get<{ id: string; name?: string }>('me', { fields: 'id,name' });
    } catch (error) {
      const { message } = describeGraphError(error);
      return {
        page: null,
        check: {
          id: 'token',
          state: 'error',
          title,
          message,
          hint: 'Neuen Token mit „npm run meta:token“ erzeugen.',
        },
      };
    }
    const page = { id: me.id, name: me.name ?? null };

    // Detailprüfung (Typ, Ablauf, Rechte) braucht die App-ID für ein App-Token.
    if (!config.meta.appId || !config.meta.appSecret) {
      return {
        page,
        check: {
          id: 'token',
          state: 'warning',
          title,
          message:
            'Token funktioniert. Ablaufdatum und Berechtigungen können ohne META_APP_ID nicht geprüft werden.',
          hint: 'META_APP_ID in der .env eintragen (App-Dashboard → App-Einstellungen → Allgemeines).',
        },
      };
    }

    let debug: DebugTokenResponse['data'];
    try {
      debug = (
        await client.get<DebugTokenResponse>(
          'debug_token',
          { input_token: config.meta.pageAccessToken },
          { accessToken: `${config.meta.appId}|${config.meta.appSecret}` },
        )
      ).data;
    } catch (error) {
      return {
        page,
        check: {
          id: 'token',
          state: 'warning',
          title,
          message: `Token funktioniert, Details konnten aber nicht geprüft werden: ${describeGraphError(error).message}`,
          hint: 'META_APP_ID und META_APP_SECRET prüfen.',
        },
      };
    }

    return { page, check: this.evaluateToken(debug) };
  }

  private evaluateToken(debug: DebugTokenResponse['data']): StatusCheck {
    const base = { id: 'token' as const, title: 'Zugangsschlüssel' };

    if (!debug.is_valid) {
      return {
        ...base,
        state: 'error',
        message: `Token ist ungültig: ${debug.error?.message ?? 'unbekannter Grund'}.`,
        hint: 'Neuen Token mit „npm run meta:token“ erzeugen.',
      };
    }
    if (debug.app_id && debug.app_id !== this.deps.config.meta.appId) {
      return {
        ...base,
        state: 'error',
        message: `Token wurde für eine andere App (${debug.app_id}) ausgestellt, nicht für META_APP_ID.`,
        hint: 'Im Graph API Explorer die richtige App auswählen und den Token neu erzeugen.',
      };
    }
    if (debug.type && debug.type !== 'PAGE') {
      return {
        ...base,
        state: 'error',
        message: `Token ist vom Typ „${debug.type}“ – für den Lead-Abruf wird ein Seiten-Token (PAGE) gebraucht.`,
        hint: 'Mit „npm run meta:token“ den Seiten-Token aus /me/accounts holen.',
      };
    }

    const granted = new Set(debug.scopes ?? []);
    const missing = REQUIRED_PERMISSIONS.filter((permission) => !granted.has(permission));
    if (missing.length > 0) {
      return {
        ...base,
        state: 'error',
        message: `Es fehlen Berechtigungen: ${missing.join(', ')}.`,
        hint: 'Im Graph API Explorer die fehlenden Berechtigungen hinzufügen und den Token neu erzeugen.',
      };
    }

    const expiresAt = debug.expires_at ?? 0;
    if (expiresAt > 0) {
      const expiry = new Date(expiresAt * 1000);
      const daysLeft = (expiry.getTime() - this.now().getTime()) / 86_400_000;
      const formatted = expiry.toLocaleDateString('de-DE', { dateStyle: 'long' });
      return {
        ...base,
        state: daysLeft < EXPIRY_WARNING_DAYS ? 'warning' : 'ok',
        message: `Token gültig, alle Berechtigungen vorhanden. Läuft ab am ${formatted}.`,
        hint: 'Für den Dauerbetrieb einen Seiten-Token ohne Ablaufdatum verwenden („npm run meta:token“).',
      };
    }

    return {
      ...base,
      state: 'ok',
      message: 'Seiten-Token gültig, läuft nicht ab, alle Berechtigungen vorhanden.',
    };
  }

  private checkPage(page: { id: string; name: string | null }): StatusCheck {
    const expected = this.deps.campaigns?.pageId;
    const label = page.name ? `„${page.name}“ (${page.id})` : page.id;

    if (expected && expected !== page.id) {
      return {
        id: 'page',
        state: 'error',
        title: 'Seite',
        message: `Der Token gehört zur Seite ${label}, die Kampagnen sind aber für Seite ${expected} konfiguriert.`,
        hint: 'pageId in config/campaigns.json oder den Token anpassen.',
      };
    }
    return { id: 'page', state: 'ok', title: 'Seite', message: `Token gehört zur Seite ${label}.` };
  }

  /** Prüft über das App-Token, ob im Webhooks-Produkt `page`/`leadgen` mit einer URL eingerichtet ist. */
  private async checkCallback(): Promise<StatusCheck> {
    const { client, config } = this.deps;
    const title = 'Webhook-URL';

    if (!client || !config.meta.appId || !config.meta.appSecret) {
      return skipped(
        'callback',
        title,
        'Übersprungen – dafür werden META_APP_ID und META_APP_SECRET benötigt.',
      );
    }

    let subscriptions: AppSubscriptionsResponse['data'];
    try {
      subscriptions = (
        await client.get<AppSubscriptionsResponse>(
          `${config.meta.appId}/subscriptions`,
          {},
          { accessToken: `${config.meta.appId}|${config.meta.appSecret}` },
        )
      ).data;
    } catch (error) {
      return {
        id: 'callback',
        state: 'warning',
        title,
        message: describeGraphError(error).message,
      };
    }

    const pageSubscription = subscriptions.find((entry) => entry.object === 'page');
    const fields = (pageSubscription?.fields ?? []).map((field) =>
      typeof field === 'string' ? field : field.name,
    );

    if (!pageSubscription || !fields.includes('leadgen')) {
      return {
        id: 'callback',
        state: 'error',
        title,
        message:
          'Im Webhooks-Produkt der App ist das Objekt „Page“ mit dem Feld „leadgen“ nicht abonniert.',
        hint: 'App-Dashboard → Webhooks → „Page“ → Callback-URL …/webhooks/meta eintragen und „leadgen“ abonnieren (docs/meta-setup.md, Schritt 9).',
      };
    }
    if (pageSubscription.active === false) {
      return {
        id: 'callback',
        state: 'error',
        title,
        message: `Das Webhook-Abo für ${pageSubscription.callback_url ?? 'die Callback-URL'} ist deaktiviert.`,
        hint: 'Im App-Dashboard unter Webhooks die Callback-URL erneut bestätigen.',
      };
    }
    return {
      id: 'callback',
      state: 'ok',
      title,
      message: `Meta sendet leadgen-Webhooks an ${pageSubscription.callback_url ?? '(URL unbekannt)'}.`,
    };
  }

  private async checkSubscription(pageId: string): Promise<StatusCheck> {
    const title = 'Seiten-Abo';
    const hint =
      'App für die Seite abonnieren: Button „Jetzt abonnieren“ im Dashboard oder POST /api/meta/subscribe.';

    let apps: SubscribedAppsResponse['data'];
    try {
      apps = (await this.deps.client!.get<SubscribedAppsResponse>(`${pageId}/subscribed_apps`))
        .data;
    } catch (error) {
      return {
        id: 'subscription',
        state: 'warning',
        title,
        message: describeGraphError(error).message,
      };
    }

    const appId = this.deps.config.meta.appId;
    const app = appId ? apps.find((candidate) => candidate.id === appId) : apps[0];

    if (!app) {
      return {
        id: 'subscription',
        state: 'error',
        title,
        message: 'Die App ist nicht für die Seite abonniert – Meta sendet keine Lead-Webhooks.',
        hint,
      };
    }
    if (app.subscribed_fields && !app.subscribed_fields.includes('leadgen')) {
      return {
        id: 'subscription',
        state: 'error',
        title,
        message: `Die App ist abonniert, aber nicht für das Feld „leadgen“ (abonniert: ${app.subscribed_fields.join(', ') || 'nichts'}).`,
        hint,
      };
    }
    return {
      id: 'subscription',
      state: 'ok',
      title,
      message: 'App ist für leadgen-Webhooks der Seite abonniert.',
    };
  }
}

const TOKEN_SKIPPED = 'Übersprungen, weil der Token nicht geprüft werden konnte.';

function skipped(id: StatusCheck['id'], title: string, message: string): StatusCheck {
  return { id, state: 'skipped', title, message };
}
