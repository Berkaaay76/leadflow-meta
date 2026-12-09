/** Typen und Aufrufe der leadflow-API (siehe README → API). */

export type FetchStatus = 'pending' | 'fetched' | 'failed';
export type UnassignedReason = 'foreign_page' | 'unknown_form' | 'not_configured';

export interface LeadField {
  name: string;
  values: string[];
}

export interface Lead {
  id: number;
  leadgenId: string;
  pageId: string;
  formId: string;
  adId: string | null;
  campaignKey: string | null;
  campaignName: string | null;
  formName: string | null;
  unassignedReason: UnassignedReason | null;
  fetchStatus: FetchStatus;
  fetchErrorCode: string | null;
  fetchErrorMessage: string | null;
  fetchAttempts: number;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  fieldData: LeadField[];
  metaCreatedAt: string | null;
  receivedAt: string;
  updatedAt: string;
}

export interface CampaignSummary {
  key: string;
  name: string;
  forms: Array<{ id: string; name: string }>;
  count: number;
}

export interface ActivityDay {
  /** YYYY-MM-DD in der Zeitzone des Browsers */
  date: string;
  /** Anzahl je Kampagnen-Key bzw. `unassigned` */
  counts: Record<string, number>;
  total: number;
}

export interface Overview {
  page: { id: string; name: string | null } | null;
  campaigns: CampaignSummary[];
  totals: { all: number; last24h: number; unassigned: number; failed: number; pending: number };
  unassignedByReason: Record<UnassignedReason, number>;
  activity: { days: ActivityDay[]; current: number; previous: number };
  graphApiVersion: string;
}

export interface LeadQuery {
  campaign: CampaignFilter;
  status: FetchStatus | 'all';
  q: string;
  limit: number;
  offset: number;
}

export type CheckState = 'ok' | 'warning' | 'error' | 'skipped';

export interface StatusCheck {
  id: string;
  state: CheckState;
  title: string;
  message: string;
  hint?: string;
}

export interface MetaStatus {
  state: Exclude<CheckState, 'skipped'>;
  checkedAt: string;
  page: { id: string; name: string | null } | null;
  checks: StatusCheck[];
}

/** Kampagnen-Key, `unassigned` oder `all` */
export type CampaignFilter = string;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { headers: { accept: 'application/json' }, ...init });
  const body = (await response.json().catch(() => null)) as (T & { message?: string }) | null;

  if (!response.ok || body === null) {
    throw new ApiError(
      body?.message ?? `Anfrage fehlgeschlagen (HTTP ${response.status})`,
      response.status,
    );
  }
  return body;
}

export const api = {
  overview: (days: number) => {
    const tz = -new Date().getTimezoneOffset();
    return request<Overview>(`/api/overview?days=${days}&tz=${tz}`);
  },

  leads: (query: Partial<LeadQuery>) => {
    const params = new URLSearchParams({
      limit: String(query.limit ?? 50),
      offset: String(query.offset ?? 0),
    });
    if (query.campaign && query.campaign !== 'all') params.set('campaign', query.campaign);
    if (query.status && query.status !== 'all') params.set('status', query.status);
    if (query.q?.trim()) params.set('q', query.q.trim());
    return request<{ items: Lead[]; total: number }>(`/api/leads?${params}`);
  },

  lead: (id: number) => request<Lead>(`/api/leads/${id}`),

  refetch: (id: number) => request<Lead>(`/api/leads/${id}/refetch`, { method: 'POST' }),

  refetchFailed: () =>
    request<{ retried: number; fetched: number; failed: number }>('/api/leads/refetch-failed', {
      method: 'POST',
    }),

  metaStatus: (refresh = false) =>
    request<MetaStatus>(`/api/meta/status${refresh ? '?refresh=true' : ''}`),

  subscribe: () => request<MetaStatus>('/api/meta/subscribe', { method: 'POST' }),
};
