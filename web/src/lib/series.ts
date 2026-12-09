/**
 * Farben je Kampagne. Die Reihenfolge ist fest (erste Kampagne = Slot 1 …) und mit dem
 * Palette-Validator für Hell und Dunkel auf Farbfehlsichtigkeit geprüft. „Nicht zugeordnet“
 * hat eine eigene Farbe, die zur Warnfarbe im restlichen Dashboard passt.
 *
 * Vollständige Klassennamen statt zusammengesetzter Strings, damit Tailwind sie findet.
 */
export interface Series {
  key: string;
  label: string;
  /** CSS-Farbe für SVG-Diagramme */
  color: string;
  /** Tailwind-Klasse für Punkte und Balken */
  dot: string;
}

const SLOTS = [
  { color: 'var(--series-1)', dot: 'bg-series-1' },
  { color: 'var(--series-2)', dot: 'bg-series-2' },
  { color: 'var(--series-3)', dot: 'bg-series-3' },
  { color: 'var(--series-4)', dot: 'bg-series-4' },
];

export const UNASSIGNED_KEY = 'unassigned';

export const UNASSIGNED_SERIES: Series = {
  key: UNASSIGNED_KEY,
  label: 'Nicht zugeordnet',
  color: 'var(--series-u)',
  dot: 'bg-series-u',
};

export function buildSeries(campaigns: Array<{ key: string; name: string }>): Series[] {
  return [
    ...campaigns.map((campaign, index) => ({
      key: campaign.key,
      label: campaign.name,
      ...SLOTS[Math.min(index, SLOTS.length - 1)]!,
    })),
    UNASSIGNED_SERIES,
  ];
}

export function seriesFor(campaignKey: string | null, series: Series[]): Series {
  return series.find((entry) => entry.key === (campaignKey ?? UNASSIGNED_KEY)) ?? UNASSIGNED_SERIES;
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
