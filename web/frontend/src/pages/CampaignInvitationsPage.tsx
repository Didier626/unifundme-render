import { PaginationArrow } from '../components/PaginationArrow';
import { RefreshButton } from '../components/RefreshButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getCampaignInvitations, respondCampaignInvitation, type TeamInvitation } from '../api/campaign-team.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { Navbar } from '../components/Navbar';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { TeamInvitationDetails } from '../components/TeamInvitationDetails';

export function CampaignInvitationsPage() {
  const token = localStorage.getItem('accessToken');
  return <InvitationInbox key={token} />;
}

function InvitationInbox() {
  const [page, setPage] = useState(1);
  const load = useCallback(() => getCampaignInvitations(page), [page]);
  const resource = useAsyncResource(load);
  const lastPage = Math.max(1, resource.data?.meta.totalPages ?? 1);
  if (!resource.loading && !resource.error && resource.data && page > lastPage) {
    setPage(lastPage);
  }
  return <div className="min-h-screen bg-gray-50">
    <Navbar />
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><h1 className="text-2xl sm:text-3xl font-bold">Invitaciones a equipos</h1>
          <p className="mt-2 text-sm text-slate-500">Consulta quién te invita y decide en qué campañas colaborar.</p></div>
        <RefreshButton label="Actualizar invitaciones" onClick={resource.retry} refreshing={resource.loading || resource.refreshing} />
      </header>
      {resource.loading ? <p role="status">Cargando invitaciones...</p>
        : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar las invitaciones." onRetry={resource.retry} />
        : resource.data && <>
          {!resource.data.data.length && <p>No tienes invitaciones a equipos.</p>}
          <div className="space-y-4">{resource.data.data.map(invitation =>
            <InvitationCard key={invitation.id} invitation={invitation} onConfirmed={confirmed => resource.setData(previous => previous
              ? { ...previous, data: previous.data.map(item => item.id === confirmed.id ? confirmed : item) } : null)} />)}</div>
          {resource.data.meta.totalPages > 1 && <nav aria-label="Páginas de invitaciones recibidas" className="flex flex-wrap items-center justify-center gap-4 text-sm">
            <PaginationArrow direction="previous" disabled={page <= 1} onClick={() => setPage(page - 1)} />
            <span>Página {page} de {resource.data.meta.totalPages}</span>
            <PaginationArrow direction="next" disabled={page >= resource.data.meta.totalPages} onClick={() => setPage(page + 1)} />
          </nav>}
        </>}
    </main>
  </div>;
}

function InvitationCard({ invitation, onConfirmed }: { invitation: TeamInvitation; onConfirmed: (item: TeamInvitation) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [failedDecision, setFailedDecision] = useState<'accepted' | 'rejected' | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function respond(decision: 'accepted' | 'rejected') {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    setFailedDecision(decision);
    try {
      const confirmed = await respondCampaignInvitation(invitation.id, decision);
      if (mounted.current) {
        setFailedDecision(null);
        onConfirmed(confirmed);
      }
    } catch (failure) {
      if (mounted.current) setError(failure);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <article className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
    <h2 className="break-words text-lg font-bold text-[var(--neutral-900)]">{invitation.campaignTitle}</h2>
    <TeamInvitationDetails invitation={invitation} />
    {invitation.status === 'pending' && <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
      <button type="button" disabled={busy} onClick={() => void respond('accepted')}
        className="collaboration-action collaboration-action-primary">{busy ? 'Procesando respuesta...' : 'Aceptar invitación'}</button>
      <button type="button" disabled={busy} onClick={() => void respond('rejected')} className="collaboration-action text-red-700">Rechazar invitación</button>
    </div>}
    {invitation.canRead && <div className="border-t border-slate-100 pt-4"><Link to={`/campaign-team/${invitation.campaignId}`} className="collaboration-action collaboration-action-primary">Abrir área de colaboración</Link></div>}
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo registrar la respuesta. Puedes reintentar."
      onRetry={failedDecision ? () => void respond(failedDecision) : undefined} retrying={busy} />}
  </article>;
}
