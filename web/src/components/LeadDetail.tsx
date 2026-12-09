import {
  CircleAlert,
  Copy,
  Check,
  FileText,
  Mail,
  Phone,
  RefreshCw,
  X,
  Webhook,
  DownloadCloud,
  Megaphone,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { Lead } from '../lib/api';
import {
  answerLabel,
  CONTACT_FIELDS,
  fieldLabel,
  formatDateTime,
  formatRelative,
  UNASSIGNED_REASONS,
} from '../lib/format';
import { cn, type Series } from '../lib/series';
import { Avatar, Button, CampaignBadge, FetchStatusLabel, IconButton, SheetHandle } from './ui';

interface LeadDetailProps {
  lead: Lead;
  series: Series[];
  now: Date;
  onClose: () => void;
  onRefetch: (lead: Lead) => Promise<void>;
}

/** Inhalt des Seitenpanels: alles zu einem Lead, nach Wichtigkeit geordnet. */
export function LeadDetail({ lead, series, now, onClose, onRefetch }: LeadDetailProps) {
  const [refetching, setRefetching] = useState(false);
  const answers = lead.fieldData.filter((field) => !CONTACT_FIELDS.has(field.name));

  const refetch = async () => {
    setRefetching(true);
    try {
      await onRefetch(lead);
    } finally {
      setRefetching(false);
    }
  };

  return (
    <div className="flex h-full max-h-[inherit] flex-col">
      <SheetHandle />
      <header className="border-b border-line px-5 pt-4 pb-5 sm:px-6 sm:pt-6">
        <div className="flex items-start gap-4">
          <Avatar name={lead.fullName} size="lg" />
          <div className="min-w-0 flex-1 pt-0.5">
            <h2
              id="lead-detail-title"
              className="truncate text-lg font-semibold tracking-tight text-fg"
            >
              {lead.fullName ?? <span className="text-muted">Name unbekannt</span>}
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Eingegangen {formatRelative(lead.receivedAt, now)}
            </p>
          </div>
          <IconButton label="Schließen" onClick={onClose} className="-mt-1 -mr-2">
            <X />
          </IconButton>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <CampaignBadge lead={lead} series={series} />
          <span className="text-line-strong" aria-hidden>
            ·
          </span>
          <FetchStatusLabel status={lead.fetchStatus} />
        </div>
        {(lead.email || lead.phone) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {lead.email && (
              <a
                href={`mailto:${lead.email}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-fg px-3 text-[13px] font-medium text-bg shadow-xs hover:bg-fg/85"
              >
                <Mail className="size-4" aria-hidden />
                E-Mail schreiben
              </a>
            )}
            {lead.phone && (
              <a
                href={`tel:${lead.phone}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium text-fg shadow-xs hover:bg-surface-2"
              >
                <Phone className="size-4" aria-hidden />
                Anrufen
              </a>
            )}
          </div>
        )}
      </header>

      <div className="flex-1 space-y-7 overflow-y-auto px-5 py-6 sm:px-6">
        {lead.fetchStatus === 'failed' && (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-4">
            <div className="flex gap-3">
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden
              />
              <div className="min-w-0 text-[13px]">
                <p className="font-medium text-fg">
                  Formularangaben konnten nicht abgerufen werden
                </p>
                <p className="mt-1 break-words text-fg-2">
                  {lead.fetchErrorMessage ?? 'Unbekannter Fehler beim Abruf.'}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {lead.fetchErrorCode && <>Code {lead.fetchErrorCode} · </>}
                  {lead.fetchAttempts} {lead.fetchAttempts === 1 ? 'Versuch' : 'Versuche'}
                </p>
                <Button
                  size="sm"
                  className="mt-3"
                  icon={<RefreshCw />}
                  loading={refetching}
                  onClick={refetch}
                >
                  Erneut abrufen
                </Button>
              </div>
            </div>
          </div>
        )}

        <Section title="Kontakt">
          <dl className="divide-y divide-line rounded-xl border border-line">
            <CopyRow label="E-Mail" value={lead.email} />
            <CopyRow label="Telefon" value={lead.phone} />
          </dl>
        </Section>

        {answers.length > 0 && (
          <Section title="Antworten aus dem Formular">
            <dl className="space-y-4">
              {answers.map((field) => (
                <div key={field.name}>
                  <dt className="text-xs text-muted">{fieldLabel(field.name)}</dt>
                  <dd className="mt-1 text-[13px] break-words text-fg">
                    {field.values.length ? field.values.map(answerLabel).join(', ') : '–'}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        <Section title="Zuordnung">
          <div className="rounded-xl border border-line p-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
              <dt className="text-muted">Kampagne</dt>
              <dd className="min-w-0 text-fg">{lead.campaignName ?? 'Nicht zugeordnet'}</dd>
              <dt className="text-muted">Formular</dt>
              <dd className="min-w-0 break-words text-fg">{lead.formName ?? '–'}</dd>
            </dl>
            {lead.unassignedReason && (
              <div className="mt-3 rounded-lg bg-amber-500/[0.08] px-3 py-2.5 text-[13px]">
                <p className="font-medium text-amber-800 dark:text-amber-300">
                  {UNASSIGNED_REASONS[lead.unassignedReason].label}
                </p>
                <p className="mt-0.5 text-fg-2">
                  {UNASSIGNED_REASONS[lead.unassignedReason].explanation}
                </p>
              </div>
            )}
          </div>
        </Section>

        <Section title="Verlauf">
          <Timeline lead={lead} />
        </Section>

        <Section title="Technische Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
            <TechRow label="Lead-ID" value={lead.leadgenId} />
            <TechRow label="Formular-ID" value={lead.formId} />
            <TechRow label="Seiten-ID" value={lead.pageId} />
            {lead.adId && <TechRow label="Anzeigen-ID" value={lead.adId} />}
          </dl>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-xs font-medium tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function CopyRow({ label, value }: { label: string; value: string | null }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    await navigator.clipboard.writeText(value).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_500);
  };
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <dt className="w-16 shrink-0 text-xs text-muted">{label}</dt>
      <dd className={cn('min-w-0 flex-1 truncate text-[13px]', value ? 'text-fg' : 'text-faint')}>
        {value ?? 'nicht angegeben'}
      </dd>
      {value && (
        <IconButton
          label={copied ? 'Kopiert' : `${label} kopieren`}
          onClick={copy}
          className="size-7"
        >
          {copied ? <Check className="text-emerald-600" /> : <Copy />}
        </IconButton>
      )}
    </div>
  );
}

function TechRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="truncate font-mono text-fg-2" title={value}>
        {value}
      </dd>
    </>
  );
}

function Timeline({ lead }: { lead: Lead }) {
  const events: Array<{ icon: ReactNode; title: string; time: string | null; tone?: 'error' }> = [
    { icon: <FileText />, title: 'Formular bei Meta ausgefüllt', time: lead.metaCreatedAt },
    { icon: <Webhook />, title: 'Webhook von Meta empfangen', time: lead.receivedAt },
    {
      icon: <Megaphone />,
      title: lead.campaignName
        ? `${lead.campaignName} zugeordnet`
        : 'Als „nicht zugeordnet“ markiert',
      time: lead.receivedAt,
    },
    lead.fetchStatus === 'fetched'
      ? { icon: <DownloadCloud />, title: 'Angaben vollständig abgerufen', time: lead.updatedAt }
      : lead.fetchStatus === 'failed'
        ? {
            icon: <CircleAlert />,
            title: `Abruf fehlgeschlagen (${lead.fetchAttempts}×)`,
            time: lead.updatedAt,
            tone: 'error' as const,
          }
        : { icon: <DownloadCloud />, title: 'Angaben werden abgerufen …', time: null },
  ];

  return (
    <ol className="space-y-0">
      {events.map((event, index) => (
        <li key={event.title} className="relative flex gap-3 pb-4 last:pb-0">
          {index < events.length - 1 && (
            <span aria-hidden className="absolute top-7 bottom-0 left-[13px] w-px bg-line" />
          )}
          <span
            className={cn(
              'relative flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface [&_svg]:size-3.5',
              event.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-muted',
            )}
          >
            {event.icon}
          </span>
          <div className="min-w-0 pt-1">
            <p className="text-[13px] text-fg">{event.title}</p>
            {event.time && (
              <time dateTime={event.time} className="text-xs text-muted">
                {formatDateTime(event.time)}
              </time>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
