import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  Inbox,
  PlugZap,
  Send,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { ActivityChart } from '../components/ActivityChart';
import { Alerts } from '../components/Alerts';
import { LeadTable } from '../components/LeadTable';
import { Button, Card, CardHeader, Dot, PageHeader, Skeleton } from '../components/ui';
import { api, type Lead, type Overview } from '../lib/api';
import { useDashboard } from '../lib/dashboard-context';
import {
  formatChange,
  formatNumber,
  formatPercent,
  pluralize,
  UNASSIGNED_REASONS,
} from '../lib/format';
import { navigate } from '../lib/hooks';
import { cn, UNASSIGNED_SERIES } from '../lib/series';

const RANGES = [7, 14, 30];
const TESTING_TOOL_URL = 'https://developers.facebook.com/tools/lead-ads-testing';

export function OverviewPage() {
  const dashboard = useDashboard();
  const { overview, days, setDays, metaStatus } = dashboard;
  const pageName = overview?.page?.name ?? metaStatus?.page?.name;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Übersicht"
        description={
          pageName ? (
            <>
              Leads der Seite <span className="text-fg-2">„{pageName}“</span>, automatisch der
              richtigen Kampagne zugeordnet.
            </>
          ) : (
            'Leads aus Facebook- und Instagram-Lead-Formularen, automatisch der richtigen Kampagne zugeordnet.'
          )
        }
        actions={<RangeSwitch value={days} onChange={setDays} />}
      />

      <Alerts />

      {!overview ? (
        <KpiSkeleton />
      ) : (
        overview.totals.all > 0 && <Kpis overview={overview} days={days} />
      )}

      {overview && overview.totals.all === 0 ? (
        <Onboarding />
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Eingang pro Tag"
                description={`Letzte ${days} Tage, nach Kampagne`}
              />
              {overview ? (
                <ActivityChart days={overview.activity.days} series={dashboard.series} />
              ) : (
                <Skeleton className="mx-5 mb-5 h-56" />
              )}
            </Card>
            <CampaignBreakdown overview={overview} />
          </div>
          <RecentLeads />
        </>
      )}
    </div>
  );
}

function RangeSwitch({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Zeitraum"
      className="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-xs"
    >
      {RANGES.map((range) => (
        <button
          key={range}
          type="button"
          role="radio"
          aria-checked={value === range}
          onClick={() => onChange(range)}
          className={cn(
            'h-7 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
            value === range ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
          )}
        >
          {range} Tage
        </button>
      ))}
    </div>
  );
}

// --- Kennzahlen -----------------------------------------------------------------------

function Kpis({ overview, days }: { overview: Overview; days: number }) {
  const { totals, activity } = overview;
  const change = formatChange(activity.current, activity.previous);
  const assigned = totals.all - totals.unassigned;
  const fetched = totals.all - totals.failed - totals.pending;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <Kpi
        label={`Neue Leads (${days} T.)`}
        value={formatNumber(activity.current)}
        footer={
          change ? (
            <span className="inline-flex items-center gap-1">
              <Trend trend={change.trend} label={change.label} />
              <span className="text-faint">ggü. Vorzeitraum</span>
            </span>
          ) : (
            <span className="text-faint">Noch kein Vergleich möglich</span>
          )
        }
        sparkline={activity.days.map((day) => day.total)}
      />
      <Kpi
        label="Letzte 24 Std."
        value={formatNumber(totals.last24h)}
        footer={
          <span className="text-faint">{pluralize(totals.all, 'Lead', 'Leads')} insgesamt</span>
        }
      />
      <Kpi
        label="Zuordnungsquote"
        value={totals.all ? formatPercent(assigned / totals.all) : '–'}
        footer={
          totals.unassigned > 0 ? (
            <button
              type="button"
              onClick={() => navigate('/leads', 'kampagne=unassigned')}
              className="inline-flex items-center gap-1.5 text-amber-700 hover:underline dark:text-amber-400"
            >
              <Dot className={UNASSIGNED_SERIES.dot} />
              {formatNumber(totals.unassigned)} nicht zugeordnet
            </button>
          ) : (
            <span className="text-faint">Alle Leads zugeordnet</span>
          )
        }
        meter={totals.all ? assigned / totals.all : undefined}
      />
      <Kpi
        label="Abrufquote"
        value={totals.all ? formatPercent(fetched / totals.all) : '–'}
        footer={
          totals.failed > 0 ? (
            <button
              type="button"
              onClick={() => navigate('/leads', 'status=failed')}
              className="text-rose-700 hover:underline dark:text-rose-400"
            >
              {formatNumber(totals.failed)} fehlgeschlagen
            </button>
          ) : (
            <span className="text-faint">Keine Abruffehler</span>
          )
        }
        meter={totals.all ? fetched / totals.all : undefined}
      />
    </div>
  );
}

function Trend({ trend, label }: { trend: 'up' | 'down' | 'flat'; label: string }) {
  const Icon = trend === 'down' ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 font-medium',
        trend === 'up' && 'text-emerald-700 dark:text-emerald-400',
        trend === 'down' && 'text-rose-700 dark:text-rose-400',
        trend === 'flat' && 'text-muted',
      )}
    >
      {trend !== 'flat' && <Icon className="size-3.5" aria-hidden />}
      {label}
    </span>
  );
}

function Kpi({
  label,
  value,
  footer,
  sparkline,
  meter,
}: {
  label: string;
  value: string;
  footer: ReactNode;
  sparkline?: number[];
  meter?: number | undefined;
}) {
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      <p className="truncate text-[13px] font-medium text-muted">{label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="text-2xl font-semibold tracking-tight text-fg tabular-nums sm:text-[28px]">
          {value}
        </p>
        {sparkline?.some((value) => value > 0) && <Sparkline values={sparkline} />}
      </div>
      {meter !== undefined && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div
            className="h-full rounded-full bg-fg/80 transition-[width] duration-500"
            style={{ width: `${Math.round(meter * 100)}%` }}
          />
        </div>
      )}
      <div className="mt-auto pt-3 text-xs">{footer}</div>
    </Card>
  );
}

/** Mini-Verlauf ohne Achsen – nur die Form, die Zahl steht daneben. */
function Sparkline({ values }: { values: number[] }) {
  const width = 72;
  const height = 28;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map(
    (value, index) => [index * step, height - 2 - (value / max) * (height - 4)] as const,
  );
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ');
  return (
    <svg width={width} height={height} className="hidden shrink-0 sm:block" aria-hidden>
      <path d={`${line} L${width},${height} L0,${height} Z`} className="fill-accent/10" />
      <path
        d={line}
        fill="none"
        strokeWidth={1.5}
        className="stroke-accent"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function KpiSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        <Card key={index} className="space-y-3 p-5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-3 w-24" />
        </Card>
      ))}
    </div>
  );
}

// --- Kampagnen ------------------------------------------------------------------------

function CampaignBreakdown({ overview }: { overview: Overview | null }) {
  const { series } = useDashboard();
  if (!overview) {
    return (
      <Card className="space-y-4 p-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </Card>
    );
  }

  const total = Math.max(overview.totals.all, 1);
  const rows = [
    ...overview.campaigns.map((campaign) => ({
      key: campaign.key,
      name: campaign.name,
      detail: campaign.forms.map((form) => form.name).join(', '),
      count: campaign.count,
      dot: series.find((entry) => entry.key === campaign.key)?.dot ?? 'bg-faint',
    })),
    {
      key: 'unassigned',
      name: 'Nicht zugeordnet',
      detail:
        Object.entries(overview.unassignedByReason)
          .filter(([, count]) => count > 0)
          .map(
            ([reason, count]) =>
              `${count}× ${UNASSIGNED_REASONS[reason as keyof typeof UNASSIGNED_REASONS].label}`,
          )
          .join(' · ') || 'Alle Formulare sind einer Kampagne zugeordnet',
      count: overview.totals.unassigned,
      dot: UNASSIGNED_SERIES.dot,
    },
  ];

  return (
    <Card>
      <CardHeader title="Kampagnen" description="Alle Leads, nach Zuordnung" />
      <ul className="px-2 pb-2">
        {rows.map((row) => (
          <li key={row.key}>
            <button
              type="button"
              onClick={() => navigate('/leads', `kampagne=${row.key}`)}
              className="group w-full rounded-lg px-3 py-3 text-left transition-colors hover:bg-surface-2"
            >
              <div className="flex items-center gap-2.5">
                <Dot className={cn(row.dot, 'rounded-[3px]')} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                  {row.name}
                </span>
                <span className="text-[13px] font-semibold text-fg tabular-nums">
                  {formatNumber(row.count)}
                </span>
                <span className="w-10 text-right text-xs text-muted tabular-nums">
                  {formatPercent(row.count / total)}
                </span>
              </div>
              <div className="mt-2 ml-[18px] h-1 overflow-hidden rounded-full bg-surface-3">
                <div
                  className={cn('h-full rounded-full transition-[width] duration-500', row.dot)}
                  style={{ width: `${(row.count / total) * 100}%` }}
                />
              </div>
              <p className="mt-1.5 ml-[18px] truncate text-xs text-muted" title={row.detail}>
                {row.detail}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// --- Neueste Leads --------------------------------------------------------------------

function RecentLeads() {
  const { version, series, now, highlighted, openLead } = useDashboard();
  const [leads, setLeads] = useState<Lead[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .leads({ limit: 6 })
      .then((result) => !cancelled && setLeads(result.items))
      .catch(() => !cancelled && setLeads([]));
    return () => {
      cancelled = true;
    };
  }, [version]);

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Neueste Leads"
        description="Live aktualisiert, neueste zuerst"
        action={
          <Button size="sm" variant="ghost" onClick={() => navigate('/leads')}>
            Alle anzeigen
            <ArrowRight />
          </Button>
        }
      />
      {leads === null ? (
        <div className="space-y-2 px-5 pb-5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <div className="border-t border-line">
          <LeadTable
            leads={leads}
            series={series}
            now={now}
            highlighted={highlighted}
            onSelect={openLead}
            compact
          />
        </div>
      )}
    </Card>
  );
}

// --- Leerzustand ----------------------------------------------------------------------

function Onboarding() {
  const { metaStatus } = useDashboard();
  const metaReady = metaStatus?.state === 'ok' || metaStatus?.state === 'warning';

  const steps = [
    {
      icon: PlugZap,
      title: 'Meta verbinden',
      text: metaReady
        ? 'Die Anbindung ist eingerichtet – Meta kann Leads zustellen.'
        : 'Zugangsdaten, Webhook und Seiten-Abo prüfen.',
      done: metaReady,
      action: metaReady ? null : (
        <Button size="sm" onClick={() => navigate('/verbindung')}>
          Verbindung prüfen
        </Button>
      ),
    },
    {
      icon: Send,
      title: 'Test-Lead senden',
      text: 'Im Lead Ads Testing Tool ein Formular wählen und „Lead erstellen“ klicken.',
      done: false,
      action: (
        <a
          href={TESTING_TOOL_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium text-fg shadow-xs hover:bg-surface-2"
        >
          Testing Tool öffnen
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ),
    },
    {
      icon: Inbox,
      title: 'Lead erscheint hier',
      text: 'Innerhalb weniger Sekunden, ohne Neuladen – bereits der Kampagne zugeordnet.',
      done: false,
      action: null,
    },
  ];

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--accent)_8%,transparent),transparent_70%)] px-6 py-10 text-center sm:py-12">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-line bg-surface shadow-card">
          <Inbox className="size-6 text-fg-2" aria-hidden />
        </div>
        <h2 className="mt-5 text-lg font-semibold tracking-tight text-fg">Noch keine Leads</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Sobald jemand eines deiner Lead-Formulare ausfüllt, erscheint die Anfrage hier – in
          Echtzeit und bereits der richtigen Kampagne zugeordnet.
        </p>
      </div>
      <ol className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {steps.map((step, index) => (
          <li key={step.title} className="flex flex-col gap-3 p-5">
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full text-xs font-semibold',
                  step.done
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'border border-line bg-surface-2 text-muted',
                )}
              >
                {step.done ? '✓' : index + 1}
              </span>
              <step.icon className="size-4 text-faint" aria-hidden />
              <span className="text-[13px] font-semibold text-fg">{step.title}</span>
            </div>
            <p className="text-[13px] text-muted">{step.text}</p>
            {step.action && <div>{step.action}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
