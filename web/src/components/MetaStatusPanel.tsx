import {
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Link2,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { CheckState, MetaStatus } from '../lib/api';
import { cn } from '../lib/campaign-style';
import { formatDateTime } from '../lib/format';
import { Button } from './ui';

const ICONS: Record<CheckState, ReactNode> = {
  ok: <CircleCheck className="size-5 text-emerald-600" aria-hidden />,
  warning: <TriangleAlert className="size-5 text-amber-500" aria-hidden />,
  error: <CircleAlert className="size-5 text-rose-600" aria-hidden />,
  skipped: <CircleMinus className="size-5 text-slate-300" aria-hidden />,
};

const SUMMARY: Record<MetaStatus['state'], { title: string; text: string; className: string }> = {
  ok: {
    title: 'Alles bereit',
    text: 'Meta kann neue Leads zustellen, und der Dienst kann sie vollständig abrufen.',
    className: 'bg-emerald-50 text-emerald-900 ring-emerald-200/70',
  },
  warning: {
    title: 'Funktioniert, mit Hinweisen',
    text: 'Leads kommen an, einzelne Punkte sollten aber geprüft werden.',
    className: 'bg-amber-50 text-amber-900 ring-amber-200/70',
  },
  error: {
    title: 'Handlungsbedarf',
    text: 'Solange die markierten Punkte offen sind, kommen Leads nicht oder nur unvollständig an.',
    className: 'bg-rose-50 text-rose-900 ring-rose-200/70',
  },
};

/** Zustand der Meta-Anbindung – Schritt für Schritt, mit Hinweis, was zu tun ist. */
export function MetaStatusPanel({
  status,
  onClose,
  onRefresh,
  onSubscribe,
}: {
  status: MetaStatus;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSubscribe: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<'refresh' | 'subscribe' | null>(null);
  const summary = SUMMARY[status.state];
  const canSubscribe = status.checks.some(
    (check) => check.id === 'subscription' && check.state === 'error',
  );

  const run = async (action: 'refresh' | 'subscribe') => {
    setBusy(action);
    try {
      await (action === 'refresh' ? onRefresh() : onSubscribe());
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex max-h-[92dvh] flex-col sm:h-dvh sm:max-h-dvh">
      <div className="flex justify-center pt-3 sm:hidden" aria-hidden>
        <span className="h-1 w-10 rounded-full bg-slate-200" />
      </div>
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 pt-4 pb-5 sm:px-6 sm:pt-6">
        <div>
          <h2 id="meta-status-title" className="text-lg font-semibold text-slate-900">
            Meta-Anbindung
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Geprüft am {formatDateTime(status.checkedAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mt-1 -mr-2 rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          aria-label="Schließen"
        >
          <X className="size-5" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-6 sm:px-6">
        <div className={cn('rounded-xl p-4 ring-1 ring-inset', summary.className)}>
          <p className="font-medium">{summary.title}</p>
          <p className="mt-1 text-sm opacity-90">{summary.text}</p>
        </div>

        <ol className="space-y-1">
          {status.checks.map((check) => (
            <li key={check.id} className="flex gap-3 rounded-xl p-3">
              <span className="mt-0.5">{ICONS[check.state]}</span>
              <div className="min-w-0">
                <p
                  className={cn(
                    'text-sm font-medium',
                    check.state === 'skipped' ? 'text-slate-400' : 'text-slate-900',
                  )}
                >
                  {check.title}
                </p>
                <p
                  className={cn(
                    'mt-0.5 text-sm break-words',
                    check.state === 'skipped' ? 'text-slate-400' : 'text-slate-600',
                  )}
                >
                  {check.message}
                </p>
                {check.hint && (check.state === 'error' || check.state === 'warning') && (
                  <p className="mt-1.5 text-sm break-words text-slate-500">→ {check.hint}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-4 sm:px-6">
        {canSubscribe && (
          <Button
            variant="primary"
            loading={busy === 'subscribe'}
            icon={<Link2 className="size-4" aria-hidden />}
            onClick={() => run('subscribe')}
          >
            Seite jetzt abonnieren
          </Button>
        )}
        <Button
          loading={busy === 'refresh'}
          icon={<RefreshCw className="size-4" aria-hidden />}
          onClick={() => run('refresh')}
        >
          Erneut prüfen
        </Button>
      </div>
    </div>
  );
}
