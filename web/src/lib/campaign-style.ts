/**
 * Farben je Kampagne. Vollständige Klassennamen (statt zusammengesetzter Strings),
 * damit Tailwind sie beim Build findet.
 */
export interface CampaignStyle {
  dot: string;
  badge: string;
  ring: string;
  bar: string;
}

const PALETTE: CampaignStyle[] = [
  {
    dot: 'bg-indigo-500',
    badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/15',
    ring: 'ring-indigo-500',
    bar: 'bg-indigo-500',
  },
  {
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
    ring: 'ring-emerald-500',
    bar: 'bg-emerald-500',
  },
  {
    dot: 'bg-sky-500',
    badge: 'bg-sky-50 text-sky-700 ring-sky-600/15',
    ring: 'ring-sky-500',
    bar: 'bg-sky-500',
  },
  {
    dot: 'bg-fuchsia-500',
    badge: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/15',
    ring: 'ring-fuchsia-500',
    bar: 'bg-fuchsia-500',
  },
];

export const UNASSIGNED_STYLE: CampaignStyle = {
  dot: 'bg-amber-500',
  badge: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  ring: 'ring-amber-500',
  bar: 'bg-amber-500',
};

export const ALL_STYLE: CampaignStyle = {
  dot: 'bg-slate-400',
  badge: 'bg-slate-100 text-slate-700 ring-slate-500/15',
  ring: 'ring-slate-900',
  bar: 'bg-slate-900',
};

export function campaignStyle(campaignKey: string | null, campaignKeys: string[]): CampaignStyle {
  if (campaignKey === null) return UNASSIGNED_STYLE;
  const index = campaignKeys.indexOf(campaignKey);
  return PALETTE[(index >= 0 ? index : 0) % PALETTE.length]!;
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
