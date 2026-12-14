import { RefreshButton } from './RefreshButton';
import {createRequestId} from '../utils/requestId';
import {useCallback, useId, useRef, useState} from 'react';
import type {CampaignMilestone, CreateCampaignMilestoneDto, MilestoneEvidence, MilestoneStatus} from '../types/campaign.types';
import {addCampaignMilestone, deleteCampaignMilestone, fetchMilestoneEvidence, getAdminMilestones, getCampaignMilestones, updateCampaignMilestone, uploadMilestoneEvidence} from '../api/campaign.api';
import {useAsyncResource} from '../hooks/useAsyncResource';
import {RequestErrorNotice} from './RequestErrorNotice';
import {MilestoneList} from './campaign-detail/transparency/ProjectMilestones';
import {milestoneStatusLabels, orderMilestones} from '../utils/milestones';

const inputClass='block w-full rounded-xl border border-slate-300 bg-white p-3 mt-1 disabled:opacity-60';
const buttonClass='rounded-xl bg-[var(--neutral-900)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryClass='rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';

export function CampaignMilestonesTab({campaignId,readOnly=false,collaboration=false}: {campaignId:string;readOnly?:boolean;collaboration?:boolean}) {
  const load=useCallback(()=>collaboration?getCampaignMilestones(campaignId,true):readOnly?getAdminMilestones(campaignId):getCampaignMilestones(campaignId),[campaignId,readOnly,collaboration]);
  const resource=useAsyncResource(load);
  const [editor,setEditor]=useState<CampaignMilestone|'new'|null>(null);
  const [uploadTarget,setUploadTarget]=useState<CampaignMilestone|null>(null);
  const [deleteTarget,setDeleteTarget]=useState<CampaignMilestone|null>(null);
  const [failure,setFailure]=useState<unknown>(null);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  async function run(task:()=>Promise<void>) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setFailure(null);
    try {await task();} catch(error) {setFailure(error);} finally {lock.current=false;setBusy(false);}
  }
  function replace(saved:CampaignMilestone) {
    resource.setData(rows=>orderMilestones([...(rows??[]).filter(item=>item.id!==saved.id),saved]));
  }
  async function save(dto:CreateCampaignMilestoneDto) {
    await run(async()=>{
      const saved=editor && editor!=='new'?await updateCampaignMilestone(campaignId,editor.id,dto,collaboration):await addCampaignMilestone(campaignId,dto,collaboration);
      replace(saved);setEditor(null);
    });
  }
  async function download(milestone:CampaignMilestone,evidence:MilestoneEvidence) {
    await run(async()=>{
      const blob=await fetchMilestoneEvidence(campaignId,milestone.id,evidence.id);
      const url=URL.createObjectURL(blob);
      try {const link=document.createElement('a');link.href=url;link.download=evidence.fileName??evidence.title;document.body.append(link);link.click();link.remove();}
      finally {URL.revokeObjectURL(url);}
    });
  }
  const editing=editor!==null || uploadTarget!==null || deleteTarget!==null;
  return <section className="space-y-5" aria-label="Administración de hitos">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-xl font-bold">Hitos del proyecto</h3><p className="mt-1 text-sm text-slate-600">Registra la ejecución real del proyecto y sus evidencias. Los hitos serán visibles cuando la campaña sea pública.</p></div>
      <div className="flex gap-3">
        <RefreshButton label="Actualizar hitos" onClick={resource.retry} disabled={busy} refreshing={resource.loading || resource.refreshing} />
        {!readOnly && <button type="button" className={buttonClass} disabled={busy || editing || resource.loading || !!resource.error} onClick={()=>{setFailure(null);setEditor('new');}}>Nuevo hito</button>}
      </div>
    </div>
    {failure!==null && <RequestErrorNotice error={failure} fallback="No se pudo completar la operación. Los datos del formulario se conservan; intenta nuevamente."/>}
    {busy && <p role="status">Procesando solicitud...</p>}
    {editor!==null && <MilestoneEditor key={editor==='new'?'new':editor.id} milestone={editor==='new'?null:editor} busy={busy} onSave={save} onCancel={()=>{setEditor(null);setFailure(null);}}/>}
    {uploadTarget && <EvidenceEditor key={uploadTarget.id} milestone={uploadTarget} busy={busy} onCancel={()=>{setUploadTarget(null);setFailure(null);}} onSave={(file,title,description,id)=>run(async()=>{
      replace(await uploadMilestoneEvidence(campaignId,uploadTarget.id,file,title,description,id,collaboration));setUploadTarget(null);
    })}/>}
    {deleteTarget && <div role="group" aria-label="Confirmar eliminación de hito" className="rounded-xl border border-red-200 bg-red-50 p-5 space-y-3">
      <p>¿Eliminar el hito «{deleteTarget.title}»? Sus novedades vinculadas se conservarán.</p>
      <button type="button" className={buttonClass} disabled={busy} onClick={()=>run(async()=>{
        await deleteCampaignMilestone(campaignId,deleteTarget.id,collaboration);resource.setData(rows=>(rows??[]).filter(item=>item.id!==deleteTarget.id));setDeleteTarget(null);
      })}>Confirmar eliminación</button>{' '}
      <button type="button" className={secondaryClass} disabled={busy} onClick={()=>{setDeleteTarget(null);setFailure(null);}}>Cancelar eliminación</button>
    </div>}
    {resource.loading ? <p role="status">Cargando hitos...</p> : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar los hitos." onRetry={resource.retry}/> : <MilestoneList milestones={resource.data??[]} downloadDisabled={busy} onDownload={download} actions={readOnly?undefined:milestone=><div className="flex flex-wrap gap-3 border-t border-slate-100 pt-3">
      <button type="button" className={secondaryClass} disabled={busy||editing} onClick={()=>{setFailure(null);setEditor(milestone);}}>Editar hito</button>
      <button type="button" className={secondaryClass} disabled={busy||editing} onClick={()=>{setFailure(null);setUploadTarget(milestone);}}>Adjuntar evidencia</button>
      <button type="button" className={secondaryClass} disabled={busy||editing} onClick={()=>{setFailure(null);setDeleteTarget(milestone);}}>Eliminar hito</button>
    </div>}/>}
  </section>;
}

function MilestoneEditor({milestone,busy,onSave,onCancel}: {milestone:CampaignMilestone|null;busy:boolean;onSave:(dto:CreateCampaignMilestoneDto)=>Promise<void>;onCancel:()=>void}) {
  const id=useId();
  const [clientId]=useState(()=>createRequestId());
  const [title,setTitle]=useState(milestone?.title??'');
  const [description,setDescription]=useState(milestone?.description??'');
  const [targetDate,setTargetDate]=useState(milestone?.targetDate?.slice(0,10)??'');
  const [completedDate,setCompletedDate]=useState(milestone?.completedDate?.slice(0,10)??'');
  const [status,setStatus]=useState<MilestoneStatus>(milestone?.status??'pending');
  const [progress,setProgress]=useState(milestone?.progressPercentage??0);
  const [order,setOrder]=useState(milestone?.sortOrder);
  return <form aria-label={milestone?'Editar hito':'Crear hito'} className="rounded-2xl border border-green-200 bg-green-50/40 p-5 space-y-4" onSubmit={event=>{
    event.preventDefault();void onSave({...(!milestone?{clientId}:{}),title:title.trim(),description:description.trim()||null,targetDate:targetDate||null,completedDate:status==='completed'?(completedDate||null):null,status,progressPercentage:status==='completed'?100:progress,...(order===undefined?{}:{sortOrder:order})});
  }}>
    <fieldset disabled={busy} className="space-y-4">
      <legend className="font-bold mb-3">{milestone?'Editar hito':'Crear hito'}</legend>
      <label htmlFor={id+'title'}>Título del hito<input id={id+'title'} className={inputClass} value={title} onChange={e=>setTitle(e.target.value)} required minLength={3} maxLength={200}/></label>
      <label htmlFor={id+'description'} className="block">Descripción del hito<textarea id={id+'description'} className={inputClass} value={description} onChange={e=>setDescription(e.target.value)} maxLength={5000}/></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label htmlFor={id+'target'}>Fecha objetivo<input id={id+'target'} type="date" className={inputClass} value={targetDate} onChange={e=>setTargetDate(e.target.value)}/></label>
        <label htmlFor={id+'status'}>Estado del hito<select id={id+'status'} className={inputClass} value={status} onChange={e=>{
          const next=e.target.value as MilestoneStatus;setStatus(next);setProgress(next==='completed'?100:next==='pending'||progress===100?0:progress);if(next!=='completed')setCompletedDate('');
        }}>{Object.entries(milestoneStatusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label htmlFor={id+'progress'}>Avance del hito (%)<input id={id+'progress'} type="number" min={0} max={status==='completed'?100:99} step={1} required readOnly={status==='completed'} className={inputClass} value={progress} onChange={e=>{
          const value=e.target.valueAsNumber;setProgress(Number.isNaN(value)?0:value);if(value>0 && status==='pending')setStatus('in_progress');
        }}/></label>
        <label htmlFor={id+'order'}>Orden del hito<input id={id+'order'} type="number" min={0} max={2147483647} step={1} className={inputClass} placeholder="Automático" value={order??''} onChange={e=>setOrder(e.target.value===''?undefined:e.target.valueAsNumber)}/></label>
      </div>
      {status==='completed' && <label htmlFor={id+'completed'} className="block">Fecha de finalización (opcional)<input id={id+'completed'} type="date" className={inputClass} value={completedDate} onChange={e=>setCompletedDate(e.target.value)}/><span className="text-sm text-slate-600">Si la dejas vacía, se registra la fecha actual.</span></label>}
      <div className="flex gap-3"><button type="submit" className={buttonClass}>Guardar hito</button><button type="button" className={secondaryClass} onClick={onCancel}>Cancelar edición</button></div>
    </fieldset>
  </form>;
}

function EvidenceEditor({milestone,busy,onSave,onCancel}: {milestone:CampaignMilestone;busy:boolean;onSave:(file:File,title:string,description:string,id:string)=>Promise<void>;onCancel:()=>void}) {
  const id=useId();
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [file,setFile]=useState<File|null>(null);
  const [uploadId,setUploadId]=useState(()=>createRequestId());
  const [error,setError]=useState<string|null>(null);
  return <form aria-label="Adjuntar evidencia al hito" className="rounded-2xl border border-green-200 bg-green-50/40 p-5 space-y-4" onSubmit={event=>{
    event.preventDefault();if(!file)return;
    if(file.size>50*1024*1024){setError('El archivo no debe superar 50 MB.');return;}
    setError(null);void onSave(file,title.trim(),description.trim(),uploadId);
  }}><fieldset disabled={busy} className="space-y-4">
    <legend className="font-bold mb-3">Evidencia de «{milestone.title}»</legend>
    {error && <p role="alert">{error}</p>}
    <label htmlFor={id+'title'} className="block">Título de la evidencia<input id={id+'title'} className={inputClass} value={title} required maxLength={200} onChange={e=>{setTitle(e.target.value);setUploadId(createRequestId());}}/></label>
    <label htmlFor={id+'description'} className="block">Descripción de la evidencia<textarea id={id+'description'} className={inputClass} value={description} maxLength={2000} onChange={e=>{setDescription(e.target.value);setUploadId(createRequestId());}}/></label>
    <label htmlFor={id+'file'} className="block">Archivo de evidencia<input id={id+'file'} className={inputClass} type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.mp4,.webm,.doc,.docx" onChange={e=>{setFile(e.target.files?.[0]??null);setUploadId(createRequestId());setError(null);}}/></label>
    <p className="text-sm text-slate-600">Máximo 50 MB. El archivo será público cuando la campaña sea visible.</p>
    <div className="flex gap-3"><button type="submit" className={buttonClass}>Subir evidencia</button><button type="button" className={secondaryClass} onClick={onCancel}>Cancelar evidencia</button></div>
  </fieldset></form>;
}
