import { RefreshCw } from 'lucide-react';
import type { MouseEventHandler } from 'react';

interface Props {
  label: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
  refreshing?: boolean;
  disabled?: boolean;
  className?: string;
}

export function RefreshButton({ label, onClick, refreshing = false, disabled = false, className = '' }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-busy={refreshing || undefined}
      disabled={disabled || refreshing}
      onClick={onClick}
      className={`inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 disabled:cursor-default disabled:opacity-50 ${className}`}
    >
      <RefreshCw size={18} aria-hidden="true" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
    </button>
  );
}
