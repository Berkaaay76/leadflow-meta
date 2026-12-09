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

export interface Overview {
  page: { id: string; name: string | null } | null;
  campaigns: CampaignSummary[];
  totals: { all: number; last24h: number; unassigned: number; failed: number; pending: number };
  unassignedByReason: Record<UnassignedReason, number>;
  graphApiVersion: string;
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
  overview: () => request<Overview>('/api/overview'),

  leads: (filter: { campaign: CampaignFilter; q: string }) => {
    const params = new URLSearchParams({ limit: '200' });
    if (filter.campaign !== 'all') params.set('campaign', filter.campaign);
    if (filter.q.trim()) params.set('q', filter.q.trim());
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
