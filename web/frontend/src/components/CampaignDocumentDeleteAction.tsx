import { useEffect, useRef, useState } from 'react';
import { deleteCampaignDocument } from '../api/campaign.api';
import type { CampaignDocument } from '../types/campaign.types';
import { getApiErrorStatus } from '../utils/apiError';
import { RequestErrorNotice } from './RequestErrorNotice';

export function CampaignDocumentDeleteAction({ campaignId, document, disabled, onDeleted }: {
  campaignId: string;
  document: CampaignDocument;
  disabled: boolean;
  onDeleted: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function remove() {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await deleteCampaignDocument(campaignId, document.id);
      if (mounted.current) onDeleted(document.id);
    } catch (failure) {
      if (!mounted.current) return;
      // A previous attempt may have succeeded without its response reaching the browser.
      if (getApiErrorStatus(failure) === 404) onDeleted(document.id);
      else setError(failure);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const buttonClass = 'rounded-lg border border-red-200 px-4 py-2 text-xs font-bold text-red-700 disabled:opacity-50';
  return confirming ? <div role="group" aria-label={`Eliminar ${document.original_name}`} className="space-y-3 rounded-xl bg-red-50 p-4">
    <p className="text-sm">¿Eliminar «{document.original_name}»? Dejará de estar disponible como respaldo de esta campaña. Esta acción no se puede deshacer.</p>
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo eliminar el documento. Puedes volver a intentarlo." />}
    <div className="flex gap-2">
      <button type="button" className={buttonClass} disabled={busy} onClick={() => { if (!pending.current) { setConfirming(false); setError(null); } }}>Cancelar</button>
      <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void remove()}>{busy ? 'Eliminando...' : 'Confirmar eliminación'}</button>
    </div>
  </div> : <button type="button" className={buttonClass} disabled={disabled} onClick={() => setConfirming(true)}>Eliminar documento</button>;
}
