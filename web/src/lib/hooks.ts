import { useEffect, useRef, useState } from 'react';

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
