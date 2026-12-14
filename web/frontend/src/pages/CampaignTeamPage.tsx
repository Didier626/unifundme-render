import { RefreshButton } from '../components/RefreshButton';
import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getCampaignTeamAccess } from '../api/campaign-team.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { Navbar } from '../components/Navbar';
import { CampaignProposal } from '../components/CampaignProposal';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { campaignTypeLabel } from '../utils/campaignType';
import { Link } from 'react-router-dom';
import { PublishUpdateModal } from '../components/PublishUpdateModal';
import { getTeamUpdates, getTeamUpdateAttachment } from '../api/campaign-team.api';
import type { CampaignAttachment } from '../types/campaign-content.types';
const Milestones = lazy(() => import('../components/CampaignMilestonesTab').then(module => ({ default: module.CampaignMilestonesTab })));
const Rewards = lazy(() => import('../components/CampaignRewardsTab').then(module => ({ default: module.CampaignRewardsTab })));

export function CampaignTeamPage() {
  const { campaignId = '' } = useParams();
  const token = localStorage.getItem('accessToken');
  return <TeamCampaign key={`${token}:${campaignId}`} campaignId={campaignId} />;
}

function TeamCampaign({ campaignId }: { campaignId: string }) {
  const load = useCallback(() => getCampaignTeamAccess(campaignId), [campaignId]);
  const resource = useAsyncResource(load);
  const campaign = resource.data?.campaign;
  const [publishing, setPublishing] = useState(false);
  const [task, setTask] = useState<'updates' | 'milestones' | 'rewards' | null>(null);
  const permissions = resource.data?.permissions;
  const capabilities = resource.data?.capabilities;
  return <div className="min-h-screen bg-gray-50">
    <Navbar />
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-bold">Área de colaboración</h1>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/shared-campaigns" className="collaboration-action">Campañas compartidas conmigo</Link>
        <RefreshButton label="Actualizar campaña" onClick={resource.retry} refreshing={resource.loading || resource.refreshing} />
      </div>
      {resource.loading ? <p role="status">Comprobando acceso al equipo...</p>
        : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudo consultar la campaña del equipo." onRetry={resource.retry} />
        : campaign && <article className="min-w-0 space-y-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm">
          <h2 className="break-words text-2xl font-bold">{campaign.title}</h2>
          <p className="text-gray-600">Integrante del equipo. El propietario decide qué tareas puedes realizar.</p>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="collaboration-field"><dt>Propietario</dt><dd>{resource.data?.ownerEmail}</dd></div>
            <div className="collaboration-field"><dt>Modalidad</dt><dd>{campaignTypeLabel(campaign.campaignType)}</dd></div>
            <div className="collaboration-field"><dt>Meta</dt><dd>{campaign.goalAmount.toLocaleString('es-BO')} {campaign.currency}</dd></div>
            <div className="collaboration-field"><dt>Fecha de cierre</dt><dd>{campaign.endDate ? new Date(campaign.endDate).toLocaleString('es-BO') : 'Sin fecha de cierre'}</dd></div>
          </dl>
          <section className="space-y-3 border-t border-slate-100 pt-5">
            <h3 className="font-bold text-slate-800">Acerca de la campaña</h3>
            {campaign.shortDescription && <p className="break-words text-sm leading-relaxed text-slate-600">{campaign.shortDescription}</p>}
            <CampaignProposal value={campaign.description || 'Sin descripción registrada.'} className="text-sm leading-relaxed text-slate-600" />
          </section>
          {permissions && capabilities && <>
            {!Object.values(permissions).some(Boolean) && <p>El propietario todavía no te ha asignado permisos para realizar tareas.</p>}
            <nav aria-label="Tareas de colaboración" className="flex flex-wrap gap-4">
              {permissions.publishUpdates && <button type="button" aria-pressed={task === 'updates'} onClick={() => setTask('updates')} className={`collaboration-action ${task === 'updates' ? 'collaboration-action-primary' : ''}`}>Novedades</button>}
              {permissions.manageMilestones && <button type="button" aria-pressed={task === 'milestones'} onClick={() => setTask('milestones')} className={`collaboration-action ${task === 'milestones' ? 'collaboration-action-primary' : ''}`}>Hitos</button>}
              {permissions.manageRewards && <button type="button" aria-pressed={task === 'rewards'} onClick={() => setTask('rewards')} className={`collaboration-action ${task === 'rewards' ? 'collaboration-action-primary' : ''}`}>Entregas de recompensas</button>}
            </nav>
            {task && permissions[task === 'updates' ? 'publishUpdates' : task === 'milestones' ? 'manageMilestones' : 'manageRewards']
              && !capabilities[task === 'updates' ? 'publishUpdates' : task === 'milestones' ? 'manageMilestones' : 'manageRewards']
              && <p role="status">El estado actual de la campaña permite consultar esta tarea, pero no guardar cambios.</p>}
            <Suspense fallback={<p role="status">Cargando tarea...</p>}>
              {task === 'updates' && permissions.publishUpdates && <>
                {capabilities.publishUpdates && <button type="button" onClick={() => setPublishing(true)} className="rounded-lg bg-green-800 px-4 py-2 text-white">Publicar novedad</button>}
                <TeamUpdates campaignId={campaignId} />
                {capabilities.publishUpdates && <PublishUpdateModal campaignId={campaignId} campaignTitle={campaign.title} collaboration open={publishing}
                  onClose={() => setPublishing(false)} onSuccess={resource.retry} />}
              </>}
              {task === 'milestones' && permissions.manageMilestones && <Milestones campaignId={campaignId} collaboration readOnly={!capabilities.manageMilestones} />}
              {task === 'rewards' && permissions.manageRewards && <Rewards key={campaignId} campaignId={campaignId} currency={campaign.currency} readOnly canManageClaims={capabilities.manageRewards} />}
            </Suspense>
          </>}
        </article>}
    </main>
  </div>;
}

function TeamUpdates({ campaignId }: { campaignId: string }) {
  const load = useCallback(() => getTeamUpdates(campaignId), [campaignId]);
  const resource = useAsyncResource(load);
  return <section aria-label="Novedades del equipo" className="space-y-4">
    {resource.loading ? <p role="status">Cargando novedades...</p> : resource.error
      ? <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar las novedades." onRetry={resource.retry} />
      : resource.data?.length ? resource.data.map(update => <article key={update.id} className="space-y-2 rounded-lg border p-4">
        <h3 className="font-bold">{update.title}</h3><p className="whitespace-pre-wrap break-words">{update.content}</p>
        {update.attachments?.map((attachment, index) => <TeamAttachment key={index} attachment={attachment} campaignId={campaignId} updateId={update.id} />)}
      </article>) : <p>Todavía no hay novedades.</p>}
  </section>;
}

function TeamAttachment({ attachment, campaignId, updateId }: { attachment: CampaignAttachment; campaignId: string; updateId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(false);
  if (attachment.type === 'text') return <p className="whitespace-pre-wrap break-words">{attachment.text}</p>;
  let url: URL;
  try { url = new URL(attachment.url ?? '', window.location.origin); } catch { return null; }
  if (!attachment.url || !['http:', 'https:'].includes(url.protocol)) return null;
  const prefix = `/api/v1/campaigns/${campaignId}/updates/${updateId}/attachments/`;
  if (url.origin === window.location.origin && url.pathname.startsWith(prefix)) {
    const file = decodeURIComponent(url.pathname.slice(prefix.length));
    async function download() {
      if (pending.current) return;
      pending.current = true; setBusy(true); setError(null);
      try {
        const blob = await getTeamUpdateAttachment(campaignId, updateId, file);
        const objectUrl = URL.createObjectURL(blob);
        try {
          const link = document.createElement('a'); link.href = objectUrl; link.download = file;
          document.body.append(link); link.click(); link.remove();
        } finally { URL.revokeObjectURL(objectUrl); }
      } catch (failure) { setError(failure); }
      finally { pending.current = false; setBusy(false); }
    }
    return <div><button type="button" disabled={busy} onClick={() => void download()} className="action-button font-semibold">Descargar adjunto privado</button>
      {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo descargar el adjunto." onRetry={download} retrying={busy} />}</div>;
  }
  return <a href={url.href} target="_blank" rel="noreferrer" className="action-button">Abrir adjunto de la novedad</a>;
}
