import { Info } from 'lucide-react';

interface Props {
  text: string;
  alignToLabel?: boolean;
}

export function InfoHint({ text, alignToLabel = false }: Props) {
  return (
    <span className={`group inline-flex items-center ${alignToLabel ? 'shrink-0' : 'relative'}`}>
      <Info size={14} className="text-slate-400 hover:text-[var(--brand-green)] cursor-help transition-colors" />
      <span className={`pointer-events-none absolute top-full z-30 mt-2 w-56 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white opacity-0 shadow-xl transition-opacity group-hover:opacity-100 ${alignToLabel ? 'left-0 max-w-full' : 'left-1/2 -translate-x-1/2'}`}>
        {text}
      </span>
    </span>
  );
}
