import { RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { EmptyState, Notice, NoResults, Toasts, type Toast } from './components/Feedback';
import { Header } from './components/Header';
import { LeadDetail } from './components/LeadDetail';
import { LeadList } from './components/LeadList';
import { MetaStatusPanel } from './components/MetaStatusPanel';
import { StatCards } from './components/StatCards';
import { Button, Sheet } from './components/ui';
import { api, type CampaignFilter, type Lead, type MetaStatus, type Overview } from './lib/api';
import { useDebounced, useLiveEvents, useNow } from './lib/hooks';
import { pluralize } from './lib/format';

const STATUS_REFRESH_MS = 5 * 60_000;

export function App() {
  const [filter, setFilter] = useState<CampaignFilter>('all');
  const [search, setSearch] = useState('');
  const query = useDebounced(search, 250);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const [metaStatus, setMetaStatus] = useState<MetaStatus | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [highlighted, setHighlighted] = useState<Set<number>>(() => new Set());

  const now = useNow();
  const toastId = useRef(0);
  const reloadTimer = useRef<number | undefined>(undefined);

  // --- Daten laden ------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.overview(), api.leads({ campaign: filter, q: query })])
      .then(([nextOverview, list]) => {
        if (cancelled) return;
        setOverview(nextOverview);
        setLeads(list.items);
        setTotal(list.total);
        setLoadError(null);
      })
      .catch((error: Error) => {
        if (!cancelled) setLoadError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, query, version]);

  const reload = useCallback(() => {
    window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => setVersion((v) => v + 1), 200);
  }, []);

  // Der Status ist Zusatzinformation – schlägt er fehl, bleibt das Dashboard nutzbar.
  const loadStatus = useCallback(
    (refresh = false) =>
      api
        .metaStatus(refresh)
        .then(setMetaStatus)
        .catch(() => undefined),
    [],
  );

  useEffect(() => {
    const load = () => void loadStatus();
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, STATUS_REFRESH_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [loadStatus]);

  // --- Hinweise ---------------------------------------------------------------------

  const notify = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = ++toastId.current;
    setToasts((current) => [...current.slice(-2), { ...toast, id }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 6_000);
  }, []);

  const highlight = (id: number) => {
    setHighlighted((current) => new Set(current).add(id));
    window.setTimeout(
      () =>
        setHighlighted((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        }),
      2_500,
    );
  };

  // --- Live-Aktualisierung ----------------------------------------------------------

  const liveState = useLiveEvents((event) => {
    reload();
    if (event.type === 'created') {
      highlight(event.lead.id);
      notify({
        tone: 'success',
        title: 'Neuer Lead eingegangen',
        text: event.lead.campaignName ?? 'Nicht zugeordnet',
      });
    }
    if (selected?.id === event.lead.id) {
      api
        .lead(event.lead.id)
        .then(setSelected)
        .catch(() => undefined);
    }
  });

  // Nach einem Verbindungsabbruch verpasste Änderungen nachladen.
  useEffect(() => {
    if (liveState === 'live') reload();
  }, [liveState, reload]);

  // --- Aktionen ---------------------------------------------------------------------

  const refetchLead = async (lead: Lead) => {
    try {
      const updated = await api.refetch(lead.id);
      setSelected(updated);
      reload();
      notify(
        updated.fetchStatus === 'fetched'
          ? { tone: 'success', title: 'Lead vollständig abgerufen' }
          : { tone: 'error', title: 'Abruf erneut fehlgeschlagen', text: 'Details siehe Lead.' },
      );
    } catch (error) {
      notify({ tone: 'error', title: 'Abruf nicht möglich', text: (error as Error).message });
    }
  };

  const refetchAll = async () => {
    setRetryingAll(true);
    try {
      const result = await api.refetchFailed();
      reload();
      notify({
        tone: result.failed === 0 ? 'success' : 'error',
        title: `${result.fetched} von ${result.retried} Leads abgerufen`,
        text: result.failed ? 'Der Grund steht bei den betroffenen Leads.' : undefined,
      });
    } catch (error) {
      notify({ tone: 'error', title: 'Abruf nicht möglich', text: (error as Error).message });
    } finally {
      setRetryingAll(false);
    }
  };

  const subscribe = async () => {
    try {
      setMetaStatus(await api.subscribe());
      notify({
        tone: 'success',
        title: 'Seite abonniert',
        text: 'Meta sendet jetzt Lead-Webhooks.',
      });
    } catch (error) {
      notify({ tone: 'error', title: 'Abonnieren fehlgeschlagen', text: (error as Error).message });
    }
  };

  // --- Darstellung ------------------------------------------------------------------

  const campaignKeys = overview?.campaigns.map((campaign) => campaign.key) ?? [];
  const filterLabel =
    filter === 'all'
      ? null
      : filter === 'unassigned'
        ? 'Nicht zugeordnet'
        : overview?.campaigns.find((campaign) => campaign.key === filter)?.name;
  const isFiltered = filter !== 'all' || query.trim() !== '';
  const hasLeads = (overview?.totals.all ?? 0) > 0;
  const firstProblem = metaStatus?.checks.find((check) => check.state === 'error');
  const resetFilter = () => {
    setFilter('all');
    setSearch('');
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <Header
        overview={overview}
        metaStatus={metaStatus}
        liveState={liveState}
        onOpenStatus={() => setStatusOpen(true)}
      />

      <main className="relative mx-auto -mt-16 w-full max-w-6xl flex-1 space-y-6 px-4 pb-16 sm:-mt-20 sm:px-6">
        {overview ? (
          <StatCards overview={overview} filter={filter} onFilter={setFilter} />
        ) : (
          <StatCardsSkeleton />
        )}

        {(firstProblem || (overview?.totals.failed ?? 0) > 0) && (
          <div className="space-y-3">
            {firstProblem && (
              <Notice
                tone="error"
                action={<Button onClick={() => setStatusOpen(true)}>Details</Button>}
              >
                <span className="font-medium">Meta-Anbindung: {firstProblem.title}. </span>
                {firstProblem.message}
              </Notice>
            )}
            {overview && overview.totals.failed > 0 && (
              <Notice
                tone="warning"
                action={
                  <Button
                    loading={retryingAll}
                    icon={<RefreshCw className="size-4" aria-hidden />}
                    onClick={refetchAll}
                  >
                    Erneut abrufen
                  </Button>
                }
              >
                <span className="font-medium">
                  {pluralize(overview.totals.failed, 'Lead konnte', 'Leads konnten')} nicht
                  vollständig abgerufen werden.
                </span>{' '}
                Sie sind gespeichert, aber ohne Kontaktdaten. Den Grund zeigt die Detailansicht.
              </Notice>
            )}
          </div>
        )}

        <section aria-labelledby="leads-title" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="leads-title" className="text-base font-semibold text-slate-900">
                {filterLabel ?? 'Alle Leads'}
              </h2>
              <p className="text-sm text-slate-500">
                {leads === null
                  ? 'Wird geladen …'
                  : !hasLeads
                    ? 'Neue Leads erscheinen hier automatisch.'
                    : isFiltered
                      ? `${pluralize(total, 'Treffer', 'Treffer')} von ${pluralize(overview?.totals.all ?? 0, 'Lead', 'Leads')}`
                      : `${pluralize(total, 'Lead', 'Leads')}, neueste zuerst`}
                {isFiltered && (
                  <button
                    type="button"
                    onClick={resetFilter}
                    className="ml-2 font-medium text-indigo-600 hover:underline"
                  >
                    Filter zurücksetzen
                  </button>
                )}
              </p>
            </div>

            {hasLeads && (
              <label className="relative block sm:w-72">
                <span className="sr-only">Leads durchsuchen</span>
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name, E-Mail oder Telefon"
                  className="w-full rounded-xl border-0 bg-white py-2.5 pr-9 pl-9 text-sm text-slate-900 shadow-sm ring-1 ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Suche leeren"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </label>
            )}
          </div>

          {loadError ? (
            <Notice tone="error" action={<Button onClick={reload}>Erneut versuchen</Button>}>
              <span className="font-medium">Leads konnten nicht geladen werden. </span>
              {loadError}
            </Notice>
          ) : leads === null || overview === null ? (
            <ListSkeleton />
          ) : overview.totals.all === 0 ? (
            <EmptyState metaStatus={metaStatus} onOpenStatus={() => setStatusOpen(true)} />
          ) : leads.length === 0 ? (
            <NoResults onReset={resetFilter} />
          ) : (
            <LeadList
              leads={leads}
              campaignKeys={campaignKeys}
              now={now}
              highlighted={highlighted}
              onSelect={setSelected}
            />
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200/70 py-6 text-center text-xs text-slate-500">
        leadflow · Meta Graph API {overview?.graphApiVersion ?? ''} ·{' '}
        <a href="/datenschutz.html" className="hover:text-slate-700 hover:underline">
          Datenschutz
        </a>
      </footer>

      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        labelledBy="lead-detail-title"
      >
        {selected && (
          <LeadDetail
            lead={selected}
            campaignKeys={campaignKeys}
            onClose={() => setSelected(null)}
            onRefetch={refetchLead}
          />
        )}
      </Sheet>

      <Sheet open={statusOpen} onClose={() => setStatusOpen(false)} labelledBy="meta-status-title">
        {metaStatus && (
          <MetaStatusPanel
            status={metaStatus}
            onClose={() => setStatusOpen(false)}
            onRefresh={() => loadStatus(true)}
            onSubscribe={subscribe}
          />
        )}
      </Sheet>

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}

function StatCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="h-36 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80"
        />
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3" aria-label="Leads werden geladen">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="h-16 animate-pulse rounded-2xl bg-white ring-1 ring-slate-200/80"
        />
      ))}
    </div>
  );
}
