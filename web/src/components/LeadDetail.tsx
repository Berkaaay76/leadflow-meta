import { Check, CircleAlert, Copy, Mail, Phone, RefreshCw, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { Lead } from '../lib/api';
import { CONTACT_FIELDS, fieldLabel, formatDateTime, UNASSIGNED_REASONS } from '../lib/format';
import { Avatar, Button, CampaignBadge, FetchStatusLabel } from './ui';

export function LeadDetail({
  lead,
  campaignKeys,
  onClose,
  onRefetch,
}: {
  lead: Lead;
  campaignKeys: string[];
  onClose: () => void;
  onRefetch: (lead: Lead) => Promise<void>;
}) {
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
    <div className="flex max-h-[92dvh] flex-col sm:h-dvh sm:max-h-dvh">
      {/* Griff für das Bottom Sheet */}
      <div className="flex justify-center pt-3 sm:hidden" aria-hidden>
        <span className="h-1 w-10 rounded-full bg-slate-200" />
      </div>

      <div className="flex items-start gap-4 border-b border-slate-100 px-5 pt-4 pb-5 sm:px-6 sm:pt-6">
        <Avatar name={lead.fullName} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 id="lead-detail-title" className="truncate text-lg font-semibold text-slate-900">
            {lead.fullName ?? 'Name unbekannt'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Eingegangen am {formatDateTime(lead.receivedAt)}
          </p>
          <div className="mt-2">
            <CampaignBadge lead={lead} campaignKeys={campaignKeys} />
          </div>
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

      <div className="flex-1 space-y-7 overflow-y-auto px-5 py-6 sm:px-6">
        {lead.fetchStatus === 'failed' && (
          <div className="rounded-xl bg-rose-50 p-4 ring-1 ring-rose-200/70 ring-inset">
            <div className="flex gap-3">
              <CircleAlert className="mt-0.5 size-5 shrink-0 text-rose-600" aria-hidden />
              <div className="min-w-0">
                <p className="font-medium text-rose-900">
                  Lead-Details konnten nicht abgerufen werden
                </p>
                <p className="mt-1 text-sm break-words text-rose-800">{lead.fetchErrorMessage}</p>
                <Button
                  variant="secondary"
                  className="mt-3"
                  loading={refetching}
                  icon={<RefreshCw className="size-4" aria-hidden />}
                  onClick={refetch}
                >
                  Erneut abrufen
                </Button>
              </div>
            </div>
          </div>
        )}

        <Section title="Kontakt">
          <div className="space-y-2">
            <ContactRow
              icon={<Mail className="size-4" aria-hidden />}
              value={lead.email}
              href={lead.email ? `mailto:${lead.email}` : undefined}
            />
            <ContactRow
              icon={<Phone className="size-4" aria-hidden />}
              value={lead.phone}
              href={lead.phone ? `tel:${lead.phone.replace(/\s/g, '')}` : undefined}
            />
          </div>
        </Section>

        {answers.length > 0 && (
          <Section title="Antworten im Formular">
            <dl className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200/80">
              {answers.map((field) => (
                <div key={field.name} className="px-4 py-3">
                  <dt className="text-xs font-medium text-slate-500">{fieldLabel(field.name)}</dt>
                  <dd className="mt-0.5 text-sm break-words text-slate-900">
                    {field.values.join(', ') || '–'}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        <Section title="Zuordnung">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            <Term>Kampagne</Term>
            <dd className="text-slate-900">{lead.campaignName ?? 'Nicht zugeordnet'}</dd>
            <Term>Formular</Term>
            <dd className="text-slate-900">
              {lead.formName ?? 'Unbekanntes Formular'}
              <span className="block text-xs text-slate-500 tabular-nums">ID {lead.formId}</span>
            </dd>
            <Term>Seite</Term>
            <dd className="text-slate-900 tabular-nums">{lead.pageId}</dd>
          </dl>
          {lead.unassignedReason && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200/70 ring-inset">
              <span className="font-medium">
                {UNASSIGNED_REASONS[lead.unassignedReason].label}:{' '}
              </span>
              {UNASSIGNED_REASONS[lead.unassignedReason].explanation}
            </p>
          )}
        </Section>

        <details className="group">
          <summary className="cursor-pointer text-xs font-semibold tracking-wide text-slate-500 uppercase select-none hover:text-slate-700">
            Technische Details
          </summary>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            <Term>Lead-ID</Term>
            <dd className="break-all text-slate-900 tabular-nums">{lead.leadgenId}</dd>
            <Term>Status</Term>
            <dd>
              <FetchStatusLabel status={lead.fetchStatus} />
            </dd>
            <Term>Abrufversuche</Term>
            <dd className="text-slate-900 tabular-nums">{lead.fetchAttempts}</dd>
            {lead.metaCreatedAt && (
              <>
                <Term>Erstellt bei Meta</Term>
                <dd className="text-slate-900">{formatDateTime(lead.metaCreatedAt)}</dd>
              </>
            )}
            <Term>Anzeige</Term>
            <dd className="text-slate-900">{lead.adId ?? 'keine (organisch / Test-Lead)'}</dd>
          </dl>
        </details>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-xs font-semibold tracking-wide text-slate-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Term({ children }: { children: ReactNode }) {
  return <dt className="text-slate-500">{children}</dt>;
}

function ContactRow({
  icon,
  value,
  href,
}: {
  icon: ReactNode;
  value: string | null;
  href: string | undefined;
}) {
  const [copied, setCopied] = useState(false);

  if (!value) {
    return (
      <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400 ring-1 ring-slate-200/80">
        {icon} nicht angegeben
      </div>
    );
  }

  const copy = async () => {
    await navigator.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex items-center gap-1 rounded-xl ring-1 ring-slate-200/80">
      <a
        href={href}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-l-xl px-3 py-2.5 text-sm text-slate-900 transition-colors hover:bg-slate-50 hover:text-indigo-600"
      >
        <span className="text-slate-400">{icon}</span>
        <span className="truncate tabular-nums">{value}</span>
      </a>
      <button
        type="button"
        onClick={copy}
        className="mr-1 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        aria-label={copied ? 'Kopiert' : 'Kopieren'}
        title={copied ? 'Kopiert' : 'Kopieren'}
      >
        {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
