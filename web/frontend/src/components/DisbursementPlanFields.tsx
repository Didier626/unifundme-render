import type { CampaignMilestone } from '../types/campaign.types';

export interface DraftDisbursement {
  id: string;
  title: string;
  purpose: string;
  expectedEvidence: string;
  amount: string;
}

const fieldClass = 'block w-full rounded-xl border border-slate-300 bg-white p-2';

export function amountToCents(value: string): number {
  const match = /^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
}

export function plannedMilestones(milestones: CampaignMilestone[] = []) {
  return milestones.filter(stage => stage.disbursementCents != null)
    .sort((left, right) => (left.disbursementOrder ?? 0) - (right.disbursementOrder ?? 0));
}

export function DisbursementPlanFields({ items, setItems }: { items: DraftDisbursement[]; setItems: (items: DraftDisbursement[]) => void }) {
  function update(index: number, field: keyof Omit<DraftDisbursement, 'id'>, value: string) {
    setItems(items.map((item, row) => row === index ? { ...item, [field]: value } : item));
  }

  return <>
    <p className="text-sm text-slate-600">Opcional. Define en orden los hitos que necesitan fondos. Los desembolsos requieren alcanzar la meta y pasar una revisión.</p>
    {items.map((item, index) => (
      <fieldset key={item.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <legend className="px-1 text-sm font-semibold">Hito {index + 1}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Nombre del hito
            <input className={fieldClass} value={item.title} maxLength={200} onChange={event => update(index, 'title', event.target.value)} />
          </label>
          <label className="text-sm">Monto del desembolso (Bs)
            <input className={fieldClass} inputMode="decimal" value={item.amount} onChange={event => update(index, 'amount', event.target.value)} />
          </label>
        </div>
        <label className="block text-sm">Uso de los fondos
          <textarea className={fieldClass} value={item.purpose} maxLength={2000} onChange={event => update(index, 'purpose', event.target.value)} />
        </label>
        <label className="block text-sm">Evidencia prevista del avance
          <textarea className={fieldClass} value={item.expectedEvidence} maxLength={2000} onChange={event => update(index, 'expectedEvidence', event.target.value)} />
        </label>
        <button type="button" className="text-sm font-semibold underline" onClick={() => setItems(items.filter((_, row) => row !== index))}>Quitar hito {index + 1}</button>
      </fieldset>
    ))}
    <button type="button" className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
      disabled={items.length >= 20}
      onClick={() => setItems([...items, { id: crypto.randomUUID(), title: '', purpose: '', expectedEvidence: '', amount: '' }])}>
      Agregar hito de desembolso
    </button>
  </>;
}
