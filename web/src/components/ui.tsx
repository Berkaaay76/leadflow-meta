import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

import type { FetchStatus, Lead } from '../lib/api';
import { campaignStyle, cn } from '../lib/campaign-style';
import { initials, UNASSIGNED_REASONS } from '../lib/format';

export function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CampaignBadge({ lead, campaignKeys }: { lead: Lead; campaignKeys: string[] }) {
  const style = campaignStyle(lead.campaignKey, campaignKeys);
  return (
    <Badge className={style.badge}>
      <span className={cn('size-1.5 shrink-0 rounded-full', style.dot)} aria-hidden />
      <span className="truncate">{lead.campaignName ?? 'Nicht zugeordnet'}</span>
    </Badge>
  );
}

export function UnassignedReason({ lead }: { lead: Lead }) {
  if (!lead.unassignedReason) return null;
  return (
    <span className="text-xs text-amber-700">
      {UNASSIGNED_REASONS[lead.unassignedReason].label}
    </span>
  );
}

const FETCH_STATUS: Record<
  FetchStatus,
  { label: string; description: string; className: string; icon: ReactNode }
> = {
  fetched: {
    label: 'Vollständig',
    description: 'Alle Formularangaben wurden von Meta abgerufen.',
    className: 'text-emerald-700',
    icon: <CircleCheck className="size-4" aria-hidden />,
  },
  pending: {
    label: 'Wird abgerufen',
    description: 'Die Formularangaben werden gerade von Meta abgerufen.',
    className: 'text-slate-500',
    icon: <LoaderCircle className="size-4 animate-spin" aria-hidden />,
  },
  failed: {
    label: 'Fehlgeschlagen',
    description: 'Die Formularangaben konnten nicht von Meta abgerufen werden.',
    className: 'text-rose-700',
    icon: <CircleAlert className="size-4" aria-hidden />,
  },
};

export function FetchStatusLabel({ status }: { status: FetchStatus }) {
  const { label, description, className, icon } = FETCH_STATUS[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap',
        className,
      )}
      title={description}
    >
      {icon}
      {label}
    </span>
  );
}

const AVATAR_COLORS = [
  'bg-indigo-100 text-indigo-700',
  'bg-emerald-100 text-emerald-700',
  'bg-sky-100 text-sky-700',
  'bg-fuchsia-100 text-fuchsia-700',
  'bg-amber-100 text-amber-800',
  'bg-rose-100 text-rose-700',
];

export function Avatar({ name, size = 'md' }: { name: string | null; size?: 'md' | 'lg' }) {
  const hash = [...(name ?? '?')].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        size === 'lg' ? 'size-12 text-base' : 'size-9 text-xs',
        name ? AVATAR_COLORS[hash % AVATAR_COLORS.length] : 'bg-slate-100 text-slate-400',
      )}
    >
      {initials(name)}
    </span>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-slate-900 text-white shadow-sm hover:bg-slate-800',
  secondary: 'bg-white text-slate-700 ring-1 ring-slate-200 shadow-sm hover:bg-slate-50',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-500',
};

export function Button({
  variant = 'secondary',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/**
 * Seitenpanel auf dem Desktop, Bottom Sheet auf dem Handy. Nutzt das native `<dialog>`:
 * Fokus-Falle, Escape zum Schließen und Barrierefreiheit kommen vom Browser.
 */
export function Sheet({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Fokus auf das Panel statt auf den ersten Button (sonst leuchtet „Schließen“ auf).
      dialog.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        'fixed m-0 overflow-hidden bg-white p-0 text-slate-900 shadow-2xl outline-none',
        // Handy: von unten
        'mt-auto max-h-[92dvh] w-full max-w-full rounded-t-3xl open:animate-slide-in-up',
        // Desktop: von rechts
        'sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:w-[32rem] sm:rounded-none sm:rounded-l-3xl sm:open:animate-slide-in-right',
      )}
    >
      {open && children}
    </dialog>
  );
}
