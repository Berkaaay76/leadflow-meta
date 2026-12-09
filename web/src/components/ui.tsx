import { ChevronDown, CircleAlert, CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react';
import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

import type { FetchStatus, Lead } from '../lib/api';
import { initials, UNASSIGNED_REASONS } from '../lib/format';
import { cn, seriesFor, type Series } from '../lib/series';

// --- Flächen --------------------------------------------------------------------------

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section className={cn('rounded-xl border border-line bg-surface shadow-card', className)}>
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 px-5 pt-4 pb-3', className)}>
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// --- Schaltflächen --------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-fg text-bg shadow-xs hover:bg-fg/85',
  secondary: 'border border-line bg-surface text-fg shadow-xs hover:bg-surface-2',
  ghost: 'text-fg-2 hover:bg-surface-2 hover:text-fg',
  danger: 'bg-rose-600 text-white shadow-xs hover:bg-rose-500',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-[13px]',
  md: 'h-9 gap-2 rounded-lg px-3.5 text-sm',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg [&_svg]:size-4',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn('relative inline-flex', className)}>
      <select
        className="h-9 w-full appearance-none rounded-lg border border-line bg-surface pr-9 pl-3 text-sm text-fg shadow-xs transition-colors hover:bg-surface-2 focus:outline-none focus-visible:border-accent"
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-faint"
        aria-hidden
      />
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-surface-2 px-1 font-sans text-[11px] font-medium text-muted">
      {children}
    </kbd>
  );
}

// --- Kennzeichnungen ------------------------------------------------------------------

export function Dot({ className }: { className: string }) {
  return (
    <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', className)} />
  );
}

/** Kampagne als ruhige, neutrale Plakette mit Farbpunkt; „nicht zugeordnet“ als Warnung. */
export function CampaignBadge({ lead, series }: { lead: Lead; series: Series[] }) {
  if (!lead.campaignKey) {
    return (
      <span
        className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-amber-800 dark:text-amber-300"
        title={lead.unassignedReason ? UNASSIGNED_REASONS[lead.unassignedReason].label : undefined}
      >
        <TriangleAlert className="size-3 shrink-0" aria-hidden />
        <span className="truncate">Nicht zugeordnet</span>
      </span>
    );
  }
  const entry = seriesFor(lead.campaignKey, series);
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-0.5 text-xs font-medium whitespace-nowrap text-fg-2">
      <Dot className={entry.dot} />
      <span className="truncate">{lead.campaignName}</span>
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
    className: 'text-emerald-700 dark:text-emerald-400',
    icon: <CircleCheck className="size-3.5" aria-hidden />,
  },
  pending: {
    label: 'Wird abgerufen',
    description: 'Die Formularangaben werden gerade von Meta abgerufen.',
    className: 'text-muted',
    icon: <LoaderCircle className="size-3.5 animate-spin" aria-hidden />,
  },
  failed: {
    label: 'Fehlgeschlagen',
    description: 'Die Formularangaben konnten nicht von Meta abgerufen werden.',
    className: 'text-rose-700 dark:text-rose-400',
    icon: <CircleAlert className="size-3.5" aria-hidden />,
  },
};

export function FetchStatusLabel({ status }: { status: FetchStatus }) {
  const { label, description, className, icon } = FETCH_STATUS[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
      title={description}
    >
      {icon}
      {label}
    </span>
  );
}

const AVATAR_TONES = [
  'bg-blue-500/12 text-blue-700 dark:text-blue-300',
  'bg-teal-500/12 text-teal-700 dark:text-teal-300',
  'bg-violet-500/12 text-violet-700 dark:text-violet-300',
  'bg-orange-500/12 text-orange-700 dark:text-orange-300',
  'bg-pink-500/12 text-pink-700 dark:text-pink-300',
  'bg-sky-500/12 text-sky-700 dark:text-sky-300',
];

export function Avatar({ name, size = 'md' }: { name: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const hash = [...(name ?? '?')].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight',
        size === 'lg' ? 'size-11 text-sm' : size === 'sm' ? 'size-7 text-[11px]' : 'size-8 text-xs',
        name ? AVATAR_TONES[hash % AVATAR_TONES.length] : 'bg-surface-3 text-faint',
      )}
    >
      {initials(name)}
    </span>
  );
}

// --- Rückmeldungen --------------------------------------------------------------------

export function Banner({
  tone,
  title,
  children,
  action,
}: {
  tone: 'error' | 'warning' | 'info';
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const styles = {
    error: {
      box: 'border-rose-500/25 bg-rose-500/[0.06]',
      icon: <CircleAlert className="size-4 text-rose-600 dark:text-rose-400" aria-hidden />,
    },
    warning: {
      box: 'border-amber-500/30 bg-amber-500/[0.07]',
      icon: <TriangleAlert className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />,
    },
    info: {
      box: 'border-line bg-surface',
      icon: <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />,
    },
  }[tone];

  return (
    <div
      role="status"
      className={cn(
        'flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center',
        styles.box,
      )}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="mt-0.5 shrink-0">{styles.icon}</span>
        <div className="min-w-0 text-[13px]">
          <p className="font-medium text-fg">{title}</p>
          {children && <p className="mt-0.5 break-words text-muted">{children}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 gap-2 pl-7 sm:pl-0">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-md bg-surface-3/70', className)} />;
}

// --- Overlay --------------------------------------------------------------------------

/**
 * Seitenpanel (rechts), Navigationsleiste (links) oder Bottom Sheet auf dem Handy.
 * Nutzt das native `<dialog>`: Fokus-Falle, Escape und Barrierefreiheit kommen vom Browser.
 */
export function Sheet({
  open,
  onClose,
  labelledBy,
  side = 'right',
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  side?: 'right' | 'left';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Fokus auf das Panel statt auf den ersten Button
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
        'fixed m-0 max-w-full overflow-hidden border-line bg-surface p-0 text-fg shadow-pop outline-none',
        side === 'right'
          ? cn(
              'mt-auto max-h-[92dvh] w-full rounded-t-2xl border-t open:animate-slide-in-up',
              'sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:w-[30rem] sm:rounded-none sm:border-t-0 sm:border-l sm:open:animate-slide-in-right',
            )
          : 'h-dvh max-h-dvh w-72 border-r open:animate-slide-in-left',
      )}
    >
      {open && children}
    </dialog>
  );
}

export function SheetHandle() {
  return (
    <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
      <span className="h-1 w-9 rounded-full bg-line-strong" />
    </div>
  );
}
