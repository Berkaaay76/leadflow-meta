import { ChevronLeft, ChevronRight, Search, SearchX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Alerts } from '../components/Alerts';
import { LeadTable } from '../components/LeadTable';
import { Button, Card, Dot, IconButton, Kbd, PageHeader, Select, Skeleton } from '../components/ui';
import { api, type FetchStatus, type Lead } from '../lib/api';
import { useDashboard } from '../lib/dashboard-context';
import { formatNumber, pluralize } from '../lib/format';
import { useDebounced, useHotkey } from '../lib/hooks';
import { cn, UNASSIGNED_SERIES } from '../lib/series';

const PAGE_SIZE = 25;
const STATUS_OPTIONS: Array<{ value: FetchStatus | 'all'; label: string }> = [
  { value: 'all', label: 'Alle Status' },
  { value: 'fetched', label: 'Vollständig' },
  { value: 'pending', label: 'Wird abgerufen' },
  { value: 'failed', label: 'Fehlgeschlagen' },
];

/** Filter stehen in der URL – so lassen sich gefilterte Ansichten teilen und neu laden. */
function readFilters() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('status');
  return {
    campaign: params.get('kampagne') ?? 'all',
    status: (STATUS_OPTIONS.some((option) => option.value === status) ? status : 'all') as
      FetchStatus | 'all',
    q: params.get('q') ?? '',
  };
}

export function LeadsPage() {
  const { overview, series, version, now, highlighted, openLead } = useDashboard();
  const [initial] = useState(readFilters);
  const [campaign, setCampaign] = useState(initial.campaign);
  const [status, setStatus] = useState<FetchStatus | 'all'>(initial.status);
  const [search, setSearch] = useState(initial.q);
  const [offset, setOffset] = useState(0);
  const query = useDebounced(search, 250);
  const searchRef = useRef<HTMLInputElement>(null);

  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useHotkey('k', () => searchRef.current?.focus());

  // Filter in die URL schreiben (ohne neuen Verlaufseintrag)
  useEffect(() => {
    const params = new URLSearchParams();
    if (campaign !== 'all') params.set('kampagne', campaign);
    if (status !== 'all') params.set('status', status);
    if (query.trim()) params.set('q', query.trim());
    const search = params.toString();
    window.history.replaceState(null, '', `/leads${search ? `?${search}` : ''}`);
  }, [campaign, status, query]);

  useEffect(() => {
    let cancelled = false;
    api
      .leads({ campaign, status, q: query, limit: PAGE_SIZE, offset })
      .then((result) => {
        if (cancelled) return;
        setLeads(result.items);
        setTotal(result.total);
        setError(null);
      })
      .catch((reason: Error) => !cancelled && setError(reason.message));
    return () => {
      cancelled = true;
    };
  }, [campaign, status, query, offset, version]);

  const changeFilter = (apply: () => void) => {
    apply();
    setOffset(0);
  };
  const isFiltered = campaign !== 'all' || status !== 'all' || query.trim() !== '';
  const reset = () =>
    changeFilter(() => {
      setCampaign('all');
      setStatus('all');
      setSearch('');
    });

  const tabs = [
    { key: 'all', label: 'Alle', count: overview?.totals.all, dot: null },
    ...(overview?.campaigns ?? []).map((entry) => ({
      key: entry.key,
      label: entry.name,
      count: entry.count,
      dot: series.find((item) => item.key === entry.key)?.dot ?? null,
    })),
    {
      key: 'unassigned',
      label: 'Nicht zugeordnet',
      count: overview?.totals.unassigned,
      dot: UNASSIGNED_SERIES.dot,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads"
        description={
          overview
            ? `${pluralize(overview.totals.all, 'Lead', 'Leads')} insgesamt, neueste zuerst`
            : 'Wird geladen …'
        }
      />

      <Alerts />

      <Card className="overflow-hidden">
        {/* Kampagnen-Reiter */}
        <div className="overflow-x-auto border-b border-line">
          <div
            role="tablist"
            aria-label="Nach Kampagne filtern"
            className="flex min-w-max gap-1 px-3"
          >
            {tabs.map((tab) => {
              const active = campaign === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => changeFilter(() => setCampaign(tab.key))}
                  className={cn(
                    'relative flex h-11 items-center gap-2 px-2.5 text-[13px] font-medium transition-colors',
                    active ? 'text-fg' : 'text-muted hover:text-fg',
                  )}
                >
                  {tab.dot && <Dot className={cn(tab.dot, 'rounded-[3px]')} />}
                  {tab.label}
                  {tab.count !== undefined && (
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-px text-[11px] tabular-nums',
                        active ? 'bg-surface-3 text-fg' : 'bg-surface-2 text-muted',
                      )}
                    >
                      {formatNumber(tab.count)}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-fg" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Suche und Statusfilter */}
        <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-center">
          <label className="relative block flex-1 sm:max-w-sm">
            <span className="sr-only">Leads durchsuchen</span>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
              aria-hidden
            />
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
              placeholder="Name, E-Mail oder Telefon"
              className="h-9 w-full rounded-lg border border-line bg-surface pr-16 pl-9 text-sm text-fg shadow-xs placeholder:text-faint focus:border-accent focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
              {search ? (
                <IconButton label="Suche leeren" onClick={() => setSearch('')} className="size-6">
                  <X />
                </IconButton>
              ) : (
                <span className="hidden gap-0.5 sm:flex" aria-hidden>
                  <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd>
                </span>
              )}
            </span>
          </label>
          <Select
            aria-label="Nach Status filtern"
            value={status}
            onChange={(event) =>
              changeFilter(() => setStatus(event.target.value as FetchStatus | 'all'))
            }
            className="sm:w-48"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          {isFiltered && (
            <Button size="sm" variant="ghost" onClick={reset} className="sm:ml-auto">
              Filter zurücksetzen
            </Button>
          )}
        </div>

        {error ? (
          <div className="px-6 py-14 text-center">
            <p className="font-medium text-fg">Leads konnten nicht geladen werden</p>
            <p className="mt-1 text-sm text-muted">{error}</p>
          </div>
        ) : leads === null ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-11 w-full" />
            ))}
          </div>
        ) : leads.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex size-10 items-center justify-center rounded-lg border border-line bg-surface-2">
              <SearchX className="size-5 text-faint" aria-hidden />
            </div>
            <p className="mt-4 font-medium text-fg">
              {isFiltered ? 'Keine Leads für diese Auswahl' : 'Noch keine Leads'}
            </p>
            <p className="mt-1 text-sm text-muted">
              {isFiltered
                ? 'Passe Suche oder Filter an, oder zeige wieder alle Leads.'
                : 'Neue Leads erscheinen hier automatisch, sobald Meta sie zustellt.'}
            </p>
            {isFiltered && (
              <Button size="sm" className="mt-5" onClick={reset}>
                Alle Leads anzeigen
              </Button>
            )}
          </div>
        ) : (
          <>
            <LeadTable
              leads={leads}
              series={series}
              now={now}
              highlighted={highlighted}
              onSelect={openLead}
            />
            <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-muted">
              <span className="tabular-nums">
                {formatNumber(offset + 1)}–{formatNumber(offset + leads.length)} von{' '}
                {formatNumber(total)}
              </span>
              <div className="flex gap-1">
                <IconButton
                  label="Vorherige Seite"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="disabled:pointer-events-none disabled:opacity-40"
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  label="Nächste Seite"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="disabled:pointer-events-none disabled:opacity-40"
                >
                  <ChevronRight />
                </IconButton>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
