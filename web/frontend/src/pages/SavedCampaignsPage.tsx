import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSavedCampaigns, type SavedCampaignEntry } from '../api/saved-campaigns.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { Navbar } from '../components/Navbar';
import { SaveCampaignButton } from '../components/SaveCampaignButton';
import { CampaignFollowControl } from '../components/CampaignFollowControl';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { getImageUrl } from '../utils/image.utils';

const statuses: Record<string, string> = {
  published: 'Publicada', funded: 'Financiada', partially_funded: 'Parcialmente financiada',
  completed: 'Finalizada', failed: 'Finalizada sin alcanzar la meta',
};

export function SavedCampaignsPage() {
  const token = localStorage.getItem('accessToken');
  return <SavedCampaignList key={token} />;
}

function SavedCampaignList() {
  const [page, setPage] = useState(1);
  const load = useCallback(() => getSavedCampaigns(page), [page]);
  const resource = useAsyncResource(load);
  const result = resource.data;
  if (result && !resource.error && page > result.meta.totalPages) {
    setPage(Math.max(1, result.meta.totalPages));
  }

  function removed(entry: SavedCampaignEntry) {
    if (result?.data.length === 1 && page > 1) {
      setPage(page - 1);
      return;
    }
    resource.setData(previous => previous ? {
      ...previous, data: previous.data.filter(item => item.campaignId !== entry.campaignId),
      meta: { ...previous.meta, totalItems: previous.meta.totalItems - 1, itemCount: previous.meta.itemCount - 1 },
    } : null);
    void resource.refetch();
  }

  return <div className="min-h-screen bg-[var(--neutral-100)]">
    <Navbar />
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold text-gray-900">Campañas guardadas</h1>
      {resource.loading && <p role="status" className="py-8">Cargando campañas guardadas...</p>}
      {Boolean(resource.error) && <RequestErrorNotice error={resource.error}
        fallback="No se pudieron cargar tus campañas guardadas." stale={Boolean(result)} onRetry={resource.refetch} retrying={resource.refreshing} />}
      {result && <>
        {result.data.length === 0 && !resource.error && <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 space-y-4 shadow-sm">
          <p>Todavía no tienes campañas guardadas.</p>
          <Link to="/explore" className="action-button action-button-primary">Explorar campañas</Link>
        </div>}
        <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {result.data.map(entry => <article key={entry.campaignId} className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            {entry.campaign?.coverImageUrl && <img src={getImageUrl(entry.campaign.coverImageUrl) ?? undefined} alt="" className="h-44 w-full object-cover" />}
            <div className="space-y-4 p-5">
              <h2 className="text-lg font-bold">{entry.campaign
                ? <Link to={`/campaign/${entry.campaignId}`} className="hover:underline">{entry.campaign.title}</Link>
                : 'Campaña no disponible'}</h2>
              {entry.campaign ? <>
                <p className="text-sm font-semibold text-green-800">{statuses[entry.campaign.status] ?? entry.campaign.status}</p>
                {entry.campaign.shortDescription && <p className="line-clamp-3 text-sm text-gray-600">{entry.campaign.shortDescription}</p>}
              </> : <p className="text-sm text-gray-600">Esta campaña dejó de estar disponible para consulta pública.</p>}
              <SaveCampaignButton campaignId={entry.campaignId} onRemoved={() => removed(entry)} />
              <CampaignFollowControl campaignId={entry.campaignId} />
            </div>
          </article>)}
        </div>
        {result.meta.totalPages > 1 && <nav aria-label="Paginación de campañas guardadas" className="mt-8 flex items-center justify-center gap-4">
          <button type="button" disabled={page <= 1 || resource.refreshing} onClick={() => setPage(page - 1)} className="rounded-lg border bg-white px-4 py-2 disabled:opacity-50">Anterior</button>
          <span>Página {page} de {result.meta.totalPages}</span>
          <button type="button" disabled={page >= result.meta.totalPages || resource.refreshing} onClick={() => setPage(page + 1)} className="rounded-lg border bg-white px-4 py-2 disabled:opacity-50">Siguiente</button>
        </nav>}
      </>}
    </main>
  </div>;
}
