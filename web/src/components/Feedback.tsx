import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Inbox,
  RefreshCw,
  SearchX,
  Send,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';

import type { MetaStatus } from '../lib/api';
import { cn } from '../lib/campaign-style';
import { Button } from './ui';

const TESTING_TOOL_URL = 'https://developers.facebook.com/tools/lead-ads-testing';

/** Leerzustand: Noch kein einziger Lead – erklärt, wie der erste ankommt. */
export function EmptyState({
  metaStatus,
  onOpenStatus,
}: {
  metaStatus: MetaStatus | null;
  onOpenStatus: () => void;
}) {
  const metaReady = metaStatus?.state === 'ok' || metaStatus?.state === 'warning';

  return (
    <div className="rounded-2xl bg-white px-6 py-12 text-center shadow-sm ring-1 ring-slate-200/80 sm:py-16">
      <div className="relative mx-auto flex size-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
        <Inbox className="size-8" aria-hidden />
        <Sparkles className="absolute -top-2 -right-2 size-5 text-emerald-500" aria-hidden />
      </div>
      <h2 className="mt-6 text-lg font-semibold text-slate-900">Noch keine Leads</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
        Sobald jemand eines deiner Lead-Formulare ausfüllt, erscheint die Anfrage hier –
        automatisch, ohne Neuladen und bereits der richtigen Kampagne zugeordnet.
      </p>

      <ol className="mx-auto mt-8 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
        <Step
          number={1}
          icon={<ShieldCheck className="size-4" aria-hidden />}
          title="Meta verbinden"
          done={metaReady}
        >
          {metaReady ? (
            'Die Anbindung ist eingerichtet.'
          ) : (
            <button
              type="button"
              onClick={onOpenStatus}
              className="font-medium text-indigo-600 hover:underline"
            >
              Status prüfen
            </button>
          )}
        </Step>
        <Step number={2} icon={<Send className="size-4" aria-hidden />} title="Test-Lead senden">
          <a
            href={TESTING_TOOL_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
          >
            Lead Ads Testing Tool <ExternalLink className="size-3" aria-hidden />
          </a>
        </Step>
        <Step number={3} icon={<Inbox className="size-4" aria-hidden />} title="Lead ansehen">
          Der Lead erscheint in wenigen Sekunden.
        </Step>
      </ol>
    </div>
  );
}

function Step({
  number,
  icon,
  title,
  done = false,
  children,
}: {
  number: number;
  icon: ReactNode;
  title: string;
  done?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/70 ring-inset">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-full text-xs font-semibold',
            done
              ? 'bg-emerald-100 text-emerald-700'
              : 'bg-white text-slate-500 ring-1 ring-slate-200',
          )}
        >
          {done ? <CircleCheck className="size-4" aria-label="erledigt" /> : number}
        </span>
        <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
          <span className="text-slate-400">{icon}</span>
          {title}
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </li>
  );
}

/** Kein Treffer für Filter oder Suche – im Gegensatz zum echten Leerzustand. */
export function NoResults({ onReset }: { onReset: () => void }) {
  return (
    <div className="rounded-2xl bg-white px-6 py-12 text-center shadow-sm ring-1 ring-slate-200/80">
      <SearchX className="mx-auto size-8 text-slate-300" aria-hidden />
      <p className="mt-3 font-medium text-slate-900">Keine Leads für diese Auswahl</p>
      <p className="mt-1 text-sm text-slate-500">
        Passe die Suche an oder zeige wieder alle Leads.
      </p>
      <Button className="mt-5" onClick={onReset}>
        Alle Leads anzeigen
      </Button>
    </div>
  );
}

export function Notice({
  tone,
  children,
  action,
}: {
  tone: 'error' | 'warning';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col gap-3 rounded-2xl p-4 ring-1 ring-inset sm:flex-row sm:items-center',
        tone === 'error' ? 'bg-rose-50 ring-rose-200/80' : 'bg-amber-50 ring-amber-200/80',
      )}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        {tone === 'error' ? (
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-rose-600" aria-hidden />
        ) : (
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
        )}
        <div
          className={cn('min-w-0 text-sm', tone === 'error' ? 'text-rose-900' : 'text-amber-900')}
        >
          {children}
        </div>
      </div>
      {action && <div className="shrink-0 pl-8 sm:pl-0">{action}</div>}
    </div>
  );
}

export interface Toast {
  id: number;
  tone: 'success' | 'info' | 'error';
  title: string;
  text?: string;
}

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex w-full max-w-sm animate-slide-in-up items-start gap-3 rounded-2xl bg-ink p-4 text-white shadow-xl ring-1 ring-white/10"
        >
          {toast.tone === 'success' && (
            <Sparkles className="mt-0.5 size-5 shrink-0 text-emerald-400" aria-hidden />
          )}
          {toast.tone === 'info' && (
            <RefreshCw className="mt-0.5 size-5 shrink-0 text-indigo-300" aria-hidden />
          )}
          {toast.tone === 'error' && (
            <CircleAlert className="mt-0.5 size-5 shrink-0 text-rose-400" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{toast.title}</p>
            {toast.text && <p className="mt-0.5 text-sm text-white/70">{toast.text}</p>}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="-m-1 rounded-lg p-1 text-white/50 hover:bg-white/10 hover:text-white"
            aria-label="Hinweis schließen"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
