import {useCallback, type ReactNode} from 'react';
import type {CampaignMilestone, MilestoneEvidence} from '../../../types/campaign.types';
import {fetchPublicMilestones} from '../../../api/public-campaigns.api';
import {useAsyncResource} from '../../../hooks/useAsyncResource';
import {RequestErrorNotice} from '../../RequestErrorNotice';
import {milestoneDate, milestoneStatusLabels, orderMilestones, safeEvidenceUrl} from '../../../utils/milestones';

export function ProjectMilestones({campaignId}: {campaignId:string}) {
  const load = useCallback(()=>fetchPublicMilestones(campaignId),[campaignId]);
  const resource = useAsyncResource(load,!!campaignId);
  if(resource.loading)return <p role="status" className="p-6">Cargando hitos del proyecto...</p>;
  if(resource.error)return <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar los hitos del proyecto." onRetry={resource.retry}/>;
  return <MilestoneList milestones={resource.data ?? []}/>;
}

export function MilestoneList({milestones,actions,onDownload,downloadDisabled=false}: {
  milestones:CampaignMilestone[];
  actions?:(milestone:CampaignMilestone)=>ReactNode;
  onDownload?:(milestone:CampaignMilestone,evidence:MilestoneEvidence)=>void;
  downloadDisabled?:boolean;
}) {
  if(!milestones.length)return <p className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-600">Todavía no se han registrado hitos para esta campaña.</p>;
  const completed = milestones.filter(item=>item.status==='completed').length;
  const average = Math.round(milestones.reduce((sum,item)=>sum+item.progressPercentage,0)/milestones.length*10)/10;
  return <section className="space-y-4" aria-label="Hitos del proyecto">
    <header className="rounded-2xl border border-slate-200 bg-white p-6">
      <h3 className="text-xl font-bold text-[var(--neutral-900)]">Hitos de ejecución del proyecto</h3>
      <p className="mt-2 text-sm text-slate-600">Avance registrado por el emprendedor. La recaudación no determina el cumplimiento de estas etapas.</p>
      <p className="mt-3 font-semibold">{completed} de {milestones.length} hitos completados · Avance registrado: {average}%</p>
    </header>
    {orderMilestones(milestones).map(milestone=><article key={milestone.id} aria-label={milestone.title} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-lg font-bold text-[var(--neutral-900)]">{milestone.title}</h4>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">{milestoneStatusLabels[milestone.status]}</span>
      </div>
      {milestone.description && <p className="whitespace-pre-wrap text-sm text-slate-600">{milestone.description}</p>}
      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <p>Fecha objetivo: {milestoneDate(milestone.targetDate)}</p>
        <p>Finalización: {milestoneDate(milestone.completedDate)}</p>
        <p>Avance: {milestone.progressPercentage}%</p>
      </div>
      <progress className="w-full accent-[var(--brand-green)]" aria-label={'Avance de '+milestone.title} value={milestone.progressPercentage} max={100}/>
      <div className="space-y-2">
        <h5 className="font-semibold">Evidencias registradas</h5>
        {!milestone.evidenceUrls?.length ? <p className="text-sm text-slate-500">No hay evidencias adjuntas.</p> : <ul className="space-y-2">
          {milestone.evidenceUrls.map((evidence,index)=><li key={evidence.id ?? index} className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="font-semibold">{evidence.title}</p>
            {evidence.description && <p>{evidence.description}</p>}
            {safeEvidenceUrl(evidence.url) && (onDownload && evidence.url.startsWith('/api/v1/campaigns/')
              ? <button type="button" disabled={downloadDisabled} onClick={()=>onDownload(milestone,evidence)} className="action-button mt-2 font-semibold disabled:opacity-50">Descargar evidencia: {evidence.title}</button>
              : <a href={safeEvidenceUrl(evidence.url)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block underline font-semibold">Descargar evidencia: {evidence.title}</a>)}
          </li>)}
        </ul>}
      </div>
      {actions?.(milestone)}
    </article>)}
  </section>;
}
