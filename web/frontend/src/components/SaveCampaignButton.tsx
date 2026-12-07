import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Loader2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSavedCampaignState, setCampaignSaved } from '../api/saved-campaigns.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { RequestErrorNotice } from './RequestErrorNotice';

interface Props {
  campaignId: string;
  onRemoved?: () => void;
}

export function SaveCampaignButton(props: Props) {
  const token = localStorage.getItem('accessToken');
  return <CampaignSaveAction key={`${token}:${props.campaignId}`} {...props} authenticated={Boolean(token)} />;
}

function CampaignSaveAction({ campaignId, onRemoved, authenticated }: Props & { authenticated: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const load = useCallback(() => getSavedCampaignState(campaignId), [campaignId]);
  const resource = useAsyncResource(load, authenticated);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const saved = resource.data?.saved ?? false;

  async function toggle() {
    if (!authenticated) {
      navigate('/login', { state: { from: location.pathname + location.search + location.hash } });
      return;
    }
    if (pending.current || resource.loading || resource.error) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await setCampaignSaved(campaignId, !saved);
      if (mounted.current) {
        resource.setData(result);
        if (!result.saved) onRemoved?.();
      }
    } catch (failure) {
      if (mounted.current) setError(failure);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div onClick={event => event.stopPropagation()} className="space-y-2">
    <button type="button" onClick={() => void toggle()}
      disabled={busy || resource.loading || Boolean(resource.error)}
      aria-pressed={saved}
      className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-green-800 hover:bg-green-50 disabled:opacity-50">
      {busy || resource.loading ? <Loader2 size={16} className="animate-spin" /> : <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />}
      {resource.loading ? 'Consultando guardado...' : busy ? 'Guardando cambio...' : saved ? 'Quitar de guardadas' : 'Guardar campaña'}
    </button>
    {Boolean(resource.error) && <RequestErrorNotice error={resource.error}
      fallback="No se pudo consultar si guardaste esta campaña." onRetry={resource.retry} />}
    {Boolean(error) && <RequestErrorNotice error={error}
      fallback="No se pudo actualizar la campaña guardada. Puedes volver a intentarlo." onRetry={() => void toggle()} />}
  </div>;
}
