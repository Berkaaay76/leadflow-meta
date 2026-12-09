import type { UnassignedReason } from './api';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const timeFormat = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const shortDateFormat = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
const fullFormat = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const dayLongFormat = new Intl.DateTimeFormat('de-DE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const dayShortFormat = new Intl.DateTimeFormat('de-DE', {
  day: 'numeric',
  month: 'numeric',
  timeZone: 'UTC',
});
const numberFormat = new Intl.NumberFormat('de-DE');
const percentFormat = new Intl.NumberFormat('de-DE', {
  style: 'percent',
  maximumFractionDigits: 0,
});

/** „gerade eben“, „vor 5 Min.“, „vor 3 Std.“, „gestern, 14:05“, „7. Dez., 09:30“ */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const diff = now.getTime() - date.getTime();

  if (diff < MINUTE) return 'gerade eben';
  if (diff < HOUR) return `vor ${Math.floor(diff / MINUTE)} Min.`;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (date >= startOfToday) return `vor ${Math.floor(diff / HOUR)} Std.`;

  const startOfYesterday = new Date(startOfToday.getTime() - 24 * HOUR);
  if (date >= startOfYesterday) return `gestern, ${timeFormat.format(date)}`;

  return `${shortDateFormat.format(date)}, ${timeFormat.format(date)}`;
}

export function formatDateTime(iso: string): string {
  return `${fullFormat.format(new Date(iso))} Uhr`;
}

/** Tagesangaben aus dem Tagesverlauf (YYYY-MM-DD, bereits in lokaler Zeit) */
export function formatDayLong(date: string): string {
  return dayLongFormat.format(new Date(`${date}T00:00:00Z`));
}

export function formatDayShort(date: string): string {
  return dayShortFormat.format(new Date(`${date}T00:00:00Z`));
}

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

export function formatPercent(ratio: number): string {
  return percentFormat.format(ratio);
}

/** Veränderung gegenüber dem Vorzeitraum, z. B. „+25 %“ – `null`, wenn es keinen Vergleich gibt */
export function formatChange(
  current: number,
  previous: number,
): { label: string; trend: 'up' | 'down' | 'flat' } | null {
  if (previous === 0) return current === 0 ? null : { label: 'neu', trend: 'up' };
  const change = (current - previous) / previous;
  if (change === 0) return { label: '±0 %', trend: 'flat' };
  return {
    label: `${change > 0 ? '+' : '−'}${percentFormat.format(Math.abs(change))}`,
    trend: change > 0 ? 'up' : 'down',
  };
}

const FIELD_LABELS: Record<string, string> = {
  full_name: 'Vollständiger Name',
  first_name: 'Vorname',
  last_name: 'Nachname',
  email: 'E-Mail',
  phone_number: 'Telefon',
  phone: 'Telefon',
  city: 'Stadt',
  zip_code: 'PLZ',
  post_code: 'PLZ',
  street_address: 'Adresse',
  country: 'Land',
  company_name: 'Unternehmen',
  job_title: 'Position',
  date_of_birth: 'Geburtsdatum',
};

/** Feldnamen aus Meta lesbar machen: `wofür_interessierst_du_dich?` → „Wofür interessierst du dich?“ */
export function fieldLabel(name: string): string {
  const known = FIELD_LABELS[name];
  if (known) return known;
  const text = name.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Multiple-Choice-Antworten kommen als Schlüssel (`social_media`) – lesbar machen */
export function answerLabel(value: string): string {
  if (!/^[a-z0-9_]+$/.test(value)) return value;
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Felder, die bereits im Kontaktbereich stehen */
export const CONTACT_FIELDS = new Set([
  'full_name',
  'first_name',
  'last_name',
  'email',
  'phone_number',
  'phone',
]);

export function initials(name: string | null): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

export const UNASSIGNED_REASONS: Record<UnassignedReason, { label: string; explanation: string }> =
  {
    foreign_page: {
      label: 'Fremde Seite',
      explanation:
        'Der Lead stammt von einer Facebook-Seite, die nicht in der Kampagnen-Konfiguration hinterlegt ist. Er wird deshalb bewusst keiner Kampagne zugeordnet.',
    },
    unknown_form: {
      label: 'Unbekanntes Formular',
      explanation:
        'Das Formular ist keiner Kampagne zugeordnet – etwa ein neues oder dupliziertes Formular. Formular-ID in config/campaigns.json ergänzen, damit künftige Leads zugeordnet werden.',
    },
    not_configured: {
      label: 'Keine Konfiguration',
      explanation:
        'Es ist keine Kampagnen-Konfiguration (config/campaigns.json) vorhanden. Bis sie angelegt ist, werden alle Leads als „nicht zugeordnet“ markiert.',
    },
  };

export function pluralize(count: number, singular: string, plural: string): string {
  return `${numberFormat.format(count)} ${count === 1 ? singular : plural}`;
}
