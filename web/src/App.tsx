import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppShell } from './components/AppShell';
import { LeadDetail } from './components/LeadDetail';
import { Toasts } from './components/Toasts';
import { Sheet } from './components/ui';
import { api, type Lead, type MetaStatus, type Overview } from './lib/api';
import { DashboardContext, type Dashboard, type Toast } from './lib/dashboard-context';
import { useLiveEvents, useNow, useRoute } from './lib/hooks';
import { buildSeries } from './lib/series';
import { ConnectionPage } from './pages/ConnectionPage';
import { LeadsPage } from './pages/LeadsPage';
import { OverviewPage } from './pages/OverviewPage';

const STATUS_REFRESH_MS = 5 * 60_000;
const DAYS_KEY = 'leadflow-days';

export function App() {
  const route = useRoute();
  const now = useNow();

  const [days, setDaysState] = useState(() => Number(localStorage.getItem(DAYS_KEY)) || 14);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [metaStatus, setMetaStatus] = useState<MetaStatus | null>(null);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [highlighted, setHighlighted] = useState<Set<number>>(() => new Set());

  const toastId = useRef(0);
  const reloadTimer = useRef<number | undefined>(undefined);

  // --- Daten ------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    api
      .overview(days)
      .then((next) => {
        if (cancelled) return;
        setOverview(next);
        setOverviewError(null);
      })
      .catch((error: Error) => !cancelled && setOverviewError(error.message));
    return () => {
      cancelled = true;
    };
  }, [days, version]);

  /** Mehrere Ereignisse kurz hintereinander lösen nur ein Neuladen aus. */
  const reload = useCallback(() => {
    window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => setVersion((value) => value + 1), 200);
  }, []);

  const setDays = useCallback((next: number) => {
    localStorage.setItem(DAYS_KEY, String(next));
    setDaysState(next);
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
    const first = window.setTimeout(() => void loadStatus(), 0);
    const timer = window.setInterval(() => void loadStatus(), STATUS_REFRESH_MS);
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

  const highlight = useCallback((id: number) => {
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
  }, []);

  // --- Live-Aktualisierung ----------------------------------------------------------

  const liveState = useLiveEvents((event) => {
    reload();
    if (event.type === 'created') {
      highlight(event.lead.id);
      notify({
        tone: 'success',
        title: event.lead.fullName
          ? `Neuer Lead: ${event.lead.fullName}`
          : 'Neuer Lead eingegangen',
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
          : {
              tone: 'error',
              title: 'Abruf erneut fehlgeschlagen',
              text: updated.fetchErrorMessage ?? undefined,
            },
      );
    } catch (error) {
      notify({ tone: 'error', title: 'Abruf nicht möglich', text: (error as Error).message });
    }
  };

  const refetchFailed = useCallback(async () => {
    setRetryingFailed(true);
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
      setRetryingFailed(false);
    }
  }, [notify, reload]);

  const refreshStatus = useCallback(async () => {
    await loadStatus(true);
  }, [loadStatus]);

  const subscribe = useCallback(async () => {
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
  }, [notify]);

  const series = useMemo(() => buildSeries(overview?.campaigns ?? []), [overview?.campaigns]);

  const dashboard: Dashboard = {
    overview,
    overviewError,
    days,
    setDays,
    series,
    metaStatus,
    liveState,
    version,
    highlighted,
    now,
    reload,
    refreshStatus,
    subscribe,
    refetchFailed,
    retryingFailed,
    openLead: setSelected,
    notify,
  };

  return (
    <DashboardContext.Provider value={dashboard}>
      <AppShell>
        {route === '/leads' ? (
          <LeadsPage />
        ) : route === '/verbindung' ? (
          <ConnectionPage />
        ) : (
          <OverviewPage />
        )}
      </AppShell>

      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        labelledBy="lead-detail-title"
      >
        {selected && (
          <LeadDetail
            lead={selected}
            series={series}
            now={now}
            onClose={() => setSelected(null)}
            onRefetch={refetchLead}
          />
        )}
      </Sheet>

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </DashboardContext.Provider>
  );
}
