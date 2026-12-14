import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  direction: 'previous' | 'next';
  disabled?: boolean;
  onClick: () => void;
}

export function PaginationArrow({ direction, disabled, onClick }: Props) {
  const label = direction === 'previous' ? 'Anterior' : 'Siguiente';
  const Icon = direction === 'previous' ? ChevronLeft : ChevronRight;

  return (
    <span className="group/page-arrow relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="grid size-9 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 outline-offset-2 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-green-700 disabled:cursor-default disabled:opacity-40 pointer-coarse:size-11"
      >
        <Icon size={17} strokeWidth={2.5} aria-hidden="true" />
      </button>
      <span aria-hidden="true" className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-semibold text-white group-hover/page-arrow:visible group-focus-within/page-arrow:visible">
        {label}
      </span>
    </span>
  );
}
