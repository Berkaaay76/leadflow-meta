import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';

import type { Toast } from '../lib/dashboard-context';
import { IconButton } from './ui';

const ICONS = {
  success: <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />,
  info: <Info className="size-4 text-muted" aria-hidden />,
  error: <CircleAlert className="size-4 text-rose-600 dark:text-rose-400" aria-hidden />,
};

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:right-6 sm:bottom-6 sm:left-auto"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-start gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-pop"
        >
          <span className="mt-0.5">{ICONS[toast.tone]}</span>
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="font-medium text-fg">{toast.title}</p>
            {toast.text && <p className="mt-0.5 text-muted">{toast.text}</p>}
          </div>
          <IconButton
            label="Hinweis schließen"
            onClick={() => onDismiss(toast.id)}
            className="-m-1 size-7"
          >
            <X />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
