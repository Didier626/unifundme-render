import { PaginationArrow } from '../components/PaginationArrow';
import { RefreshButton } from '../components/RefreshButton';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSharedCampaigns } from '../api/campaign-team.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { Navbar } from '../components/Navbar';
import { RequestErrorNotice } from '../components/RequestErrorNotice';

export function SharedCampaignsPage() {
  return <SharedCampaigns key={localStorage.getItem('accessToken')} />;
}

function SharedCampaigns() {
  const [page, setPage] = useState(1);
  const load = useCallback(() => getSharedCampaigns(page), [page]);
  const resource = useAsyncResource(load);
  const lastPage = Math.max(1, resource.data?.meta.totalPages ?? 1);
  if (!resource.loading && !resource.error && resource.data && page > lastPage) {
    setPage(lastPage);
  }
  return <div className="min-h-screen bg-gray-50"><Navbar />
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-bold">Campañas compartidas conmigo</h1>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/campaign-invitations" className="collaboration-action">Ver invitaciones a equipos</Link>
        <RefreshButton label="Actualizar campañas" onClick={resource.retry} refreshing={resource.loading || resource.refreshing} />
      </div>
      {resource.loading ? <p role="status">Cargando campañas compartidas...</p>
        : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar las campañas compartidas." onRetry={resource.retry} />
        : resource.data && <>
          {!resource.data.data.length && <p>No tienes campañas compartidas. Acepta una invitación para incorporarte a un equipo.</p>}
          {resource.data.data.map(campaign => <article key={campaign.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <h2 className="break-words text-xl font-bold">{campaign.title}</h2>
            {campaign.shortDescription && <p className="break-words">{campaign.shortDescription}</p>}
            <Link to={`/campaign-team/${campaign.id}`} className="collaboration-action collaboration-action-primary">Abrir área de colaboración</Link>
          </article>)}
          {resource.data.meta.totalPages > 1 && <nav aria-label="Páginas de campañas compartidas" className="flex flex-wrap items-center justify-center gap-4">
            <PaginationArrow direction="previous" disabled={page <= 1} onClick={() => setPage(page - 1)} />
            <span>Página {page} de {resource.data.meta.totalPages}</span>
            <PaginationArrow direction="next" disabled={page >= resource.data.meta.totalPages} onClick={() => setPage(page + 1)} />
          </nav>}
        </>}
    </main>
  </div>;
}
