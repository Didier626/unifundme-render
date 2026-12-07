import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { getCampaignFollow, saveCampaignFollow, type FollowPreferences } from '../api/campaign-follows.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { RequestErrorNotice } from './RequestErrorNotice';

export function CampaignFollowControl({ campaignId }: { campaignId: string }) {
  const token = localStorage.getItem('accessToken');
  return <FollowAction key={`${token}:${campaignId}`} campaignId={campaignId} authenticated={Boolean(token)} />;
}

function FollowAction({ campaignId, authenticated }: { campaignId: string; authenticated: boolean }) {
  const load = useCallback(() => getCampaignFollow(campaignId), [campaignId]);
  const resource = useAsyncResource(load, authenticated);
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ updates: true, closingReminder: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [failedRequest, setFailedRequest] = useState<FollowPreferences | null>(null);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function configure() {
    if (!authenticated) {
      navigate('/login', { state: { from: location.pathname + location.search + location.hash } });
      return;
    }
    if (!resource.data || pending.current) return;
    setDraft({ updates: resource.data.updates, closingReminder: resource.data.closingReminder });
    setError(null);
    setNotice('');
    setOpen(true);
  }

  async function save(preferences: FollowPreferences) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice('');
    setFailedRequest(preferences);
    try {
      const confirmed = await saveCampaignFollow(campaignId, preferences);
      if (!mounted.current) return;
      resource.setData(confirmed);
      setFailedRequest(null);
      setNotice(confirmed.following ? 'Preferencias de seguimiento guardadas.' : 'Dejaste de seguir esta campaña.');
      if (!confirmed.following) setOpen(false);
    } catch (failure) {
      if (mounted.current) setError(failure);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const unavailable = authenticated && resource.data && !resource.data.canFollow && !resource.data.following;
  return <section aria-label="Seguimiento de campaña" onClick={event => event.stopPropagation()}
    className="rounded-xl border border-gray-200 bg-white p-3 text-sm space-y-3">
    <button type="button" onClick={configure} aria-expanded={open}
      disabled={busy || resource.loading || Boolean(resource.error) || Boolean(unavailable)}
      className="inline-flex items-center gap-2 font-semibold text-green-800 disabled:opacity-50">
      <Bell size={16} />
      {resource.loading ? 'Consultando seguimiento...' : resource.data?.following ? 'Configurar seguimiento' : 'Seguir campaña'}
    </button>
    {unavailable && <p className="text-gray-600">El seguimiento está disponible para campañas activas.</p>}
    {Boolean(resource.error) && <RequestErrorNotice error={resource.error} fallback="No se pudo consultar el seguimiento." onRetry={resource.retry} />}
    {open && <div className="space-y-3">
      <p className="text-gray-600">Elige qué avisos recibir. Se aplican tus preferencias generales de notificaciones y correo.</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={draft.updates} disabled={busy}
          onChange={event => setDraft(previous => ({ ...previous, updates: event.target.checked }))} />
        Novedades públicas
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={draft.closingReminder} disabled={busy}
          onChange={event => setDraft(previous => ({ ...previous, closingReminder: event.target.checked }))} />
        Recordatorio de cierre
      </label>
      <p className="text-xs text-gray-500">El recordatorio se envía durante las 24 horas previas al cierre, mientras la campaña acepta aportes. Los avisos que recibes por haber aportado conservan tus preferencias generales.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy || !resource.data?.canFollow}
          onClick={() => void save({ following: true, ...draft })}
          className="rounded-lg bg-green-800 px-3 py-2 font-semibold text-white disabled:opacity-50">
          {busy ? 'Guardando seguimiento...' : resource.data?.following ? 'Guardar preferencias' : 'Activar seguimiento'}
        </button>
        {resource.data?.following && <button type="button" disabled={busy}
          onClick={() => void save({ following: false, updates: resource.data!.updates, closingReminder: resource.data!.closingReminder })}
          className="font-semibold text-red-700 disabled:opacity-50">Dejar de seguir</button>}
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="action-button disabled:opacity-50">Cerrar preferencias</button>
      </div>
    </div>}
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo guardar el seguimiento. Tus preferencias se conservaron."
      onRetry={failedRequest ? () => void save(failedRequest) : undefined} retrying={busy} />}
    {notice && <p role="status" className="text-green-800">{notice}</p>}
  </section>;
}
