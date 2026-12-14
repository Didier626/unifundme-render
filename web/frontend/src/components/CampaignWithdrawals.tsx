import { isAxiosError } from 'axios';
import { useCallback, useId, useRef, useState } from 'react';
import { getCampaignWithdrawals, withdrawCampaignFunds } from '../api/campaign.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { getApiErrorMessage } from '../utils/apiError';
import { RefreshButton } from './RefreshButton';
import { RequestErrorNotice } from './RequestErrorNotice';

function formatAmount(cents: number, currency: string) {
  return new Intl.NumberFormat('es-BO', { style: 'currency', currency }).format(cents / 100);
}

const actionClass = 'rounded-xl bg-[var(--brand-green)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50';

export function CampaignWithdrawals({ campaignId, onFinalize, finalizeError, onWithdrawn }: {
  campaignId: string;
  onFinalize?: (campaignId: string) => Promise<boolean>;
  finalizeError?: string | null;
  onWithdrawn?: () => void;
}) {
  const load = useCallback(() => getCampaignWithdrawals(campaignId), [campaignId]);
  const resource = useAsyncResource(load);
  const summary = resource.data;
  const headingId = useId();
  const amountId = useId();
  const [amount, setAmount] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeFailure, setCloseFailure] = useState('');
  const [pending, setPending] = useState<{ requestId: string; amountCents: number } | null>(null);
  const inFlight = useRef(false);

  async function closeCampaign() {
    if (!onFinalize || inFlight.current) return;
    inFlight.current = true;
    setClosing(true);
    setCloseFailure('');
    try {
      if (await onFinalize(campaignId)) setConfirmClose(false);
      else setCloseFailure('No se pudo confirmar el cierre de la campaña.');
    } finally {
      await resource.refetch();
      inFlight.current = false;
      setClosing(false);
    }
  }

  async function submit() {
    if (!summary || amount === null || inFlight.current || resource.refreshing) return;
    setFailure('');
    setConfirmed('');
    const match = /^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(amount.trim());
    const cents = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
    if (!pending && (cents <= 0 || cents > summary.availableCents)) {
      setFailure(cents <= 0 ? 'Ingresa un monto mayor a cero con hasta dos decimales.' : 'El monto supera el saldo disponible para retirar.');
      return;
    }

    const request = pending ?? { requestId: crypto.randomUUID(), amountCents: cents };
    inFlight.current = true;
    setSending(true);
    setPending(request);
    try {
      const updated = await withdrawCampaignFunds(campaignId, request);
      resource.setData(updated);
      setPending(null);
      setAmount(null);
      setConfirmed(`Retiro simulado de ${formatAmount(request.amountCents, updated.currency)} registrado.`);
      onWithdrawn?.();
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status && status >= 400 && status < 500) {
        setPending(null);
        setFailure(getApiErrorMessage(error, 'No se pudo registrar el retiro.'));
        void resource.refetch();
      } else {
        setFailure('No se pudo confirmar el resultado. Reintenta el mismo retiro para consultar o completar la operación.');
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 id={headingId} className="font-bold text-[var(--neutral-900)]">Retiros de campaña</h3>
        <RefreshButton label="Actualizar saldos y retiros" onClick={resource.refetch} refreshing={resource.refreshing} disabled={sending || closing || resource.loading} />
      </div>
      {resource.loading && <p role="status" className="text-sm">Cargando saldos…</p>}
      {resource.error != null && <RequestErrorNotice error={resource.error} fallback="No se pudieron consultar los retiros." stale={!!summary} onRetry={resource.refetch} />}
      {summary && (
        <>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 px-4 py-3">
              <dt className="text-sm text-slate-600">Total recaudado</dt>
              <dd className="text-lg font-bold text-[var(--neutral-900)]">{formatAmount(summary.raisedCents, summary.currency)}</dd>
            </div>
            <div className="rounded-xl bg-green-50 px-4 py-3">
              <dt className="text-sm text-slate-600">Disponible para retirar</dt>
              <dd className="text-lg font-bold text-[var(--brand-green)]">{formatAmount(summary.availableCents, summary.currency)}</dd>
            </div>
          </dl>
          {summary.reservedCents > 0 && <p className="text-sm text-slate-600">Reservado para desembolsos por hitos · {formatAmount(summary.reservedCents, summary.currency)}</p>}
          {summary.readyToFinalize ? (
            <>
              <p className="text-sm text-slate-600">La campaña ya alcanzó su meta. Finalízala para habilitar el retiro de los fondos sin asignar a hitos.</p>
              {onFinalize && (confirmClose ? (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm text-slate-800">Al finalizar la campaña, el cierre será definitivo y se habilitarán los retiros simulados.</p>
                  {closeFailure && <p role="alert" className="text-sm text-[var(--brand-wine-500)]">{finalizeError || closeFailure}</p>}
                  <div className="flex flex-wrap gap-3">
                    <button className={actionClass} type="button" disabled={closing || resource.refreshing} onClick={() => { void closeCampaign(); }}>
                      {closing ? 'Finalizando…' : 'Sí, finalizar campaña'}
                    </button>
                    <button className="rounded-xl px-3 py-2 text-sm font-semibold" type="button" disabled={closing} onClick={() => { setConfirmClose(false); setCloseFailure(''); }}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <button className={actionClass} type="button" disabled={closing || resource.refreshing || !!resource.error} onClick={() => setConfirmClose(true)}>Finalizar campaña</button>
              ))}
            </>
          ) : !summary.eligible ? (
            <p className="text-sm text-slate-600">El retiro se habilita al finalizar una campaña que alcanzó su meta.</p>
          ) : summary.availableCents === 0 && amount === null ? (
            <p className="text-sm text-slate-600">{summary.reservedCents > 0 ? 'El saldo pendiente está reservado para los hitos del plan.' : 'El saldo disponible ya se retiró por completo.'}</p>
          ) : amount === null && (
            <button className={actionClass} type="button" disabled={resource.refreshing || !!resource.error} onClick={() => {
              setConfirmed('');
              setAmount((summary.availableCents / 100).toFixed(2).replace('.', ','));
            }}>Retirar fondos</button>
          )}
          {amount !== null && (
            <form aria-label="Retiro simulado" className="space-y-3 rounded-xl border border-gray-200 p-4" onSubmit={event => {
              event.preventDefault();
              void submit();
            }}>
              <p className="text-sm text-slate-600">El retiro es simulado y se registra en el historial de la campaña.</p>
              <label htmlFor={amountId} className="block text-sm font-semibold">Monto a retirar ({summary.currency})</label>
              <input id={amountId} inputMode="decimal" required value={amount} disabled={!!pending}
                onChange={event => { setAmount(event.target.value); setFailure(''); }}
                className="w-full max-w-xs rounded-lg border border-gray-300 px-3 py-2 text-sm" />
              {failure && <p role="alert" className="text-sm text-[var(--brand-wine-500)]">{failure}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <button className={actionClass} type="submit" disabled={sending || resource.refreshing}>
                  {sending ? 'Registrando…' : pending ? 'Reintentar el retiro' : 'Confirmar retiro simulado'}
                </button>
                {!pending && <button className="rounded-xl px-3 py-2 text-sm font-semibold" type="button" onClick={() => { setAmount(null); setFailure(''); }}>Cancelar</button>}
              </div>
            </form>
          )}
          {confirmed && <p role="status" className="text-sm font-semibold text-[var(--brand-green)]">{confirmed}</p>}
          {summary.withdrawals.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold">Historial de retiros</h4>
              <ul className="divide-y divide-gray-100">
                {summary.withdrawals.map(withdrawal => (
                  <li key={withdrawal.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <time dateTime={withdrawal.createdAt}>{new Date(withdrawal.createdAt).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' })}</time>
                    <span className="font-semibold">{formatAmount(withdrawal.amountCents, withdrawal.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
