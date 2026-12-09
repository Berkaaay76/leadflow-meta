import { useEffect, useState } from 'react';

interface Health {
  status: string;
  meta: { configured: boolean; missing: string[]; graphApiVersion: string };
}

/**
 * Platzhalter-Oberfläche für das Projektgerüst.
 * Wird in Phase D durch das eigentliche Lead-Dashboard ersetzt.
 */
export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((response) => response.json() as Promise<Health>)
      .then(setHealth)
      .catch(() => setError(true));
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-slate-900">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-medium tracking-wide text-indigo-600 uppercase">Leadflow</p>
        <h1 className="mt-2 text-2xl font-semibold">Meta Lead Ads Dashboard</h1>
        <p className="mt-3 text-slate-600">Das Dashboard befindet sich im Aufbau.</p>

        <div className="mt-6 rounded-xl bg-slate-50 p-4 text-sm">
          {error && <p className="text-rose-600">Server nicht erreichbar.</p>}
          {!error && !health && <p className="text-slate-500">Verbinde …</p>}
          {health && (
            <dl className="space-y-1">
              <div className="flex justify-between">
                <dt className="text-slate-500">Server</dt>
                <dd className="font-medium text-emerald-600">{health.status}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Meta-Konfiguration</dt>
                <dd className={health.meta.configured ? 'text-emerald-600' : 'text-amber-600'}>
                  {health.meta.configured
                    ? 'vollständig'
                    : `fehlt: ${health.meta.missing.join(', ')}`}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </div>
    </main>
  );
}
