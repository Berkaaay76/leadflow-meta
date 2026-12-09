import { ChevronRight, Mail, Phone } from 'lucide-react';

import type { Lead } from '../lib/api';
import { formatDateTime, formatRelative, UNASSIGNED_REASONS } from '../lib/format';
import { cn, type Series } from '../lib/series';
import { Avatar, CampaignBadge, FetchStatusLabel } from './ui';

interface LeadTableProps {
  leads: Lead[];
  series: Series[];
  now: Date;
  highlighted: Set<number>;
  onSelect: (lead: Lead) => void;
  /** Kompakt für die Übersicht: ohne Kontakt- und Formularspalte */
  compact?: boolean;
}

/** Tabelle ab Tablet-Breite, Liste auf dem Handy. */
export function LeadTable(props: LeadTableProps) {
  return (
    <>
      <Table {...props} />
      <MobileList {...props} />
    </>
  );
}

function Name({ lead }: { lead: Lead }) {
  return lead.fullName ? (
    <>{lead.fullName}</>
  ) : (
    <span className="font-normal text-faint italic">
      {lead.fetchStatus === 'pending' ? 'Wird geladen …' : 'Name unbekannt'}
    </span>
  );
}

function Table({ leads, series, now, highlighted, onSelect, compact }: LeadTableProps) {
  return (
    <div className="hidden md:block">
      <table className="w-full table-fixed text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            <th
              scope="col"
              className={cn('py-2.5 pr-3 pl-5 font-medium', compact ? 'w-[34%]' : 'w-[21%]')}
            >
              Name
            </th>
            {!compact && (
              <th scope="col" className="w-[23%] px-3 py-2.5 font-medium">
                Kontakt
              </th>
            )}
            {!compact && (
              <th scope="col" className="hidden w-[17%] px-3 py-2.5 font-medium xl:table-cell">
                Formular
              </th>
            )}
            <th
              scope="col"
              className={cn('px-3 py-2.5 font-medium', compact ? 'w-[30%]' : 'w-[19%]')}
            >
              Kampagne
            </th>
            <th
              scope="col"
              className={cn('px-3 py-2.5 font-medium', compact ? 'w-[18%]' : 'w-[11%]')}
            >
              Eingang
            </th>
            <th
              scope="col"
              className={cn('py-2.5 pr-5 pl-3 font-medium', compact ? 'w-[18%]' : 'w-[13%]')}
            >
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {leads.map((lead) => (
            <tr
              key={lead.id}
              onClick={() => onSelect(lead)}
              className={cn(
                'group cursor-pointer transition-colors hover:bg-surface-2/70',
                highlighted.has(lead.id) && 'animate-highlight',
              )}
            >
              <td className="py-3 pr-3 pl-5">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={lead.fullName} size="sm" />
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(lead);
                    }}
                    className="truncate font-medium text-fg group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4"
                  >
                    <Name lead={lead} />
                  </button>
                </div>
              </td>
              {!compact && (
                <td className="px-3 py-3">
                  <div className="truncate text-fg-2">{lead.email ?? '–'}</div>
                  {lead.phone && (
                    <div className="truncate text-xs text-muted tabular-nums">{lead.phone}</div>
                  )}
                </td>
              )}
              {!compact && (
                <td className="hidden px-3 py-3 xl:table-cell">
                  <div className="line-clamp-2 text-fg-2" title={lead.formName ?? lead.formId}>
                    {lead.formName ?? (
                      <span className="text-muted tabular-nums">ID {lead.formId}</span>
                    )}
                  </div>
                </td>
              )}
              <td className="px-3 py-3">
                <div className="flex flex-col items-start gap-1">
                  <CampaignBadge lead={lead} series={series} />
                  {lead.unassignedReason && !compact && (
                    <span className="text-xs text-muted">
                      {UNASSIGNED_REASONS[lead.unassignedReason].label}
                    </span>
                  )}
                </div>
              </td>
              <td className="px-3 py-3">
                <time
                  dateTime={lead.receivedAt}
                  title={formatDateTime(lead.receivedAt)}
                  className="whitespace-nowrap text-muted"
                >
                  {formatRelative(lead.receivedAt, now)}
                </time>
              </td>
              <td className="py-3 pr-5 pl-3">
                <FetchStatusLabel status={lead.fetchStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MobileList({ leads, series, now, highlighted, onSelect }: LeadTableProps) {
  return (
    <ul className="divide-y divide-line md:hidden">
      {leads.map((lead) => (
        <li key={lead.id}>
          <button
            type="button"
            onClick={() => onSelect(lead)}
            className={cn(
              'flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors active:bg-surface-2',
              highlighted.has(lead.id) && 'animate-highlight',
            )}
          >
            <Avatar name={lead.fullName} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-sm font-medium text-fg">
                  <Name lead={lead} />
                </p>
                <time dateTime={lead.receivedAt} className="shrink-0 text-xs text-muted">
                  {formatRelative(lead.receivedAt, now)}
                </time>
              </div>
              <div className="mt-0.5 space-y-0.5 text-[13px] text-muted">
                {lead.email && (
                  <p className="flex items-center gap-1.5 truncate">
                    <Mail className="size-3.5 shrink-0 text-faint" aria-hidden />
                    <span className="truncate">{lead.email}</span>
                  </p>
                )}
                {lead.phone && (
                  <p className="flex items-center gap-1.5 tabular-nums">
                    <Phone className="size-3.5 shrink-0 text-faint" aria-hidden />
                    {lead.phone}
                  </p>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                <CampaignBadge lead={lead} series={series} />
                {lead.fetchStatus !== 'fetched' && <FetchStatusLabel status={lead.fetchStatus} />}
              </div>
            </div>
            <ChevronRight className="mt-2.5 size-4 shrink-0 text-faint" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
