import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Link2,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Banner, Button, Card, CardHeader, Dot, PageHeader, Skeleton } from '../components/ui';
import type { CheckState, MetaStatus } from '../lib/api';
import { useDashboard } from '../lib/dashboard-context';
import { formatDateTime } from '../lib/format';
import { cn } from '../lib/series';

/** Was jede Prüfung im Weg eines Leads bedeutet – für Kunden und fürs Troubleshooting. */
const STEP_CONTEXT: Record<string, string> = {
  config: 'Zugangsdaten in der .env und Kampagnen-Zuordnung in config/campaigns.json',
  token: 'Seiten-Token, mit dem leadflow Name, E-Mail und Antworten bei Meta abruft',
  page: 'Facebook-Seite, deren Lead-Formulare ausgewertet werden',
  callback: 'Adresse, an die Meta jeden neuen Lead meldet (Webhook, signiert)',
  subscription: 'App ist auf der Seite installiert und erhält leadgen-Ereignisse',
};

const STATE_ICON: Record<CheckState, ReactNode> = {
  ok: <CircleCheck className="size-[18px] text-emerald-600 dark:text-emerald-400" aria-hidden />,
  warning: <TriangleAlert className="size-[18px] text-amber-500" aria-hidden />,
  error: <CircleAlert className="size-[18px] text-rose-600 dark:text-rose-400" aria-hidden />,
  skipped: <CircleDashed className="size-[18px] text-faint" aria-hidden />,
};

const STATE_LABEL: Record<CheckState, { text: string; className: string }> = {
  ok: { text: 'In Ordnung', className: 'text-emerald-700 dark:text-emerald-400' },
  warning: { text: 'Hinweis', className: 'text-amber-700 dark:text-amber-400' },
  error: { text: 'Handlungsbedarf', className: 'text-rose-700 dark:text-rose-400' },
  skipped: { text: 'Übersprungen', className: 'text-faint' },
};

const SUMMARY: Record<
  MetaStatus['state'],
  { tone: 'info' | 'warning' | 'error'; title: string; text: string }
> = {
  ok: {
    tone: 'info',
    title: 'Alles bereit',
    text: 'Meta kann neue Leads zustellen, und leadflow kann sie vollständig abrufen.',
  },
  warning: {
    tone: 'warning',
    title: 'Funktioniert, mit Hinweisen',
    text: 'Leads kommen an. Einzelne Punkte sollten trotzdem geprüft werden.',
  },
  error: {
    tone: 'error',
    title: 'Handlungsbedarf',
    text: 'Solange die markierten Punkte offen sind, kommen Leads nicht oder nur unvollständig an.',
  },
};

export function ConnectionPage() {
  const { metaStatus, refreshStatus, subscribe, overview, series } = useDashboard();
  const [busy, setBusy] = useState<'refresh' | 'subscribe' | null>(null);

  const run = async (action: 'refresh' | 'subscribe') => {
    setBusy(action);
    try {
      await (action === 'refresh' ? refreshStatus() : subscribe());
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Verbindung"
        description="Der Weg eines Leads von Meta zu leadflow – jede Station wird live geprüft."
        actions={
          <Button icon={<RefreshCw />} loading={busy === 'refresh'} onClick={() => run('refresh')}>
            Erneut prüfen
          </Button>
        }
      />

      {metaStatus && (
        <Banner tone={SUMMARY[metaStatus.state].tone} title={SUMMARY[metaStatus.state].title}>
          {SUMMARY[metaStatus.state].text}
        </Banner>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Prüfschritte"
            description={
              metaStatus
                ? `Zuletzt geprüft am ${formatDateTime(metaStatus.checkedAt)}`
                : 'Wird geprüft …'
            }
          />
          {metaStatus ? (
            <ol className="px-5 pb-5">
              {metaStatus.checks.map((check, index) => {
                const last = index === metaStatus.checks.length - 1;
                return (
                  <li key={check.id} className="relative flex gap-4 pb-6 last:pb-0">
                    {!last && (
                      <span
                        aria-hidden
                        className="absolute top-7 bottom-1 left-[13px] w-px bg-line"
                      />
                    )}
                    <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface">
                      {STATE_ICON[check.state]}
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <p
                          className={cn(
                            'text-[13px] font-semibold',
                            check.state === 'skipped' ? 'text-muted' : 'text-fg',
                          )}
                        >
                          {check.title}
                        </p>
                        <span
                          className={cn('text-xs font-medium', STATE_LABEL[check.state].className)}
                        >
                          {STATE_LABEL[check.state].text}
                        </span>
                      </div>
                      {STEP_CONTEXT[check.id] && (
                        <p className="mt-0.5 text-xs text-faint">{STEP_CONTEXT[check.id]}</p>
                      )}
                      <p
                        className={cn(
                          'mt-2 text-[13px] break-words',
                          check.state === 'skipped' ? 'text-faint' : 'text-fg-2',
                        )}
                      >
                        {check.message}
                      </p>
                      {check.hint && (check.state === 'error' || check.state === 'warning') && (
                        <p className="mt-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px] break-words text-fg-2">
                          <span className="font-medium text-fg">Lösung: </span>
                          {check.hint}
                        </p>
                      )}
                      {check.id === 'subscription' && check.state === 'error' && (
                        <Button
                          size="sm"
                          variant="primary"
                          className="mt-3"
                          icon={<Link2 />}
                          loading={busy === 'subscribe'}
                          onClick={() => run('subscribe')}
                        >
                          Seite jetzt abonnieren
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="space-y-5 px-5 pb-5">
              {Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="flex gap-4">
                  <Skeleton className="size-7 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="h-3 w-full" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Kampagnen-Zuordnung"
              description="Formulare, die hier fehlen, erscheinen als „nicht zugeordnet“."
            />
            {overview && overview.campaigns.length > 0 ? (
              <ul className="divide-y divide-line border-t border-line">
                {overview.campaigns.map((campaign) => (
                  <li key={campaign.key} className="px-5 py-3">
                    <p className="flex items-center gap-2 text-[13px] font-medium text-fg">
                      <Dot
                        className={cn(
                          series.find((entry) => entry.key === campaign.key)?.dot ?? 'bg-faint',
                          'rounded-[3px]',
                        )}
                      />
                      {campaign.name}
                    </p>
                    <ul className="mt-1.5 space-y-1 pl-4">
                      {campaign.forms.map((form) => (
                        <li key={form.id} className="text-xs">
                          <span className="text-fg-2">{form.name}</span>
                          <span className="block text-faint tabular-nums">ID {form.id}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-4 text-[13px] text-muted">
                {overview
                  ? 'Keine Zuordnung konfiguriert – alle Leads gelten als „nicht zugeordnet“.'
                  : 'Wird geladen …'}
              </p>
            )}
          </Card>

          <Card>
            <CardHeader title="Technische Details" />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 border-t border-line px-5 py-4 text-[13px]">
              <dt className="text-muted">Seite</dt>
              <dd className="truncate text-fg-2">
                {metaStatus?.page?.name ?? overview?.page?.name ?? '–'}
              </dd>
              <dt className="text-muted">Seiten-ID</dt>
              <dd className="text-fg-2 tabular-nums">
                {metaStatus?.page?.id ?? overview?.page?.id ?? '–'}
              </dd>
              <dt className="text-muted">Webhook</dt>
              <dd className="font-mono text-xs text-fg-2">POST /webhooks/meta</dd>
              <dt className="text-muted">Signatur</dt>
              <dd className="text-fg-2">HMAC-SHA256 mit App Secret</dd>
              <dt className="text-muted">Graph API</dt>
              <dd className="text-fg-2 tabular-nums">{overview?.graphApiVersion ?? '–'}</dd>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
