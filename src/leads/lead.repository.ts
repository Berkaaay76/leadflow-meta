import type { Db } from '../db/database.js';
import type { LeadFetchErrorCode, MetaLeadField } from '../meta/lead-fetcher.js';
import type { UnassignedReason } from './campaign-resolver.js';
import type { LeadContact } from './lead-fields.js';

export type FetchStatus = 'pending' | 'fetched' | 'failed';

export interface Lead {
  id: number;
  leadgenId: string;
  pageId: string;
  formId: string;
  adId: string | null;
  adgroupId: string | null;
  campaignKey: string | null;
  campaignName: string | null;
  formName: string | null;
  unassignedReason: UnassignedReason | null;
  fetchStatus: FetchStatus;
  fetchErrorCode: LeadFetchErrorCode | null;
  fetchErrorMessage: string | null;
  fetchAttempts: number;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  fieldData: MetaLeadField[];
  metaCreatedAt: string | null;
  receivedAt: string;
  updatedAt: string;
}

export interface NewLead {
  leadgenId: string;
  pageId: string;
  formId: string;
  adId: string | null;
  adgroupId: string | null;
  campaignKey: string | null;
  campaignName: string | null;
  formName: string | null;
  unassignedReason: UnassignedReason | null;
  metaCreatedAt: string | null;
  receivedAt: string;
}

export interface LeadFilter {
  /** Kampagnen-Key oder `unassigned` für nicht zugeordnete Leads */
  campaign?: string;
  status?: FetchStatus;
  /** Suche in Name, E-Mail und Telefon */
  search?: string;
  limit: number;
  offset: number;
}

/** Leads pro Tag (in der Zeitzone des Dashboards), aufgeteilt nach Kampagne bzw. `unassigned`. */
export interface DailyActivity {
  days: Array<{ date: string; counts: Record<string, number>; total: number }>;
  /** Summe im gewählten Zeitraum und im gleich langen Zeitraum davor */
  current: number;
  previous: number;
}

export interface LeadCounts {
  total: number;
  last24h: number;
  unassigned: number;
  failed: number;
  pending: number;
  byCampaign: Record<string, number>;
  unassignedByReason: Record<UnassignedReason, number>;
}

interface LeadRow {
  id: number;
  leadgen_id: string;
  page_id: string;
  form_id: string;
  ad_id: string | null;
  adgroup_id: string | null;
  campaign_key: string | null;
  campaign_name: string | null;
  form_name: string | null;
  unassigned_reason: UnassignedReason | null;
  fetch_status: FetchStatus;
  fetch_error_code: LeadFetchErrorCode | null;
  fetch_error_message: string | null;
  fetch_attempts: number;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  field_data: string | null;
  meta_created_at: string | null;
  received_at: string;
  updated_at: string;
}

/** Datenzugriff für Leads. Enthält nur SQL, keine Fachlogik. */
export class LeadRepository {
  constructor(private readonly db: Db) {}

  /**
   * Legt einen Lead an – oder tut nichts, wenn die `leadgen_id` schon existiert.
   * Der UNIQUE-Index macht das auch bei gleichzeitig eintreffenden Meldungen sicher:
   * Es gibt keine Lücke zwischen „prüfen“ und „einfügen“.
   */
  insertIfNew(lead: NewLead): { created: boolean; lead: Lead } {
    const row = this.db
      .prepare<NewLead, LeadRow>(
        `INSERT INTO leads (
           leadgen_id, page_id, form_id, ad_id, adgroup_id,
           campaign_key, campaign_name, form_name, unassigned_reason,
           meta_created_at, received_at, updated_at
         ) VALUES (
           @leadgenId, @pageId, @formId, @adId, @adgroupId,
           @campaignKey, @campaignName, @formName, @unassignedReason,
           @metaCreatedAt, @receivedAt, @receivedAt
         )
         ON CONFLICT (leadgen_id) DO NOTHING
         RETURNING *`,
      )
      .get(lead);

    if (row) return { created: true, lead: toLead(row) };

    const existing = this.findByLeadgenId(lead.leadgenId);
    if (!existing) throw new Error(`Lead ${lead.leadgenId} weder angelegt noch gefunden`);
    return { created: false, lead: existing };
  }

  recordWebhookEvent(event: {
    receivedAt: string;
    leadgenId: string;
    pageId: string;
    formId: string;
    outcome: 'created' | 'duplicate';
    payload: unknown;
  }): void {
    this.db
      .prepare(
        `INSERT INTO webhook_events (received_at, leadgen_id, page_id, form_id, outcome, payload)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.receivedAt,
        event.leadgenId,
        event.pageId,
        event.formId,
        event.outcome,
        JSON.stringify(event.payload),
      );
  }

  markFetched(
    id: number,
    data: LeadContact & { fieldData: MetaLeadField[]; metaCreatedAt: string | null },
    now: string,
  ): void {
    this.db
      .prepare(
        `UPDATE leads SET
           fetch_status = 'fetched', fetch_error_code = NULL, fetch_error_message = NULL,
           fetch_attempts = fetch_attempts + 1,
           full_name = ?, email = ?, phone = ?, field_data = ?,
           meta_created_at = COALESCE(?, meta_created_at),
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        data.fullName,
        data.email,
        data.phone,
        JSON.stringify(data.fieldData),
        data.metaCreatedAt,
        now,
        id,
      );
  }

  markFetchFailed(
    id: number,
    error: { code: LeadFetchErrorCode; message: string },
    now: string,
  ): void {
    this.db
      .prepare(
        `UPDATE leads SET
           fetch_status = 'failed', fetch_error_code = ?, fetch_error_message = ?,
           fetch_attempts = fetch_attempts + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(error.code, error.message, now, id);
  }

  findById(id: number): Lead | null {
    const row = this.db.prepare<[number], LeadRow>('SELECT * FROM leads WHERE id = ?').get(id);
    return row ? toLead(row) : null;
  }

  findByLeadgenId(leadgenId: string): Lead | null {
    const row = this.db
      .prepare<[string], LeadRow>('SELECT * FROM leads WHERE leadgen_id = ?')
      .get(leadgenId);
    return row ? toLead(row) : null;
  }

  list(filter: LeadFilter): { items: Lead[]; total: number } {
    const conditions: string[] = [];
    const params: Record<string, string | number> = {};

    if (filter.campaign === 'unassigned') {
      conditions.push('campaign_key IS NULL');
    } else if (filter.campaign) {
      conditions.push('campaign_key = @campaign');
      params.campaign = filter.campaign;
    }
    if (filter.status) {
      conditions.push('fetch_status = @status');
      params.status = filter.status;
    }
    if (filter.search?.trim()) {
      conditions.push(
        "(full_name LIKE @search ESCAPE '\\' OR email LIKE @search ESCAPE '\\' OR phone LIKE @search ESCAPE '\\')",
      );
      // %, _ und \ aus der Eingabe wörtlich nehmen, nicht als Platzhalter.
      params.search = `%${filter.search.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const total =
      this.db
        .prepare<Record<string, string | number>, { n: number }>(
          `SELECT COUNT(*) AS n FROM leads ${where}`,
        )
        .get(params)?.n ?? 0;
    const rows = this.db
      .prepare<Record<string, string | number>, LeadRow>(
        `SELECT * FROM leads ${where} ORDER BY received_at DESC, id DESC LIMIT @limit OFFSET @offset`,
      )
      .all({ ...params, limit: filter.limit, offset: filter.offset });

    return { items: rows.map(toLead), total };
  }

  /**
   * Tagesverlauf der letzten `days` Tage inklusive heute. `tzOffsetMinutes` verschiebt die
   * Tagesgrenzen in die Zeitzone des Betrachters (Berlin: +60 bzw. +120 im Sommer).
   */
  activity(now: Date, days: number, tzOffsetMinutes: number): DailyActivity {
    const shift = tzOffsetMinutes * 60_000;
    const localToday = new Date(now.getTime() + shift);
    localToday.setUTCHours(0, 0, 0, 0);
    const start = new Date(localToday.getTime() - (days - 1) * 86_400_000 - shift);
    const previousStart = new Date(start.getTime() - days * 86_400_000);
    const modifier = `${tzOffsetMinutes >= 0 ? '+' : '-'}${Math.abs(tzOffsetMinutes)} minutes`;

    const rows = this.db
      .prepare<[string, string], { day: string; key: string; n: number }>(
        `SELECT date(received_at, ?) AS day,
                COALESCE(campaign_key, 'unassigned') AS key,
                COUNT(*) AS n
           FROM leads
          WHERE received_at >= ?
          GROUP BY day, key`,
      )
      .all(modifier, start.toISOString());

    const result: DailyActivity['days'] = [];
    for (let i = 0; i < days; i++) {
      const date = new Date(localToday.getTime() - (days - 1 - i) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      result.push({ date, counts: {}, total: 0 });
    }
    const byDate = new Map(result.map((day) => [day.date, day]));
    for (const row of rows) {
      const day = byDate.get(row.day);
      if (!day) continue;
      day.counts[row.key] = (day.counts[row.key] ?? 0) + row.n;
      day.total += row.n;
    }

    const previous =
      this.db
        .prepare<[string, string], { n: number }>(
          'SELECT COUNT(*) AS n FROM leads WHERE received_at >= ? AND received_at < ?',
        )
        .get(previousStart.toISOString(), start.toISOString())?.n ?? 0;

    return {
      days: result,
      current: result.reduce((sum, day) => sum + day.total, 0),
      previous,
    };
  }

  counts(now: Date): LeadCounts {
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const totals = this.db
      .prepare<
        [string],
        { total: number; last24h: number; unassigned: number; failed: number; pending: number }
      >(
        `SELECT
           COUNT(*)                                            AS total,
           COUNT(*) FILTER (WHERE received_at >= ?)            AS last24h,
           COUNT(*) FILTER (WHERE campaign_key IS NULL)        AS unassigned,
           COUNT(*) FILTER (WHERE fetch_status = 'failed')     AS failed,
           COUNT(*) FILTER (WHERE fetch_status = 'pending')    AS pending
         FROM leads`,
      )
      .get(since) ?? { total: 0, last24h: 0, unassigned: 0, failed: 0, pending: 0 };

    const byCampaign = Object.fromEntries(
      this.db
        .prepare<[], { key: string; n: number }>(
          'SELECT campaign_key AS key, COUNT(*) AS n FROM leads WHERE campaign_key IS NOT NULL GROUP BY campaign_key',
        )
        .all()
        .map((row) => [row.key, row.n]),
    );

    const unassignedByReason: Record<UnassignedReason, number> = {
      foreign_page: 0,
      unknown_form: 0,
      not_configured: 0,
    };
    for (const row of this.db
      .prepare<[], { reason: UnassignedReason; n: number }>(
        'SELECT unassigned_reason AS reason, COUNT(*) AS n FROM leads WHERE campaign_key IS NULL GROUP BY unassigned_reason',
      )
      .all()) {
      unassignedByReason[row.reason] = row.n;
    }

    return { ...totals, byCampaign, unassignedByReason };
  }

  findIdsByFetchStatus(status: FetchStatus): number[] {
    return this.db
      .prepare<[FetchStatus], { id: number }>(
        'SELECT id FROM leads WHERE fetch_status = ? ORDER BY id',
      )
      .all(status)
      .map((row) => row.id);
  }

  count(): number {
    return this.db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM leads').get()?.n ?? 0;
  }

  countWebhookEvents(leadgenId: string): Record<'created' | 'duplicate', number> {
    const rows = this.db
      .prepare<[string], { outcome: 'created' | 'duplicate'; n: number }>(
        'SELECT outcome, COUNT(*) AS n FROM webhook_events WHERE leadgen_id = ? GROUP BY outcome',
      )
      .all(leadgenId);
    return {
      created: rows.find((row) => row.outcome === 'created')?.n ?? 0,
      duplicate: rows.find((row) => row.outcome === 'duplicate')?.n ?? 0,
    };
  }

  /** Führt mehrere Schreibvorgänge atomar aus. */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }
}

function toLead(row: LeadRow): Lead {
  return {
    id: row.id,
    leadgenId: row.leadgen_id,
    pageId: row.page_id,
    formId: row.form_id,
    adId: row.ad_id,
    adgroupId: row.adgroup_id,
    campaignKey: row.campaign_key,
    campaignName: row.campaign_name,
    formName: row.form_name,
    unassignedReason: row.unassigned_reason,
    fetchStatus: row.fetch_status,
    fetchErrorCode: row.fetch_error_code,
    fetchErrorMessage: row.fetch_error_message,
    fetchAttempts: row.fetch_attempts,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    fieldData: row.field_data ? (JSON.parse(row.field_data) as MetaLeadField[]) : [],
    metaCreatedAt: row.meta_created_at,
    receivedAt: row.received_at,
    updatedAt: row.updated_at,
  };
}
