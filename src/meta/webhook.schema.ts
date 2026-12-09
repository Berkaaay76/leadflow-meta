import { z } from 'zod';

/** Meta liefert IDs in der Regel als String; zur Sicherheit werden auch Zahlen akzeptiert. */
const metaId = z.union([z.string().min(1), z.number().int()]).transform(String);

/**
 * Hülle jeder Webhook-Meldung von Meta:
 * `{ "object": "page", "entry": [ { "id", "time", "changes": [ { "field", "value" } ] } ] }`
 * Eine Meldung kann mehrere Einträge und Änderungen bündeln.
 */
export const webhookEnvelopeSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      id: metaId.optional(),
      time: z.number().optional(),
      changes: z.array(z.object({ field: z.string(), value: z.unknown() })).default([]),
    }),
  ),
});

/**
 * Inhalt einer `leadgen`-Änderung. Enthält **keine** Formulardaten, nur IDs –
 * den eigentlichen Lead holt der Dienst anschließend per Graph API.
 */
export const leadgenValueSchema = z.object({
  leadgen_id: metaId,
  page_id: metaId,
  form_id: metaId,
  ad_id: metaId.optional(),
  adgroup_id: metaId.optional(),
  created_time: z.number().int().optional(),
});

export type LeadgenValue = z.infer<typeof leadgenValueSchema>;

export interface LeadgenNotification {
  leadgenId: string;
  pageId: string;
  formId: string;
  adId: string | null;
  adgroupId: string | null;
  /** Unix-Zeitstempel in Sekunden, wie von Meta geliefert. */
  createdTime: number | null;
}

export function toNotification(value: LeadgenValue): LeadgenNotification {
  return {
    leadgenId: value.leadgen_id,
    pageId: value.page_id,
    formId: value.form_id,
    adId: value.ad_id ?? null,
    adgroupId: value.adgroup_id ?? null,
    createdTime: value.created_time ?? null,
  };
}
