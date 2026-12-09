import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type LiveState = 'connecting' | 'live' | 'offline';

export interface LiveLeadEvent {
  type: 'created' | 'updated';
  lead: {
    id: number;
    fullName: string | null;
    campaignKey: string | null;
    campaignName: string | null;
    fetchStatus: string;
  };
}

/**
 * Verbindet sich mit `/api/events` (Server-Sent Events). Der Browser baut die Verbindung
 * nach Abbrüchen selbst wieder auf; der Zustand wird für die Live-Anzeige mitgeliefert.
 */
export function useLiveEvents(onEvent: (event: LiveLeadEvent) => void): LiveState {
  const [state, setState] = useState<LiveState>('connecting');
  const handler = useRef(onEvent);

  useEffect(() => {
    handler.current = onEvent;
  });

  useEffect(() => {
    const source = new EventSource('/api/events');
    source.onopen = () => setState('live');
    source.onerror = () =>
      setState(source.readyState === EventSource.CLOSED ? 'offline' : 'connecting');
    source.addEventListener('lead', (message) => {
      handler.current(JSON.parse((message as MessageEvent<string>).data) as LiveLeadEvent);
    });
    return () => source.close();
  }, []);

  return state;
}

/** Aktuelle Zeit, minütlich aktualisiert – hält relative Zeitangaben frisch. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

// --- Routing ------------------------------------------------------------------------
// Drei Seiten brauchen keinen Router als Abhängigkeit: History-API plus ein Hook genügen.

export type Route = '/' | '/leads' | '/verbindung';
const ROUTES: Route[] = ['/', '/leads', '/verbindung'];

function currentRoute(): Route {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return ROUTES.includes(path as Route) ? (path as Route) : '/';
}

const routeListeners = new Set<() => void>();
window.addEventListener('popstate', () => routeListeners.forEach((listener) => listener()));

export function navigate(route: Route, search = ''): void {
  const target = `${route}${search ? `?${search}` : ''}`;
  if (target === `${window.location.pathname}${window.location.search}`) return;
  window.history.pushState(null, '', target);
  window.scrollTo({ top: 0 });
  routeListeners.forEach((listener) => listener());
}

export function useRoute(): Route {
  return useSyncExternalStore((listener) => {
    routeListeners.add(listener);
    return () => routeListeners.delete(listener);
  }, currentRoute);
}

// --- Farbschema ---------------------------------------------------------------------

export type ThemePreference = 'system' | 'light' | 'dark';
const THEME_KEY = 'leadflow-theme';

function applyTheme(preference: ThemePreference): void {
  const dark =
    preference === 'dark' ||
    (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function useTheme(): [ThemePreference, (preference: ThemePreference) => void] {
  const [preference, setPreference] = useState<ThemePreference>(
    () => (localStorage.getItem(THEME_KEY) as ThemePreference | null) ?? 'system',
  );

  useEffect(() => {
    applyTheme(preference);
    if (preference !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  const update = useCallback((next: ThemePreference) => {
    if (next === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
    setPreference(next);
  }, []);

  return [preference, update];
}

/** Tastenkürzel wie ⌘K / Strg+K */
export function useHotkey(key: string, handler: () => void): void {
  const callback = useRef(handler);
  useEffect(() => {
    callback.current = handler;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === key) {
        event.preventDefault();
        callback.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [key]);
}

/** Breite eines Elements, für das responsive Diagramm */
export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
