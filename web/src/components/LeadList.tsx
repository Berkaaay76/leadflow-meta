import { ChevronRight, Mail, Phone } from 'lucide-react';

import type { Lead } from '../lib/api';
import { cn } from '../lib/campaign-style';
import { formatDateTime, formatRelative } from '../lib/format';
import { Avatar, CampaignBadge, FetchStatusLabel, UnassignedReason } from './ui';

interface LeadListProps {
  leads: Lead[];
  campaignKeys: string[];
  now: Date;
  highlighted: Set<number>;
  onSelect: (lead: Lead) => void;
}

/** Tabelle ab Tablet-Breite, Karten auf dem Handy. */
export function LeadList(props: LeadListProps) {
  return (
    <>
      <LeadTable {...props} />
      <LeadCards {...props} />
    </>
  );
}

function LeadTable({ leads, campaignKeys, now, highlighted, onSelect }: LeadListProps) {
  return (
    <div className="hidden overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80 md:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500">
          <tr>
            <th scope="col" className="w-[19%] py-3 pr-3 pl-5 font-medium">
              Name
            </th>
            <th scope="col" className="w-[21%] px-3 py-3 font-medium">
              Kontakt
            </th>
            <th scope="col" className="hidden w-[16%] px-3 py-3 font-medium lg:table-cell">
              Formular
            </th>
            <th scope="col" className="w-[18%] px-3 py-3 font-medium">
              Kampagne
            </th>
            <th scope="col" className="w-[12%] px-3 py-3 font-medium">
              Eingang
            </th>
            <th scope="col" className="w-[14%] py-3 pr-5 pl-3 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {leads.map((lead) => (
            <tr
              key={lead.id}
              onClick={() => onSelect(lead)}
              className={cn(
                'cursor-pointer transition-colors hover:bg-slate-50',
                highlighted.has(lead.id) && 'animate-highlight',
              )}
            >
              <td className="py-3.5 pr-3 pl-5">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={lead.fullName} />
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(lead);
                    }}
                    className="truncate font-medium text-slate-900 hover:text-indigo-600"
                  >
                    {lead.fullName ?? <span className="text-slate-400 italic">Name unbekannt</span>}
                  </button>
                </div>
              </td>
              <td className="px-3 py-3.5">
                <div className="truncate text-slate-700">{lead.email ?? '–'}</div>
                <div className="truncate text-xs text-slate-500 tabular-nums">
                  {lead.phone ?? ''}
                </div>
              </td>
              <td className="hidden px-3 py-3.5 lg:table-cell">
                <div className="line-clamp-2 text-slate-700" title={lead.formName ?? lead.formId}>
                  {lead.formName ?? <span className="text-slate-500">Formular {lead.formId}</span>}
                </div>
              </td>
              <td className="px-3 py-3.5">
                <div className="flex flex-col items-start gap-1">
                  <CampaignBadge lead={lead} campaignKeys={campaignKeys} />
                  <UnassignedReason lead={lead} />
                </div>
              </td>
              <td className="px-3 py-3.5">
                <time
                  dateTime={lead.receivedAt}
                  title={formatDateTime(lead.receivedAt)}
                  className="text-slate-600"
                >
                  {formatRelative(lead.receivedAt, now)}
                </time>
              </td>
              <td className="py-3.5 pr-5 pl-3">
                <FetchStatusLabel status={lead.fetchStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LeadCards({ leads, campaignKeys, now, highlighted, onSelect }: LeadListProps) {
  return (
    <ul className="space-y-3 md:hidden">
      {leads.map((lead) => (
        <li key={lead.id}>
          <button
            type="button"
            onClick={() => onSelect(lead)}
            className={cn(
              'w-full rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/80 transition active:bg-slate-50',
              highlighted.has(lead.id) && 'animate-highlight',
            )}
          >
            <div className="flex items-start gap-3">
              <Avatar name={lead.fullName} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate font-medium text-slate-900">
                    {lead.fullName ?? <span className="text-slate-400 italic">Name unbekannt</span>}
                  </p>
                  <time dateTime={lead.receivedAt} className="shrink-0 text-xs text-slate-500">
                    {formatRelative(lead.receivedAt, now)}
                  </time>
                </div>
                <div className="mt-1 space-y-0.5 text-sm text-slate-600">
                  {lead.email && (
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                      <span className="truncate">{lead.email}</span>
                    </p>
                  )}
                  {lead.phone && (
                    <p className="flex items-center gap-1.5 tabular-nums">
                      <Phone className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                      {lead.phone}
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <CampaignBadge lead={lead} campaignKeys={campaignKeys} />
                <UnassignedReason lead={lead} />
              </div>
              {lead.fetchStatus === 'fetched' ? (
                <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
              ) : (
                <FetchStatusLabel status={lead.fetchStatus} />
              )}
            </div>
            <p className="mt-2 truncate text-xs text-slate-500">
              {lead.formName ?? `Formular ${lead.formId}`}
            </p>
          </button>
        </li>
      ))}
    </ul>
  );
}
