import { RefreshButton } from './RefreshButton';
import { PaginationArrow } from './PaginationArrow';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  addCampaignFinancialMovement, deleteCampaignFinancialMovement, getCampaignFinancialMovements,
  getFinancialMovementHistory, updateCampaignFinancialMovement, uploadMovementReceipt,
} from '../api/campaign.api';
import type { CampaignFinancialMovement, CreateFinancialMovementDto, MovementType } from '../types/campaign.types';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { RequestErrorNotice } from './RequestErrorNotice';
import { FinancialMovementHistory } from './admin/FinancialMovementHistory';
import { getApiErrorStatus } from '../utils/apiError';

const buttonClass = 'rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const inputClass = 'mt-1 block w-full rounded-lg border border-slate-300 p-2 disabled:bg-slate-100';
const statuses: Record<string, string> = {
  pending: 'Pendiente de revisión', verified: 'Verificado', audited: 'Auditado', flagged: 'Observado', rejected: 'Rechazado',
};

function canEdit(movement: CampaignFinancialMovement) {
  return movement.source === 'manual' && !movement.investmentId;
}

function canDelete(movement: CampaignFinancialMovement) {
  return canEdit(movement) && movement.status === 'pending' && movement.hasBeenReviewed === false
    && !movement.reviewedAt && !movement.reviewedBy && movement.reviewNotes == null;
}

export function CampaignFinancialMovements({ campaignId, onChanged, refreshKey = 0 }: { campaignId: string; onChanged?: () => Promise<void>; refreshKey?: number }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const load = useCallback(() => getCampaignFinancialMovements(campaignId, { page, limit: 10, type }), [campaignId, page, type]);
  const resource = useAsyncResource(load);
  const { refetch } = resource;
  useEffect(() => { if (refreshKey > 0) void refetch(); }, [refreshKey, refetch]);
  const [editor, setEditor] = useState<CampaignFinancialMovement | 'new' | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [confirmation, setConfirmation] = useState('');
  const lock = useRef(false);

  async function refreshAfterMutation(message: string) {
    setConfirmation(message);
    setHistory(null);
    await Promise.all([resource.refetch(), onChanged?.()]);
  }

  async function remove(movement: CampaignFinancialMovement) {
    if (lock.current || !window.confirm(`¿Retirar el movimiento «${movement.concept}»? Se conservará su historial.`)) return;
    lock.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await deleteCampaignFinancialMovement(campaignId, movement.id);
      await refreshAfterMutation('Movimiento retirado. Su historial se conserva.');
      if (page > 1 && resource.data?.data.length === 1) setPage(page - 1);
    } catch (error) {
      if (getApiErrorStatus(error) === 404) {
        await refreshAfterMutation('El movimiento ya no está en el listado. Su historial se conserva.');
        if (page > 1 && resource.data?.data.length === 1) setPage(page - 1);
      } else {
        setFailure(error);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <section aria-label="Movimientos financieros" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-bold text-slate-900">Movimientos de ejecución financiera</h3>
      <div className="flex gap-2">
        <RefreshButton label="Actualizar movimientos" onClick={() => void resource.refetch()} disabled={busy || editor !== null} refreshing={resource.refreshing || resource.loading} />
        <button type="button" className={buttonClass} disabled={busy || editor !== null}
          onClick={() => { setConfirmation(''); setFailure(null); setEditor('new'); }}>Registrar movimiento</button>
      </div>
    </header>
    <p className="text-sm text-slate-600">Consulta aportes, reembolsos, retiros y desembolsos automáticos. Registra aquí los gastos e ingresos del proyecto para su revisión.</p>
    {confirmation && <p role="status" className="rounded-xl bg-green-50 p-3 text-green-900">{confirmation}</p>}
    {failure !== null && <RequestErrorNotice error={failure} fallback="No se pudo retirar el movimiento. Puedes reintentar." />}
    {editor !== null && <MovementEditor key={editor === 'new' ? 'new' : editor.id} campaignId={campaignId}
      movement={editor === 'new' ? null : editor} onBusy={setBusy} onCancel={() => setEditor(null)}
      onConfirmed={() => refreshAfterMutation('Movimiento guardado. Los datos confirmados se conservaron.')}
      onComplete={() => setEditor(null)} />}
    <label className="block text-sm">Tipo de movimiento
      <select className={inputClass} value={type} disabled={busy || editor !== null}
        onChange={event => { setType(event.target.value); setPage(1); setHistory(null); }}>
        <option value="">Todos</option><option value="income">Ingresos</option><option value="expense">Gastos</option><option value="transfer">Transferencias</option>
      </select>
    </label>
    {resource.error != null && <RequestErrorNotice error={resource.error} fallback="No se pudieron cargar los movimientos."
      stale={resource.data !== null} onRetry={resource.retry} retrying={resource.loading || resource.refreshing} />}
    {resource.loading ? <p role="status">Cargando movimientos…</p> : resource.data && <>
      {resource.data.data.length === 0 && <p className="text-sm leading-snug text-slate-600">No hay movimientos con este filtro.</p>}
      {resource.data.data.map(movement => <article key={movement.id} aria-label={movement.concept} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h4 className="font-bold">{movement.concept}</h4>
        <p>{{ income: 'Ingreso', expense: 'Gasto', transfer: 'Transferencia simulada' }[movement.type]} · {movement.currency} {movement.amount.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {movement.movementDate.slice(0, 10)}</p>
        <p>{movement.category} · {statuses[movement.status] ?? 'Estado sin identificar'}</p>
        {movement.referenceNumber && <p>Referencia {movement.referenceNumber}</p>}
        {movement.notes && <p className="whitespace-pre-wrap">{movement.notes}</p>}
        {movement.reviewNotes && <p>Observaciones de revisión {movement.reviewNotes}</p>}
        {movement.receiptUrl && <a href={movement.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-green-800 underline">Abrir comprobante</a>}
        {!canEdit(movement) && <p className="text-sm text-slate-600">Este movimiento se conserva para consulta y auditoría.</p>}
        <div className="flex flex-wrap gap-2">
          {canEdit(movement) && <button type="button" className={buttonClass} disabled={busy || editor !== null}
            onClick={() => { setFailure(null); setEditor(movement); }}>Corregir movimiento</button>}
          {canDelete(movement) && <button type="button" className={buttonClass} disabled={busy || editor !== null}
            onClick={() => void remove(movement)}>Retirar movimiento</button>}
          <button type="button" className={buttonClass} onClick={() => setHistory(history === movement.id ? null : movement.id)}>Ver historial</button>
        </div>
        {history === movement.id && <MovementHistory key={movement.id} campaignId={campaignId} movementId={movement.id} />}
      </article>)}
      {resource.data.meta.totalPages > 1 ? (
        <nav aria-label="Páginas de movimientos" className="flex items-center gap-2 text-xs text-slate-600">
          <PaginationArrow direction="previous" disabled={page <= 1 || busy || editor !== null} onClick={() => setPage(page - 1)} />
          <span>Página {page} de {resource.data.meta.totalPages}</span>
          <PaginationArrow direction="next" disabled={page >= resource.data.meta.totalPages || busy || editor !== null} onClick={() => setPage(page + 1)} />
        </nav>
      ) : resource.data.data.length > 0 && (
        <p className="text-xs text-slate-600">Página {page} de {resource.data.meta.totalPages}</p>
      )}
    </>}
  </section>;
}

function MovementHistory({ campaignId, movementId }: { campaignId: string; movementId: string }) {
  const load = useCallback(() => getFinancialMovementHistory(campaignId, movementId), [campaignId, movementId]);
  const resource = useAsyncResource(load);
  if (resource.loading) return <p role="status">Cargando historial…</p>;
  if (resource.error) return <RequestErrorNotice error={resource.error} fallback="No se pudo cargar el historial." onRetry={resource.retry} />;
  return <FinancialMovementHistory entries={resource.data ?? []} />;
}

function MovementEditor({ campaignId, movement, onBusy, onCancel, onConfirmed, onComplete }: {
  campaignId: string; movement: CampaignFinancialMovement | null; onBusy: (busy: boolean) => void;
  onCancel: () => void; onConfirmed: () => Promise<void>; onComplete: () => void;
}) {
  const [clientId] = useState(() => crypto.randomUUID());
  const notesId = useId();
  const [type, setType] = useState<MovementType>(movement?.type === 'income' ? 'income' : 'expense');
  const [concept, setConcept] = useState(movement?.concept ?? '');
  const [category, setCategory] = useState(movement?.category ?? '');
  const [amount, setAmount] = useState(movement ? String(movement.amount) : '');
  const [date, setDate] = useState(movement?.movementDate.slice(0, 10) ?? '');
  const [reference, setReference] = useState(movement?.referenceNumber ?? '');
  const [notes, setNotes] = useState(movement?.notes ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [receiptId, setReceiptId] = useState(() => crypto.randomUUID());
  const [saved, setSaved] = useState<CampaignFinancialMovement | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const lock = useRef(false);

  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setFailure(null);
    try {
      const dto: CreateFinancialMovementDto = {
        clientId, type, concept: concept.trim(), category: category.trim(), amount: Number(amount),
        movementDate: date, referenceNumber: reference.trim(), notes: notes.trim(),
      };
      let confirmed = saved;
      if (!confirmed) {
        confirmed = movement
          ? await updateCampaignFinancialMovement(campaignId, movement.id, {
            concept: dto.concept, category: dto.category, referenceNumber: dto.referenceNumber, notes: dto.notes,
          })
          : await addCampaignFinancialMovement(campaignId, dto);
        setSaved(confirmed);
        await onConfirmed();
      }
      if (file) {
        await uploadMovementReceipt(campaignId, confirmed.id, file, receiptId);
        await onConfirmed();
      }
      onComplete();
    } catch (error) {
      setFailure(error);
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }

  return <form aria-label={movement ? 'Corregir movimiento financiero' : 'Registrar movimiento financiero'} className="rounded-xl bg-slate-50 p-4 space-y-4"
    onSubmit={event => { event.preventDefault(); void save(); }}>
    <h4 className="font-bold">{movement ? 'Corregir movimiento' : 'Nuevo movimiento'}</h4>
    {movement && <p className="text-sm">El monto, tipo y fecha se conservan. Corregir datos o reemplazar el comprobante de un movimiento revisado lo devuelve a revisión pendiente.</p>}
    {saved && <p role="status">Los datos del movimiento ya están guardados. Falta confirmar el comprobante seleccionado.</p>}
    {failure !== null && <RequestErrorNotice error={failure} fallback="No se pudo completar el guardado. Los campos y el archivo se conservan para reintentar." />}
    <fieldset disabled={busy || saved !== null} className="grid gap-3 sm:grid-cols-2">
      <label>Tipo<select className={inputClass} value={type} disabled={movement !== null} onChange={e => setType(e.target.value as MovementType)}><option value="expense">Gasto</option><option value="income">Ingreso</option></select></label>
      <label>Fecha<input className={inputClass} type="date" required disabled={movement !== null} value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Concepto<input className={inputClass} required minLength={3} maxLength={200} value={concept} onChange={e => setConcept(e.target.value)} /></label>
      <label>Categoría<input className={inputClass} required minLength={2} maxLength={150} value={category} onChange={e => setCategory(e.target.value)} /></label>
      <label>Monto<input className={inputClass} type="number" required min="0.01" max="9999999999999.99" step="0.01" disabled={movement !== null} value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label>Referencia<input className={inputClass} maxLength={100} value={reference} onChange={e => setReference(e.target.value)} /></label>
      <div className="sm:col-span-2"><label htmlFor={notesId}>Notas</label><textarea id={notesId} className={inputClass} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></div>
    </fieldset>
    <label className="block">Comprobante PDF o imagen, hasta 10 MB
      <input type="file" disabled={busy} accept=".pdf,.jpg,.jpeg,.png,.webp" className={inputClass} onChange={e => {
        setFile(e.target.files?.[0] ?? null);
        setReceiptId(crypto.randomUUID());
      }} />
    </label>
    <div className="flex gap-3">
      <button type="submit" className={buttonClass} disabled={busy}>{busy ? 'Guardando…' : saved ? 'Reintentar comprobante' : 'Guardar movimiento'}</button>
      <button type="button" className={buttonClass} disabled={busy} onClick={onCancel}>{saved ? 'Cerrar formulario' : 'Cancelar'}</button>
    </div>
  </form>;
}
