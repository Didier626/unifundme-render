import { lazy, useState } from 'react';
import { AsyncContent } from '../AsyncContent.tsx';
import { FundAllocationPlan } from './transparency/FundAllocationPlan';
import { PublicEvidenceDocuments } from './transparency/PublicEvidenceDocuments';
import { usePublicCampaignDocuments } from '../../hooks/usePublicCampaignDocuments';
import { usePublicCampaignFinance } from '../../hooks/usePublicCampaignFinance';
import type { CampaignMilestone } from '../../types/campaign.types';
import { plannedMilestones } from '../DisbursementPlanFields';
import { formatBudgetMoney } from '../../utils/fundingPlan';

const PublicFinancialAuditing = lazy(() =>
  import('./transparency/PublicFinancialAuditing').then((module) => ({
    default: module.PublicFinancialAuditing,
  })),
);

export type TransparencySubTab = 'presupuesto' | 'auditoria' | 'evidencias';

interface Props {
  campaignId: string;
  goalAmount: number;
  currency?: string;
  milestones?: CampaignMilestone[];
  startDate?: string | Date | null;
  createdAt?: string | Date | null;
}

export function CampaignTransparencySection({
  campaignId,
  goalAmount,
  currency = 'BOB',
  milestones,
  startDate,
  createdAt,
}: Props) {
  const [subTab, setSubTab] = useState<TransparencySubTab>('presupuesto');
  const disbursements = plannedMilestones(milestones);

  // State for data
  const { finance, loading, error: financeError, retry: retryFinance } = usePublicCampaignFinance(campaignId);
  const { documents, loading: documentsLoading, error: documentsError, retry: retryDocuments } = usePublicCampaignDocuments(campaignId);

  return (
    <div className="space-y-6 font-['Plus Jakarta Sans',sans-serif]">
      {/* ── Sub-navigation bar ── */}
      <div className="bg-white rounded-2xl p-2 border border-slate-100 shadow-sm flex items-center gap-1.5 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setSubTab('presupuesto')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-[12px]  tracking-wider shrink-0 transition-all border-none cursor-pointer ${
            subTab === 'presupuesto'
              ? 'bg-[var(--neutral-900)] text-white shadow-md'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50 bg-transparent'
          }`}
        >
          <span>Plan de fondos</span>
        </button>

        <button
          onClick={() => setSubTab('auditoria')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-[12px]  tracking-wider shrink-0 transition-all border-none cursor-pointer ${
            subTab === 'auditoria'
              ? 'bg-[var(--neutral-900)] text-white shadow-md'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50 bg-transparent'
          }`}
        >
          <span>Auditoría y movimientos</span>
        </button>

        <button
          onClick={() => setSubTab('evidencias')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-[12px]  tracking-wider shrink-0 transition-all border-none cursor-pointer ${
            subTab === 'evidencias'
              ? 'bg-[var(--neutral-900)] text-white shadow-md'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50 bg-transparent'
          }`}
        >
          <span>Evidencias ({documents.length})</span>
        </button>

      </div>

      {/* ── Sub-Tab Contents ── */}
      {subTab === 'presupuesto' && <>
        {disbursements.length > 0 && <section aria-label="Plan de desembolsos por hitos" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-lg font-bold">Desembolsos por hitos</h3>
          <ol className="space-y-4">
            {disbursements.map(stage => <li key={stage.id} className="rounded-xl bg-slate-50 p-4">
              <h4 className="font-semibold">{stage.title} · {formatBudgetMoney((stage.disbursementCents ?? 0) / 100, currency)}</h4>
              <p className="whitespace-pre-wrap text-sm">{stage.description}</p>
              <p className="whitespace-pre-wrap text-sm text-slate-600">Evidencia prevista · {stage.disbursementEvidence}</p>
            </li>)}
          </ol>
        </section>}
        <FundAllocationPlan campaignId={campaignId} goalAmount={goalAmount} currency={currency} />
      </>}

      {subTab === 'auditoria' && (
        <AsyncContent label="Cargando estadísticas...">
          <PublicFinancialAuditing
            campaignId={campaignId}
            finance={finance}
            loading={loading}
            error={financeError}
            onRetry={retryFinance}
            startDate={startDate}
            createdAt={createdAt}
          />
        </AsyncContent>
      )}

      {subTab === 'evidencias' && (
        <PublicEvidenceDocuments
          documents={documents}
          loading={documentsLoading}
          error={documentsError}
          onRetry={retryDocuments}
        />
      )}

    </div>
  );
}

