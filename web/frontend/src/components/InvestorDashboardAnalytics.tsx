import { useMemo } from 'react';
import { donorAnalytics } from '../utils/donorAnalytics.ts';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from 'recharts';
import { TrendingUp, RefreshCw, HeartHandshake } from 'lucide-react';
import type { CapitalOverview } from '../types/investor.types';
import type { InvestmentHistoryItem } from '../api/investor.api';

interface Props {
  data: CapitalOverview;
  investments: InvestmentHistoryItem[];
}

export function InvestorDashboardAnalytics({investments}: Props) {
  // Formateador de moneda
  const formatCurrency = (val: number) => {
    const formatted = new Intl.NumberFormat('es-BO', {
      maximumFractionDigits: 2,
    }).format(val);
    return `Bs. ${formatted}`;
  };

  const analytics = useMemo(() => donorAnalytics(investments), [investments]);
  const timelineData = analytics.timeline;

  const cardClass = "relative overflow-hidden bg-white/80 backdrop-blur-xl border border-white rounded-[24px] p-6 shadow-[0_8px_30px_color-mix(in_srgb,var(--neutral-black)_2%,transparent)] hover:shadow-[0_15px_30px_color-mix(in_srgb,var(--neutral-black)_6%,transparent)] hover:-translate-y-1 transition-all duration-300 flex flex-col group";
  const labelClass = "text-[11px] font-black text-slate-400 tracking-widest mt-auto group-hover:text-[var(--brand-green)] transition-colors";
  const valueClass = "text-2xl font-black text-[var(--neutral-900)] tracking-tighter mt-4 mb-1";


  return (
    <div className="flex flex-col gap-8 font-['Plus Jakarta Sans',sans-serif] animate-in fade-in duration-500">
      
      {/* ── METRICS GRID ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        
        {/* Ticket Promedio */}
        <div className={cardClass}>
          <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-[var(--brand-green-50)] group-hover:text-[var(--brand-green)] transition-colors duration-300">
            <TrendingUp size={20} strokeWidth={2.5} />
          </div>
          <div className={valueClass}>
            {formatCurrency(analytics.average)}
          </div>
          <div className={labelClass}>Aporte promedio</div>
          <p className="mt-2 text-sm text-slate-500">Promedio de tus aportes que siguen confirmados.</p>
        </div>

        {/* Reembolsado (All or Nothing) */}
        <div className={cardClass}>
          <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-red-50 group-hover:text-red-500 transition-colors duration-300">
            <RefreshCw size={20} strokeWidth={2.5} />
          </div>
          <div className={`${valueClass} ${analytics.refunded > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
            {formatCurrency(analytics.refunded)}
          </div>
          <div className={labelClass}>Reembolsos recibidos</div>
          <p className="mt-2 text-sm text-slate-500">Importe devuelto por aportes reembolsados total o parcialmente.</p>
        </div>

      </div>

      {/* ── CHARTS ROW ── */}
      <div className="w-full">
        
        {/* Gráfico de Evolución Temporal (acumulado) */}
        <div className="w-full bg-white/80 backdrop-blur-xl border border-white rounded-[32px] p-6 md:p-8 shadow-[0_8px_30px_color-mix(in_srgb,var(--neutral-black)_2%,transparent)] flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-6">
            <div>
              <h3 className="text-base font-bold text-[var(--neutral-900)]">Aportes confirmados acumulados</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">Cada punto suma los aportes que siguen confirmados hasta ese día. Los reembolsados se muestran por separado.</p>
              <p className="mt-1 text-sm text-slate-500">No representa ganancias ni rendimiento financiero. Fechas según la hora de Bolivia.</p>
            </div>
          </div>

          {timelineData.length === 0 ? <div className="py-8 text-center text-slate-500">
            <HeartHandshake size={32} className="mx-auto mb-3 text-[var(--brand-green)]" aria-hidden="true" />
            <p>Todavía no tienes aportes confirmados para mostrar en la gráfica.</p>
          </div> : <>
          <p className="mb-2 text-xs font-semibold text-slate-500">Total acumulado en bolivianos (Bs.) · Fecha del aporte</p>
          <div className="flex-1 min-h-[260px] min-w-0 w-full">
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={timelineData} margin={{ top: 10, right: 10, left: 0, bottom: 15 }}>
                <defs>
                  <linearGradient id="colorInvestorAccumulated" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--brand-green)" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="var(--brand-green)" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--neutral-100)" />
                <XAxis
                  dataKey="date"
                  minTickGap={30}
                  interval="preserveStartEnd"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--neutral-400)', fontSize: 10, fontWeight: 700 }}
                />
                <YAxis
                  width={90}
                  domain={[0, 'auto']}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => `Bs. ${val.toLocaleString('es-BO')}`}
                  tick={{ fill: 'var(--neutral-400)', fontSize: 10, fontWeight: 700 }}
                />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: 'var(--neutral-900)',
                    border: 'none',
                    borderRadius: '16px',
                    color: 'var(--neutral-white)',
                    fontFamily: "'Plus Jakarta Sans', sans-serif"
                  }}
                  formatter={(value) => [
                    `Bs. ${(value ?? 0).toLocaleString('es-BO')}`,
                    'Total confirmado hasta este día'
                  ]}
                  labelStyle={{ fontWeight: 900, color: 'var(--brand-green)', textTransform: 'none', fontSize: 10, letterSpacing: '0.1em' }}
                />
                <Area
                  type="stepAfter"
                  dot={{ r: 4 }}
                  dataKey="acumulado"
                  stroke="var(--brand-green)"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#colorInvestorAccumulated)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-semibold text-green-800">Ver datos de la gráfica</summary>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Aportes confirmados por día, en bolivianos</caption>
                <thead className="bg-slate-50"><tr><th className="p-3">Fecha</th><th className="p-3">Aportes del día</th><th className="p-3">Total acumulado</th></tr></thead>
                <tbody>{timelineData.map(day => <tr key={day.date} className="border-t border-slate-100"><td className="p-3">{day.date}</td><td className="p-3 whitespace-nowrap">{formatCurrency(day.monto)}</td><td className="p-3 whitespace-nowrap">{formatCurrency(day.acumulado)}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
          </>
          }
        </div>

      </div>

    </div>
  );
}
