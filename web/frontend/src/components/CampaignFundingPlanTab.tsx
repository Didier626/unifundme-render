import { RefreshButton } from './RefreshButton';
import { CampaignDisbursementRequests } from './CampaignDisbursementRequests';
import {useCallback,useId,useRef,useState} from 'react';
import type {CreateFundingPlanItemDto,FundingPlanItem} from '../types/campaign.types';
import {getFundingPlanContext,updateCampaignFundingPlan} from '../api/campaign.api';
import {useAsyncResource} from '../hooks/useAsyncResource';
import {RequestErrorNotice} from './RequestErrorNotice';
import {FundingPlanSummary} from './campaign-detail/transparency/FundAllocationPlan';
import {formatBudgetMoney,fundingPlanPercentage,fundingPlanTotals,orderFundingPlan} from '../utils/fundingPlan';

const primary='rounded-xl bg-[var(--neutral-900)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondary='rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';
const input='mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 disabled:opacity-60';

export function CampaignFundingPlanTab({campaignId,adminView=false,requestedMilestoneId}:{campaignId:string;adminView?:boolean;requestedMilestoneId?:string}) {
  const load=useCallback(()=>getFundingPlanContext(campaignId,adminView),[campaignId,adminView]);
  const resource=useAsyncResource(load);
  const context=resource.data;
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState<unknown>(null);
  const lock=useRef(false);
  const canEdit=!!context && !adminView && ['draft','rejected'].includes(context.status);
  async function save(items:CreateFundingPlanItemDto[]) {
    if(lock.current||!canEdit)return;
    lock.current=true;setBusy(true);setFailure(null);
    try {
      await updateCampaignFundingPlan(campaignId,items);
      resource.setData(await load());setEditing(false);
    } catch(error) {setFailure(error);} finally {lock.current=false;setBusy(false);}
  }
  return <section aria-label="Administración del plan de fondos" className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-xl font-bold">Plan de fondos</h3><p className="mt-1 text-sm text-slate-600">Define el uso previsto de la meta de recaudación. El plan se publica junto con la campaña.</p></div>
      <div className="flex flex-wrap gap-3">
        <RefreshButton label="Actualizar plan" onClick={() => { setFailure(null); resource.retry(); }} disabled={busy || editing} refreshing={resource.loading || resource.refreshing} />
        {canEdit && <button type="button" className={primary} disabled={busy||editing||resource.loading||!!resource.error} onClick={()=>{setFailure(null);setEditing(true);}}>{context.items.length?'Editar plan':'Definir plan'}</button>}
      </div>
    </header>
    {failure!==null && <RequestErrorNotice error={failure} fallback="No se pudo confirmar el plan actualizado. Los datos se conservan; puedes reintentar sin duplicar partidas."/>}
    {busy && <p role="status">Guardando y confirmando el plan...</p>}
    {context && !canEdit && <p className="rounded-xl bg-slate-100 p-4 text-sm">{adminView?'Consulta administrativa del presupuesto.':'El plan solo se puede editar cuando la campaña está en borrador o rechazada.'}</p>}
    {editing && context && <FundingPlanEditor items={context.items} goalAmount={context.goalAmount} currency={context.currency} busy={busy} onSave={save} onCancel={()=>{setEditing(false);setFailure(null);}}/>}
    {resource.loading ? <p role="status">Cargando plan de fondos...</p> : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudo cargar el plan de fondos." onRetry={resource.retry}/> : context && <FundingPlanSummary items={context.items} goalAmount={context.goalAmount} currency={context.currency}/>}
    <CampaignDisbursementRequests key={campaignId} campaignId={campaignId} admin={adminView} requestedMilestoneId={requestedMilestoneId} />
  </section>;
}

type DraftItem={id:string;category:string;description:string;amount:string};
const newItem=():DraftItem=>({id:crypto.randomUUID(),category:'',description:'',amount:''});
function FundingPlanEditor({items,goalAmount,currency,busy,onSave,onCancel}:{items:FundingPlanItem[];goalAmount:number;currency:string;busy:boolean;onSave:(items:CreateFundingPlanItemDto[])=>Promise<void>;onCancel:()=>void}) {
  const prefix=useId();
  const [rows,setRows]=useState<DraftItem[]>(()=>items.length?orderFundingPlan(items).map(item=>({id:item.id,category:item.category,description:item.description??'',amount:String(item.amount)})):[newItem()]);
  const totals=fundingPlanTotals(rows.map(row=>({amount:Number(row.amount)})),goalAmount);
  function change(id:string,field:'category'|'description'|'amount',value:string) {setRows(current=>current.map(row=>row.id===id?{...row,[field]:value}:row));}
  function move(index:number,direction:number) {
    setRows(current=>{const copy=[...current];[copy[index],copy[index+direction]]=[copy[index+direction],copy[index]];return copy;});
  }
  return <form aria-label="Editar presupuesto de campaña" className="rounded-2xl border border-green-200 bg-green-50/40 p-5 space-y-5" onSubmit={event=>{
    event.preventDefault();
    void onSave(rows.map((row,index)=>({id:row.id,category:row.category.trim(),description:row.description.trim()||null,amount:Number(row.amount),sortOrder:index})));
  }}>
    <fieldset disabled={busy} className="space-y-4">
      <legend className="font-bold mb-3">Presupuesto de la campaña</legend>
      <p className="text-sm text-slate-600">Los porcentajes se calculan automáticamente. El resumen indica lo que falta asignar o el exceso sobre la meta.</p>
      {totals.remaining<0 && <p className="text-sm text-amber-800">El plan supera la meta. Revisa si debes ajustar las partidas o la meta antes de publicar.</p>}
      {!rows.length && <p>El plan quedará vacío al guardar. Las partidas actuales se retirarán del presupuesto.</p>}
      {rows.map((row,index)=><article key={row.id} aria-label={'Partida '+(index+1)} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h4 className="font-bold">Partida {index+1}</h4>
        <label htmlFor={prefix+row.id+'category'} className="block">Categoría de la partida {index+1}<input id={prefix+row.id+'category'} className={input} required maxLength={150} value={row.category} onChange={e=>change(row.id,'category',e.target.value)}/></label>
        <label htmlFor={prefix+row.id+'description'} className="block">Descripción de la partida {index+1}<textarea id={prefix+row.id+'description'} className={input} maxLength={2000} value={row.description} onChange={e=>change(row.id,'description',e.target.value)}/></label>
        <label htmlFor={prefix+row.id+'amount'} className="block">Monto de la partida {index+1} ({currency})<input id={prefix+row.id+'amount'} type="number" required min="0.01" max="9999999999999.99" step="0.01" className={input} value={row.amount} onChange={e=>change(row.id,'amount',e.target.value)}/></label>
        <p className="text-sm text-slate-600">Porcentaje de la meta: {fundingPlanPercentage(Number(row.amount),goalAmount)}%</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} aria-label={'Subir partida '+(index+1)} disabled={index===0} onClick={()=>move(index,-1)}>Subir</button>
          <button type="button" className={secondary} aria-label={'Bajar partida '+(index+1)} disabled={index===rows.length-1} onClick={()=>move(index,1)}>Bajar</button>
          <button type="button" className={secondary} aria-label={'Quitar partida '+(index+1)} onClick={()=>setRows(current=>current.filter(item=>item.id!==row.id))}>Quitar partida</button>
        </div>
      </article>)}
      <button type="button" className={secondary} disabled={rows.length>=30} onClick={()=>setRows(current=>[...current,newItem()])}>Añadir partida</button>
      <div className="rounded-xl bg-white p-4 text-sm space-y-1">
        <p>Total del borrador: {formatBudgetMoney(totals.totalCents,currency)}</p>
        <p>Meta de la campaña: {formatBudgetMoney(goalAmount,currency)}</p>
        <p>{totals.remaining<0?'Exceso sobre la meta':'Pendiente de asignar'}: {formatBudgetMoney(totals.remainingCents<0n?-totals.remainingCents:totals.remainingCents,currency)}</p>
      </div>
      <div className="flex gap-3"><button type="submit" className={primary}>Guardar plan</button><button type="button" className={secondary} onClick={onCancel}>Cancelar edición del plan</button></div>
    </fieldset>
  </form>;
}
