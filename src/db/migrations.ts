/**
 * Datenbank-Migrationen. Jede Migration läuft genau einmal; der Stand wird in
 * `PRAGMA user_version` gespeichert. Neue Migrationen nur anhängen, nie ändern.
 */
export const migrations: readonly string[] = [
  // 1 – Leads und Webhook-Protokoll
  `
  CREATE TABLE leads (
    id                  INTEGER PRIMARY KEY,
    leadgen_id          TEXT    NOT NULL UNIQUE,           -- Meta-Lead-ID, schützt vor Dubletten
    page_id             TEXT    NOT NULL,
    form_id             TEXT    NOT NULL,
    ad_id               TEXT,
    adgroup_id          TEXT,

    campaign_key        TEXT,                              -- NULL = nicht zugeordnet
    campaign_name       TEXT,
    form_name           TEXT,
    unassigned_reason   TEXT CHECK (unassigned_reason IN ('foreign_page', 'unknown_form', 'not_configured')),

    fetch_status        TEXT    NOT NULL DEFAULT 'pending'
                        CHECK (fetch_status IN ('pending', 'fetched', 'failed')),
    fetch_error_code    TEXT,
    fetch_error_message TEXT,
    fetch_attempts      INTEGER NOT NULL DEFAULT 0,

    full_name           TEXT,
    email               TEXT,
    phone               TEXT,
    field_data          TEXT,                              -- alle Formularfelder als JSON

    meta_created_at     TEXT,                              -- Zeitpunkt laut Meta (ISO 8601)
    received_at         TEXT    NOT NULL,                  -- Eingang des Webhooks (ISO 8601)
    updated_at          TEXT    NOT NULL,

    CHECK ((campaign_key IS NULL) = (unassigned_reason IS NOT NULL))
  );

  CREATE INDEX leads_received_at_idx ON leads (received_at DESC);
  CREATE INDEX leads_campaign_key_idx ON leads (campaign_key);

  CREATE TABLE webhook_events (
    id           INTEGER PRIMARY KEY,
    received_at  TEXT NOT NULL,
    leadgen_id   TEXT NOT NULL,
    page_id      TEXT NOT NULL,
    form_id      TEXT NOT NULL,
    outcome      TEXT NOT NULL CHECK (outcome IN ('created', 'duplicate')),
    payload      TEXT NOT NULL
  );

  CREATE INDEX webhook_events_leadgen_id_idx ON webhook_events (leadgen_id);
  `,
];
