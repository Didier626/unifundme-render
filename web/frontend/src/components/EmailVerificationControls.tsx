import { RefreshButton } from './RefreshButton';
import { useRef, useState } from 'react';
import { requestEmailVerification } from '../api/auth.api';
import { RequestErrorNotice } from './RequestErrorNotice';

export function EmailVerificationControls({ onRefresh, administrative = false }: { onRefresh: () => Promise<void>; administrative?: boolean }) {
  const [busy, setBusy] = useState<'send' | 'refresh' | null>(null);
  const pending = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    if (pending.current) return;
    pending.current = true; setBusy('send'); setError(null); setMessage(null);
    try { setMessage(await requestEmailVerification()); setSent(true); }
    catch (failure) { setError(failure); }
    finally { pending.current = false; setBusy(null); }
  }

  async function refresh() {
    if (pending.current) return;
    pending.current = true; setBusy('refresh'); setError(null); setMessage(null);
    try { await onRefresh(); }
    catch (failure) { setError(failure); }
    finally { pending.current = false; setBusy(null); }
  }

  return <div className="space-y-3 text-sm">
    <p>{administrative ? 'Verifica el correo asociado a tu cuenta administrativa.' : 'Verifica tu correo para realizar aportes y enviar o publicar campañas.'} El enlace vence en 60 minutos. Puedes solicitar uno por minuto.</p>
    <p className="text-slate-600">Abre el enlace que recibas y pulsa «Confirmar mi correo». Después, usa el icono de actualizar para consultar tu estado de verificación.</p>
    {message && <p role="status" className="text-green-800">{message}</p>}
    {error !== null && <RequestErrorNotice error={error} fallback="No se pudo completar la solicitud de verificación." />}
    <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <button type="button" onClick={send} disabled={busy !== null} className="action-button action-button-primary">{busy === 'send' ? 'Solicitando...' : sent ? 'Reenviar verificación' : 'Enviar verificación'}</button>
      <RefreshButton label="Ya confirmé mi correo: actualizar estado" onClick={refresh} disabled={busy !== null} refreshing={busy === 'refresh'} />
    </div>
  </div>;
}
