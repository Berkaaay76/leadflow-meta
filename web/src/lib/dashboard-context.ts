import { createContext, useContext } from 'react';

import type { Lead, MetaStatus, Overview } from './api';
import type { LiveState } from './hooks';
import type { Series } from './series';

export interface Toast {
  id: number;
  tone: 'success' | 'info' | 'error';
  title: string;
  text?: string | undefined;
}

/** Gemeinsamer Zustand aller Seiten: Kennzahlen, Meta-Status, Live-Verbindung, Aktionen. */
export interface Dashboard {
  overview: Overview | null;
  overviewError: string | null;
  days: number;
  setDays: (days: number) => void;
  series: Series[];
  metaStatus: MetaStatus | null;
  liveState: LiveState;
  /** Wird bei jeder Änderung an Leads hochgezählt – Listen laden dann neu. */
  version: number;
  /** Zuletzt live eingegangene Leads, für die kurze Hervorhebung */
  highlighted: Set<number>;
  now: Date;
  reload: () => void;
  refreshStatus: () => Promise<void>;
  subscribe: () => Promise<void>;
  refetchFailed: () => Promise<void>;
  retryingFailed: boolean;
  openLead: (lead: Lead) => void;
  notify: (toast: Omit<Toast, 'id'>) => void;
}

export const DashboardContext = createContext<Dashboard | null>(null);

export function useDashboard(): Dashboard {
  const context = useContext(DashboardContext);
  if (!context) throw new Error('useDashboard außerhalb von <DashboardContext.Provider>');
  return context;
}
