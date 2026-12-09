import type { CampaignFilter, Overview } from '../lib/api';
import {
  ALL_STYLE,
  campaignStyle,
  cn,
  UNASSIGNED_STYLE,
  type CampaignStyle,
} from '../lib/campaign-style';
import { UNASSIGNED_REASONS } from '../lib/format';

/**
 * Kennzahlen-Karten. Sie sind zugleich der Filter: Ein Klick zeigt nur die Leads dieser
 * Kampagne, ein zweiter Klick hebt den Filter wieder auf.
 */
export function StatCards({
  overview,
  filter,
  onFilter,
}: {
  overview: Overview;
  filter: CampaignFilter;
  onFilter: (filter: CampaignFilter) => void;
}) {
  const keys = overview.campaigns.map((campaign) => campaign.key);
  const reasons = Object.entries(overview.unassignedByReason)
    .filter(([, count]) => count > 0)
    .map(
      ([reason, count]) =>
        `${count}× ${UNASSIGNED_REASONS[reason as keyof typeof UNASSIGNED_REASONS].label}`,
    );

  const toggle = (value: CampaignFilter) => onFilter(filter === value ? 'all' : value);

  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-3 sm:gap-4',
        overview.campaigns.length <= 2 ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-4',
      )}
    >
      <StatCard
        label="Alle Leads"
        value={overview.totals.all}
        detail={
          overview.totals.last24h > 0
            ? `+${overview.totals.last24h} in 24 Std.`
            : 'keine neuen in 24 Std.'
        }
        detailClassName={overview.totals.last24h > 0 ? 'text-emerald-600' : undefined}
        style={ALL_STYLE}
        active={filter === 'all'}
        onClick={() => onFilter('all')}
        share={overview.totals.all ? 1 : 0}
      />
      {overview.campaigns.map((campaign) => (
        <StatCard
          key={campaign.key}
          label={campaign.name}
          value={campaign.count}
          detail={campaign.forms.map((form) => form.name).join(', ')}
          style={campaignStyle(campaign.key, keys)}
          active={filter === campaign.key}
          onClick={() => toggle(campaign.key)}
          share={overview.totals.all ? campaign.count / overview.totals.all : 0}
        />
      ))}
      <StatCard
        label="Nicht zugeordnet"
        value={overview.totals.unassigned}
        detail={reasons.length ? reasons.join(' · ') : 'alles zugeordnet'}
        style={UNASSIGNED_STYLE}
        active={filter === 'unassigned'}
        onClick={() => toggle('unassigned')}
        share={overview.totals.all ? overview.totals.unassigned / overview.totals.all : 0}
      />
    </div>
  );
}

function StatCard({
  label,
  value,
  detail,
  detailClassName,
  style,
  active,
  onClick,
  share,
}: {
  label: string;
  value: number;
  detail: string;
  detailClassName?: string | undefined;
  style: CampaignStyle;
  active: boolean;
  onClick: () => void;
  share?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'group relative flex min-w-0 flex-col rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition sm:p-5',
        active
          ? cn('ring-2', style.ring)
          : 'ring-slate-200/80 hover:shadow-md hover:ring-slate-300',
      )}
    >
      {/* Auf dem Handy darf der Name zweizeilig sein; die feste Höhe hält die Zahlen auf einer Linie. */}
      <span className="flex min-h-[2lh] items-start gap-2 text-sm font-medium text-slate-600 sm:min-h-0">
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', style.dot)} aria-hidden />
        <span className="line-clamp-2 sm:line-clamp-1" title={label}>
          {label}
        </span>
      </span>
      <span className="mt-2 text-3xl sm:mt-3 font-semibold tracking-tight text-slate-900 tabular-nums">
        {value.toLocaleString('de-DE')}
      </span>
      <span className={cn('mt-1 truncate text-xs text-slate-500', detailClassName)} title={detail}>
        {detail}
      </span>
      {share !== undefined && (
        <span className="mt-4 block h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <span
            className={cn('block h-full rounded-full transition-[width] duration-500', style.bar)}
            style={{ width: `${Math.round(share * 100)}%` }}
          />
        </span>
      )}
    </button>
  );
}
