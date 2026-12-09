import { createHmac } from 'node:crypto';

/**
 * Schlanker Client für die Meta Graph API.
 *
 * - Zugangsschlüssel gehen als `Authorization: Bearer` raus, nie in die URL – so landen
 *   sie weder in Logs noch in Proxy-Protokollen.
 * - Mit App Secret wird jeder Aufruf zusätzlich mit `appsecret_proof` signiert. Ein
 *   gestohlener Token allein reicht dann nicht, wenn in der App „App-Geheimcode verlangen“
 *   aktiviert ist.
 * - Vorübergehende Fehler (Netzwerk, 5xx, `is_transient`) werden mit Backoff wiederholt.
 */
export interface GraphClientOptions {
  apiVersion: string;
  /** Standard-Token für alle Aufrufe; kann pro Aufruf überschrieben werden. */
  accessToken: string | null;
  appSecret?: string | undefined;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  /** Wartezeiten zwischen Wiederholungen; `[]` schaltet Wiederholungen ab (Tests). */
  retryDelaysMs?: number[];
}

export interface RequestOptions {
  /** Anderer Token für diesen Aufruf, `null` = ohne Token (z. B. Token-Tausch). */
  accessToken?: string | null;
}

type Params = Record<string, string | number | boolean | undefined>;

/** Fehler, den die Graph API selbst gemeldet hat – oder ein Netzwerkfehler (`status` 0). */
export class GraphApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: number,
    public readonly subcode?: number,
    public readonly isTransient = false,
    public readonly fbtraceId?: string,
  ) {
    super(message);
    this.name = 'GraphApiError';
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

interface GraphErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    is_transient?: boolean;
    fbtrace_id?: string;
  };
}

export class GraphClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retryDelaysMs: number[];

  constructor(private readonly options: GraphClientOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.baseUrl = options.baseUrl ?? 'https://graph.facebook.com';
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retryDelaysMs = options.retryDelaysMs ?? [500, 2_000];
  }

  get<T>(path: string, params: Params = {}, options: RequestOptions = {}): Promise<T> {
    return this.request<T>('GET', path, params, options);
  }

  post<T>(path: string, params: Params = {}, options: RequestOptions = {}): Promise<T> {
    return this.request<T>('POST', path, params, options);
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    params: Params,
    options: RequestOptions,
  ): Promise<T> {
    const accessToken =
      options.accessToken !== undefined ? options.accessToken : this.options.accessToken;

    const url = new URL(`${this.baseUrl}/${this.options.apiVersion}/${path.replace(/^\//, '')}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = {};
    if (accessToken) {
      headers.authorization = `Bearer ${accessToken}`;
      // App-Tokens (`app_id|app_secret`) brauchen keinen Proof.
      if (this.options.appSecret && !accessToken.includes('|')) {
        url.searchParams.set(
          'appsecret_proof',
          appSecretProof(accessToken, this.options.appSecret),
        );
      }
    }

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.send<T>(method, url, headers);
      } catch (error) {
        const delay = this.retryDelaysMs[attempt];
        if (!(error instanceof GraphApiError) || !isRetryable(error) || delay === undefined) {
          throw error;
        }
        await sleep(delay);
      }
    }
  }

  private async send<T>(method: string, url: URL, headers: Record<string, string>): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Zeitüberschreitung'
          : 'Netzwerkfehler';
      throw new GraphApiError(
        `${reason}: ${error instanceof Error ? error.message : String(error)}`,
        0,
      );
    }

    const body = (await response.json().catch(() => ({}))) as T & GraphErrorBody;

    if (!response.ok || body.error) {
      const graphError = body.error ?? {};
      throw new GraphApiError(
        graphError.message ?? `HTTP ${response.status}`,
        response.status,
        graphError.code,
        graphError.error_subcode,
        graphError.is_transient ?? false,
        graphError.fbtrace_id,
      );
    }

    return body;
  }
}

/** HMAC-SHA256 des Tokens mit dem App Secret, wie von Meta für `appsecret_proof` verlangt. */
export function appSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken).digest('hex');
}

function isRetryable(error: GraphApiError): boolean {
  // Code 1/2: „unknown/temporary“ laut Meta; 5xx: Meta-seitiger Fehler; 0: Netzwerk.
  return (
    error.isNetworkError ||
    error.isTransient ||
    error.status >= 500 ||
    error.code === 1 ||
    error.code === 2
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
