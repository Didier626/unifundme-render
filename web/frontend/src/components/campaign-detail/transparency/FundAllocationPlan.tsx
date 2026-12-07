import {useCallback} from 'react';
import type {FundingPlanItem} from '../../../types/campaign.types';
import {fetchPublicFundingPlan} from '../../../api/public-campaigns.api';
import {useAsyncResource} from '../../../hooks/useAsyncResource';
import {RequestErrorNotice} from '../../RequestErrorNotice';
import {formatBudgetMoney,fundingPlanPercentage,fundingPlanTotals,orderFundingPlan} from '../../../utils/fundingPlan';

export function FundAllocationPlan({campaignId,goalAmount,currency='BOB'}:{campaignId:string;goalAmount:number;currency?:string}) {
  const load=useCallback(()=>fetchPublicFundingPlan(campaignId),[campaignId]);
  const resource=useAsyncResource(load,!!campaignId);
  if(resource.loading)return <p role="status" className="p-6">Cargando plan de fondos...</p>;
  if(resource.error)return <RequestErrorNotice error={resource.error} fallback="No se pudo cargar el plan de fondos." onRetry={resource.retry}/>;
  return <FundingPlanSummary items={resource.data??[]} goalAmount={goalAmount} currency={currency}/>;
}

export function FundingPlanSummary({items,goalAmount,currency='BOB'}:{items:FundingPlanItem[];goalAmount:number;currency?:string}) {
  if(!items.length)return <p className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-600">Todavía no se ha registrado un plan de fondos para esta campaña.</p>;
  const totals=fundingPlanTotals(items,goalAmount);
  return <section aria-label="Plan de utilización de fondos" className="space-y-4">
    <header className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
      <h3 className="text-xl font-bold text-[var(--neutral-900)]">Plan de utilización de fondos</h3>
      <p className="text-sm text-slate-600">Uso previsto de los fondos, registrado por el emprendedor. Este presupuesto no representa gastos realizados ni transferencias de dinero.</p>
      <dl className="grid gap-4 sm:grid-cols-3 text-sm">
        <div><dt className="text-slate-500">Meta de recaudación</dt><dd className="font-bold">{formatBudgetMoney(goalAmount,currency)}</dd></div>
        <div><dt className="text-slate-500">Total planificado</dt><dd className="font-bold">{formatBudgetMoney(totals.totalCents,currency)}</dd></div>
        <div><dt className="text-slate-500">{totals.remaining<0?'Exceso sobre la meta':'Pendiente de asignar'}</dt><dd className="font-bold">{formatBudgetMoney(totals.remainingCents<0n?-totals.remainingCents:totals.remainingCents,currency)}</dd></div>
      </dl>
      <p className="font-semibold">El plan cubre {totals.percentage}% de la meta.</p>
      {totals.remaining>0 && <p className="text-sm text-slate-600">El presupuesto registrado es parcial.</p>}
      {totals.remaining<0 && <p className="text-sm text-amber-800">El presupuesto registrado supera la meta. El propietario debe revisar sus partidas.</p>}
    </header>
    <div className="grid gap-4 sm:grid-cols-2">
      {orderFundingPlan(items).map(item=><article key={item.id} aria-label={item.category} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h4 className="text-lg font-bold text-[var(--neutral-900)]">{item.category}</h4>
        {item.description && <p className="whitespace-pre-wrap text-sm text-slate-600">{item.description}</p>}
        <p className="font-semibold">Monto planificado: {formatBudgetMoney(item.amount,currency)}</p>
        <p className="text-sm text-slate-600">{fundingPlanPercentage(item.amount,goalAmount)}% de la meta</p>
      </article>)}
    </div>
    <p className="text-sm text-slate-600">Los porcentajes se calculan respecto de la meta y se redondean a dos decimales. Los movimientos reales se consultan en auditoría y movimientos.</p>
  </section>;
}
