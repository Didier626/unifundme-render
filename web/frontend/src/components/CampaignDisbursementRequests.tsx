import { useCallback, useEffect, useRef, useState } from 'react';
import { getCampaignDisbursements, requestCampaignDisbursement, reviewCampaignDisbursement } from '../api/campaign.api';
import type { CampaignDisbursementContext } from '../api/campaign.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { getApiErrorMessage } from '../utils/apiError';
import { formatBudgetMoney } from '../utils/fundingPlan';
import { RefreshButton } from './RefreshButton';
import { RequestErrorNotice } from './RequestErrorNotice';

const button = 'rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
const field = 'block w-full rounded-xl border border-slate-300 bg-white p-2 text-sm';
const statuses = { pending: 'Pendiente de revisión', approved: 'Desembolsado', rejected: 'Rechazado' };

export function CampaignDisbursementRequests({ campaignId, admin = false, refreshKey = 0, requestedMilestoneId }: {
  campaignId: string;
  admin?: boolean;
  refreshKey?: number;
  requestedMilestoneId?: string;
}) {
  const load = useCallback(() => getCampaignDisbursements(campaignId, admin), [campaignId, admin]);
  const resource = useAsyncResource(load);
  const { refetch } = resource;
  useEffect(() => { if (refreshKey > 0) void refetch(); }, [refreshKey, refetch]);
  const context = resource.data;
  if (resource.error) return <RequestErrorNotice error={resource.error} fallback="No se pudo consultar el plan de desembolsos." onRetry={resource.refetch} />;
  if (!context?.stages.length) return null;

  return (
    <section aria-label="Desembolsos por hitos" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-bold">Desembolsos por hitos</h3>
        <RefreshButton label="Actualizar desembolsos" onClick={resource.refetch} refreshing={resource.refreshing} />
      </header>
      {!admin && !context.canRequest && <p className="text-sm text-slate-600">Las solicitudes se habilitan al alcanzar el 100 % de la meta.</p>}
      {!admin && context.previousIncomplete && <p className="text-sm text-slate-600">En Hitos, marca como completado el hito anterior y adjunta la evidencia de su avance.</p>}
      {context.stages.map(stage => (
        <DisbursementStage key={stage.id} campaignId={campaignId} admin={admin} stage={stage} context={context}
          highlighted={admin && requestedMilestoneId === stage.id} reload={resource.refetch} />
      ))}
    </section>
  );
}

function DisbursementStage({ campaignId, admin, stage, context, reload, highlighted }: {
  campaignId: string;
  admin: boolean;
  stage: CampaignDisbursementContext['stages'][number];
  context: CampaignDisbursementContext;
  reload: () => Promise<void>;
  highlighted: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState('');
  const [expenseId, setExpenseId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const stageArticle = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!highlighted) return;
    const frame = window.requestAnimationFrame(() => {
      stageArticle.current?.focus({ preventScroll: true });
      stageArticle.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlighted]);
  const needsEvidence = stage.disbursementOrder > 0;
  const isPending = stage.request?.status === 'pending';
  const canSubmit = context.nextStageId === stage.id && !isPending && stage.request?.status !== 'approved';

  async function save(decision?: 'approve' | 'reject') {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (decision && stage.request) {
        await reviewCampaignDisbursement(campaignId, stage.id, decision, stage.request.revision, notes.trim());
      } else {
        await requestCampaignDisbursement(campaignId, stage.id, notes.trim(), expenseId);
      }
      setEditing(false);
      setNotes('');
      await reload();
    } catch (failure) {
      setError(getApiErrorMessage(failure, 'No se pudo guardar la solicitud. Puedes reintentar.'));
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  return <article aria-label={stage.title} ref={stageArticle} tabIndex={highlighted ? -1 : undefined}
    className={`space-y-3 rounded-xl border p-4 ${highlighted ? 'border-[var(--brand-green)] bg-green-50/50' : 'border-slate-200'}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold">{stage.disbursementOrder + 1}. {stage.title}</h4>
      <span className="text-sm font-semibold">{formatBudgetMoney(stage.disbursementCents / 100, context.currency)}</span>
    </div>
    <p className="text-sm text-slate-700 whitespace-pre-wrap">{stage.description}</p>
    <p className="text-sm text-slate-600">Evidencia prevista · {stage.disbursementEvidence}</p>
    <p className="text-sm font-medium">{stage.request ? statuses[stage.request.status] : 'Por solicitar'}</p>
    {stage.request?.evidence && <p className="whitespace-pre-wrap text-sm">Avance informado · {stage.request.evidence}</p>}
    {stage.receipt?.receiptUrl && <p className="text-sm">
      {stage.receipt.concept} · <a className="font-semibold underline" href={stage.receipt.receiptUrl} target="_blank" rel="noreferrer">Ver comprobante del gasto</a>
    </p>}
    {stage.request?.reviewNotes && <p className="whitespace-pre-wrap text-sm">Observaciones · {stage.request.reviewNotes}</p>}
    {error && <p role="alert" className="text-sm text-[var(--brand-wine-500)]">{error}</p>}
    {admin && isPending && (
      <div className="space-y-3">
        {needsEvidence && <p className="text-sm text-slate-600">La evidencia del avance está en la sección Hitos de la campaña.</p>}
        <label className="block text-sm">Observaciones de revisión
          <textarea className={field} value={notes} maxLength={2000} onChange={event => setNotes(event.target.value)} disabled={busy} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" disabled={busy} onClick={() => {
            if (window.confirm('¿Aprobar este desembolso simulado? Se descontará del saldo de campaña.')) void save('approve');
          }}>Aprobar desembolso</button>
          <button className={button} type="button" disabled={busy || !notes.trim()} onClick={() => void save('reject')}>Rechazar solicitud</button>
        </div>
      </div>
    )}
    {!admin && canSubmit && (editing ? (
      <form aria-label="Solicitar desembolso" className="space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
        {needsEvidence && <>
          <label className="block text-sm">Avance del hito anterior
            <textarea className={field} required maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} disabled={busy} />
          </label>
          <label className="block text-sm">Gasto verificado con comprobante
            <select className={field} required value={expenseId} onChange={event => setExpenseId(event.target.value)} disabled={busy}>
              <option value="">Selecciona un gasto</option>
              {context.expenses.map(expense => <option key={expense.id} value={expense.id}>{expense.concept} · {formatBudgetMoney(expense.amount, expense.currency)}</option>)}
            </select>
          </label>
          {context.expenses.length === 0 && <p className="text-sm text-slate-600">Registra el gasto en Movimientos de ejecución financiera y espera la verificación de su comprobante.</p>}
        </>}
        <div className="flex flex-wrap gap-2">
          <button className={button} type="submit" disabled={busy || (needsEvidence && (!expenseId || !notes.trim()))}>Enviar solicitud</button>
          <button className={button} type="button" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Cancelar</button>
        </div>
      </form>
    ) : <button className={button} type="button" onClick={() => setEditing(true)}>Solicitar desembolso</button>)}
  </article>;
}
