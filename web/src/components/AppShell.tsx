import {
  Inbox,
  LayoutGrid,
  Menu,
  Monitor,
  Moon,
  PlugZap,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { useDashboard } from '../lib/dashboard-context';
import { formatNumber } from '../lib/format';
import { navigate, useRoute, useTheme, type Route, type ThemePreference } from '../lib/hooks';
import { cn } from '../lib/series';
import { IconButton, Sheet } from './ui';

const NAV: Array<{ route: Route; label: string; icon: LucideIcon }> = [
  { route: '/', label: 'Übersicht', icon: LayoutGrid },
  { route: '/leads', label: 'Leads', icon: Inbox },
  { route: '/verbindung', label: 'Verbindung', icon: PlugZap },
];

const TITLES: Record<Route, string> = {
  '/': 'Übersicht',
  '/leads': 'Leads',
  '/verbindung': 'Verbindung',
};

/** Seitenleiste auf dem Desktop, kompakte Kopfzeile mit Menü auf dem Handy. */
export function AppShell({ children }: { children: ReactNode }) {
  const route = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-surface lg:block">
        <SidebarContent />
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur-md lg:hidden">
        <IconButton label="Menü öffnen" onClick={() => setMenuOpen(true)} className="-ml-1.5">
          <Menu />
        </IconButton>
        <Logo />
        <span className="text-faint">/</span>
        <span className="truncate text-sm font-medium text-fg">{TITLES[route]}</span>
        <div className="ml-auto">
          <LiveIndicator compact />
        </div>
      </header>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} labelledBy="nav-title" side="left">
        <SidebarContent onNavigate={() => setMenuOpen(false)} />
      </Sheet>

      <main className="mx-auto w-full max-w-[1180px] px-4 pt-6 pb-16 sm:px-6 lg:px-10 lg:pt-10">
        {children}
      </main>
    </div>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const route = useRoute();
  const { overview, metaStatus } = useDashboard();
  const pageName = overview?.page?.name ?? metaStatus?.page?.name;

  const statusDot =
    metaStatus?.state === 'ok'
      ? 'bg-emerald-500'
      : metaStatus?.state === 'warning'
        ? 'bg-amber-500'
        : metaStatus?.state === 'error'
          ? 'bg-rose-500'
          : 'bg-faint';

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <Logo />
        <span id="nav-title" className="text-[15px] font-semibold tracking-tight text-fg">
          leadflow
        </span>
        <span className="ml-auto rounded-md border border-line px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-muted uppercase">
          Lead Ads
        </span>
      </div>

      <div className="px-3">
        <div className="flex items-center gap-3 rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
          <span className="flex size-7 items-center justify-center rounded-md bg-[#1877f2] text-[13px] font-bold text-white">
            f
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">
              {pageName ?? 'Keine Seite verbunden'}
            </p>
            <p className="truncate text-xs text-muted">Facebook-Seite</p>
          </div>
        </div>
      </div>

      <nav className="mt-5 flex-1 px-3" aria-label="Hauptnavigation">
        <p className="px-2.5 pb-2 text-[11px] font-medium tracking-wider text-faint uppercase">
          Arbeitsbereich
        </p>
        <ul className="space-y-0.5">
          {NAV.map(({ route: target, label, icon: Icon }) => {
            const active = route === target;
            return (
              <li key={target}>
                <a
                  href={target}
                  aria-current={active ? 'page' : undefined}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                    event.preventDefault();
                    navigate(target);
                    onNavigate?.();
                  }}
                  className={cn(
                    'group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors',
                    active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
                  )}
                >
                  <Icon
                    className={cn(
                      'size-4',
                      active ? 'text-fg' : 'text-faint group-hover:text-muted',
                    )}
                    aria-hidden
                  />
                  {label}
                  {target === '/leads' && overview && overview.totals.all > 0 && (
                    <span className="ml-auto text-xs text-faint tabular-nums">
                      {formatNumber(overview.totals.all)}
                    </span>
                  )}
                  {target === '/verbindung' && (
                    <span
                      className={cn('ml-auto size-2 rounded-full', statusDot)}
                      aria-label={
                        metaStatus ? `Status: ${metaStatus.state}` : 'Status wird geprüft'
                      }
                    />
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-3 border-t border-line p-4">
        <LiveIndicator />
        <ThemeSwitch />
        <div className="flex items-center justify-between text-xs text-faint">
          <a href="/datenschutz.html" className="inline-flex items-center gap-1.5 hover:text-muted">
            <ShieldCheck className="size-3.5" aria-hidden />
            Datenschutz
          </a>
          <span className="tabular-nums">Graph API {overview?.graphApiVersion ?? '–'}</span>
        </div>
      </div>
    </div>
  );
}

function LiveIndicator({ compact = false }: { compact?: boolean }) {
  const { liveState } = useDashboard();
  const config = {
    live: { label: 'Live', text: 'Neue Leads erscheinen sofort', dot: 'bg-emerald-500' },
    connecting: {
      label: 'Verbinde …',
      text: 'Live-Verbindung wird aufgebaut',
      dot: 'bg-amber-500',
    },
    offline: { label: 'Offline', text: 'Keine Live-Verbindung', dot: 'bg-rose-500' },
  }[liveState];

  const dot = (
    <span className="relative flex size-2">
      {liveState === 'live' && (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-50" />
      )}
      <span className={cn('relative inline-flex size-2 rounded-full', config.dot)} />
    </span>
  );

  if (compact) {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full border border-line px-2.5 py-1 text-xs font-medium text-muted"
        title={config.text}
      >
        {dot}
        {config.label}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2.5 text-xs" title={config.text}>
      {dot}
      <span className="font-medium text-fg-2">{config.label}</span>
      <span className="truncate text-faint">{config.text}</span>
    </div>
  );
}

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Hell', icon: Sun },
  { value: 'dark', label: 'Dunkel', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Farbschema"
      className="grid grid-cols-3 gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5"
    >
      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => setTheme(value)}
          className={cn(
            'flex h-7 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors',
            theme === value ? 'bg-surface text-fg shadow-xs' : 'text-muted hover:text-fg',
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-[#0b0b0e] dark:fill-[#26262c]" />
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
