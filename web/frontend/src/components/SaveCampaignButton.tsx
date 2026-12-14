import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Loader2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSavedCampaignState, setCampaignSaved } from '../api/saved-campaigns.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { RequestErrorNotice } from './RequestErrorNotice';

interface Props {
  campaignId: string;
  onRemoved?: () => void;
  iconOnly?: boolean;
}

export function SaveCampaignButton(props: Props) {
  const token = localStorage.getItem('accessToken');
  return <CampaignSaveAction key={`${token}:${props.campaignId}`} {...props} authenticated={Boolean(token)} />;
}

function CampaignSaveAction({ campaignId, onRemoved, iconOnly = false, authenticated }: Props & { authenticated: boolean }) {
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

  const label = resource.loading ? 'Consultando guardado...' : busy ? 'Guardando cambio...' : saved ? 'Quitar de guardadas' : 'Guardar campaña';
  const buttonClass = iconOnly
    ? `grid size-9 place-items-center rounded-xl bg-white/95 shadow-lg shadow-black/10 backdrop-blur-md transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-green)] ${saved ? 'text-green-800' : 'text-slate-700'}`
    : 'inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-green-800 hover:bg-green-50';

  return <div onClick={event => event.stopPropagation()} className={iconOnly ? 'relative' : 'space-y-2'}>
    <button type="button" onClick={() => void toggle()}
      disabled={busy || resource.loading || Boolean(resource.error)}
      aria-pressed={saved}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      className={`${buttonClass} disabled:opacity-50`}>
      {iconOnly && (busy || resource.loading
        ? <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" />
        : <Bookmark size={16} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />)}
      {!iconOnly && label}
    </button>
    {Boolean(resource.error || error) && (
      <div className={iconOnly ? 'absolute -bottom-8 right-full z-10 mr-2 max-h-36 w-[min(12rem,50vw)] overflow-y-auto rounded-xl shadow-lg [&>[role=alert]]:my-0 [&>[role=alert]]:p-3' : undefined}>
        {Boolean(resource.error) && <RequestErrorNotice error={resource.error}
          fallback="No se pudo consultar si guardaste esta campaña." onRetry={resource.retry} />}
        {Boolean(error) && <RequestErrorNotice error={error}
          fallback="No se pudo actualizar la campaña guardada. Puedes volver a intentarlo." onRetry={() => void toggle()} />}
      </div>
    )}
  </div>;
}
