import { ChevronRight } from 'lucide-react';

import type { MetaStatus, Overview } from '../lib/api';
import { cn } from '../lib/campaign-style';
import type { LiveState } from '../lib/hooks';

const META_PILL: Record<MetaStatus['state'], { label: string; dot: string }> = {
  ok: { label: 'Meta verbunden', dot: 'bg-emerald-400' },
  warning: { label: 'Meta: Hinweise', dot: 'bg-amber-400' },
  error: { label: 'Meta: Problem', dot: 'bg-rose-400' },
};

const LIVE: Record<LiveState, { label: string; dot: string }> = {
  live: { label: 'Live', dot: 'bg-emerald-400' },
  connecting: { label: 'Verbinde …', dot: 'bg-amber-400' },
  offline: { label: 'Offline', dot: 'bg-rose-400' },
};

export function Header({
  overview,
  metaStatus,
  liveState,
  onOpenStatus,
}: {
  overview: Overview | null;
  metaStatus: MetaStatus | null;
  liveState: LiveState;
  onOpenStatus: () => void;
}) {
  const pageName = overview?.page?.name ?? metaStatus?.page?.name;
  const live = LIVE[liveState];

  return (
    <header className="relative overflow-hidden bg-ink pb-24 text-white sm:pb-28">
      {/* dezente Farbflächen im Hintergrund */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 -left-24 size-96 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="absolute -top-32 right-0 size-96 rounded-full bg-emerald-500/15 blur-3xl" />
      </div>

      <div className="relative mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-5 sm:px-6 sm:pt-6">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="text-lg font-semibold tracking-tight">leadflow</span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="hidden items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white/70 sm:inline-flex"
            title="Neue Leads erscheinen automatisch, ohne Neuladen"
          >
            <span className="relative flex size-2">
              {liveState === 'live' && (
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              )}
              <span className={cn('relative inline-flex size-2 rounded-full', live.dot)} />
            </span>
            {live.label}
          </span>

          {metaStatus && (
            <button
              type="button"
              onClick={onOpenStatus}
              className="inline-flex items-center gap-2 rounded-full bg-white/10 py-1.5 pr-2 pl-3 text-xs font-medium text-white ring-1 ring-white/15 transition-colors ring-inset hover:bg-white/15"
            >
              <span className={cn('size-2 rounded-full', META_PILL[metaStatus.state].dot)} />
              {META_PILL[metaStatus.state].label}
              <ChevronRight className="size-3.5 text-white/60" aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div className="relative mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-10">
        <p className="text-sm font-medium text-indigo-200/90">Meta Lead Ads</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Eingegangene Leads
        </h1>
        <p className="mt-2 max-w-xl text-sm text-white/60">
          {pageName ? (
            <>
              Kontaktanfragen aus den Lead-Formularen der Seite{' '}
              <span className="text-white/90">„{pageName}“</span> – automatisch der richtigen
              Kampagne zugeordnet.
            </>
          ) : (
            'Kontaktanfragen aus Facebook- und Instagram-Lead-Formularen – automatisch der richtigen Kampagne zugeordnet.'
          )}
        </p>
      </div>
    </header>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <rect width="32" height="32" rx="9" fill="white" fillOpacity="0.08" />
      <path
        d="M9 21.5 14.5 16 9 10.5"
        fill="none"
        stroke="#818cf8"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 21.5 21.5 16 16 10.5"
        fill="none"
        stroke="#34d399"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
