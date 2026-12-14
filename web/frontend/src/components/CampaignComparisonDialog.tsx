import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, X } from 'lucide-react';
import { fetchPublicCampaignById, type PublicCampaignDetail } from '../api/public-campaigns.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { useClock } from '../hooks/useClock';
import { rewardAmountRange, rewardUnavailableReason } from '../utils/rewardSelection';
import { campaignTypeLabel, isSupportedCampaignType } from '../utils/campaignType';
import { clampPercentForBar, computeFundingPercent } from '../utils/campaignFunding';
import { parseCampaignProposal } from '../utils/campaignProposal';
import { getImageUrl } from '../utils/image.utils';
import { getApiErrorStatus } from '../utils/apiError';
import { RequestErrorNotice } from './RequestErrorNotice';
import { CampaignProposal } from './CampaignProposal';

export interface ComparisonSelection {
  id: string;
  title: string;
}

interface Props {
  selected: ComparisonSelection[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

function useComparisonCampaign(id: string | undefined, selected: ComparisonSelection[]) {
  const load = useCallback(() => fetchPublicCampaignById(id!), [id]);
  return useAsyncResource(load, selected.some(item => item.id === id));
}

export function CampaignComparisonDialog({ selected, onClose, onRemove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const location = useLocation();
  const now = useClock();
  // The open dialog only removes campaigns. Keep each request in its original slot.
  const [campaignIds] = useState(() => selected.map(item => item.id));
  const resources = [
    useComparisonCampaign(campaignIds[0], selected),
    useComparisonCampaign(campaignIds[1], selected),
    useComparisonCampaign(campaignIds[2], selected),
  ];
  const columns = selected.map(item => ({ item, resource: resources[campaignIds.indexOf(item.id)] }));
  const rows: { label: string; render: (campaign: PublicCampaignDetail) => ReactNode }[] = [
    { label: 'Recaudación y progreso', render: campaign => <FundingProgress campaign={campaign} /> },
    { label: 'Meta de recaudación', render: campaign => amount(campaign.goalAmount, campaign.currency) },
    { label: 'Falta para la meta', render: campaign => {
      const { currentAmount, goalAmount, currency } = campaign;
      if (!Number.isFinite(currentAmount) || !Number.isFinite(goalAmount) || goalAmount <= 0) return 'Sin información';
      return currentAmount >= goalAmount ? 'Meta alcanzada' : amount(goalAmount - currentAmount, currency);
    } },
    { label: 'Donantes', render: campaign => Number.isFinite(campaign.investorCount) ? campaign.investorCount.toLocaleString('es-BO') : 'Sin información' },
    { label: 'Fecha de cierre', render: campaign => closingDate(campaign.endDate, now) },
    { label: 'Modalidad', render: campaign => campaignTypeLabel(campaign.campaignType) },
    { label: 'Categoría', render: campaign => campaign.categoryName || 'Sin categoría informada' },
    { label: 'Identidad del emprendedor', render: campaign => campaign.entrepreneurIdentityVerified === true ? 'Verificada'
      : campaign.entrepreneurIdentityVerified === false ? 'Sin verificar' : 'Sin información de verificación' },
    { label: 'Recompensas disponibles', render: campaign => <ComparisonRewards campaign={campaign} now={now} /> },
  ];

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const element = dialog.current;
    element?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  return <dialog ref={dialog} aria-labelledby="comparison-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-6xl overflow-y-auto rounded-2xl border border-gray-200 bg-gray-50 p-0 shadow-xl backdrop:bg-black/50 sm:w-[calc(100%-2rem)]">
    <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white p-4 sm:p-5">
      <h2 id="comparison-title" className="text-xl font-bold text-gray-900">Comparar campañas</h2>
      <button type="button" aria-label="Cerrar comparación" onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100"><X size={20} /></button>
    </header>
    <div className="space-y-6 p-3 sm:p-6">
      <p className="text-xs text-slate-600 sm:hidden">Desliza la tabla para ver todas las campañas.</p>
      <div role="region" aria-label="Tabla desplazable de comparación" tabIndex={0}
        className="overflow-x-auto overscroll-x-contain scroll-pl-28 scroll-pr-2 rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-700 sm:scroll-pl-40">
        <table aria-label="Indicadores de las campañas" className={`w-full table-fixed border-separate border-spacing-0 text-left text-sm text-slate-700 ${columns.length === 3 ? 'min-w-[43rem]' : 'min-w-[31rem]'}`}>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-28 border-r border-b border-slate-200 bg-slate-100 px-3 py-4 text-xs font-bold text-slate-800 sm:w-40 sm:px-4 sm:text-sm">Indicador</th>
              {columns.map(({ item, resource }) => (
                <th key={item.id} scope="col" className="border-r border-b border-slate-200 bg-white p-3 align-top font-normal last:border-r-0 sm:p-4">
                  <div className="mb-3 flex items-start justify-between gap-1.5">
                    <h3 className="wrap-anywhere font-bold leading-snug text-slate-900">{resource.data?.title || item.title}</h3>
                    <button type="button" aria-label={`Quitar ${item.title} de la comparación`} onClick={() => onRemove(item.id)}
                      className="shrink-0 rounded-lg p-1 text-slate-600 hover:bg-slate-100"><X size={17} aria-hidden="true" /></button>
                  </div>
                  {resource.loading ? <p role="status" className="text-xs">Cargando datos de campaña...</p>
                    : resource.error ? getApiErrorStatus(resource.error) === 404
                      ? <div role="alert" className="space-y-2 text-xs">
                        <p>Esta campaña ya no está disponible para consulta pública.</p>
                        <button type="button" onClick={resource.retry} className="action-button text-xs">Reintentar</button>
                      </div>
                      : <RequestErrorNotice error={resource.error} fallback="No se pudo cargar esta campaña para comparar." onRetry={resource.retry} />
                    : resource.data && <>
                      {resource.data.coverImageUrl && <img src={getImageUrl(resource.data.coverImageUrl)} alt="" className="mb-3 h-20 w-full rounded-lg object-cover sm:h-24" />}
                      <Link to={`/campaign/${resource.data.id}`} state={{ from: location.pathname + location.search }}
                        className="inline-block rounded-lg bg-green-50 px-3 py-2 text-xs font-bold text-green-800 hover:bg-green-100">Ver campaña</Link>
                    </>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, render }, index) => (
              <tr key={label} className="group">
                <th scope="row" className="sticky left-0 z-10 border-r border-b border-slate-200 bg-slate-100 px-3 py-3 align-top text-xs font-bold text-slate-800 group-last:border-b-0 sm:px-4 sm:text-sm">{label}</th>
                {columns.map(({ item, resource }) => (
                  <td key={item.id} className={`wrap-anywhere border-r border-b border-slate-200 px-3 py-3 align-top last:border-r-0 group-last:border-b-0 sm:px-4 ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50'}`}>
                    {resource.data && !resource.loading && !resource.error
                      ? render(resource.data)
                      : <span className="text-xs text-slate-500">{resource.loading ? '—' : 'Sin información'}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {columns.some(({ resource }) => resource.data && !resource.error) && (
        <section aria-labelledby="comparison-summary-title" className="space-y-3">
          <h3 id="comparison-summary-title" className="font-bold text-slate-900">Resumen de los proyectos</h3>
          <div className={`grid items-start gap-3 ${columns.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            {columns.map(({ item, resource }) => resource.data && !resource.loading && !resource.error
              ? <CampaignSummary key={item.id} campaign={resource.data} /> : null)}
          </div>
        </section>
      )}
    </div>
  </dialog>;
}

function CampaignSummary({ campaign }: { campaign: PublicCampaignDetail }) {
  const description = campaign.description?.trim() || '';
  const blocks = parseCampaignProposal(description);
  const firstBlock = blocks.find(block => block.kind === 'paragraph') ?? blocks[0];
  const intro = firstBlock?.kind === 'heading' ? firstBlock.text : firstBlock?.lines.join(' ') || '';
  const short = campaign.shortDescription?.trim() || intro.replace(/\*\*([^*]+)\*\*/g, '$1');
  const excerpt = short.length > 200 ? short.slice(0, 200).replace(/\s+\S*$/, '').trimEnd() + '…' : short;
  const proposal = description || short;

  return <article aria-label={campaign.title} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
    <h4 className="wrap-anywhere font-bold text-slate-900">{campaign.title}</h4>
    <p className="wrap-anywhere leading-relaxed text-slate-600">{excerpt || 'Sin objetivo informado'}</p>
    {proposal && proposal !== excerpt && (
      <details className="group/summary">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-bold text-green-800 [&::-webkit-details-marker]:hidden">
          <span className="group-open/summary:hidden">Leer más</span>
          <span className="hidden group-open/summary:inline">Leer menos</span>
          <ChevronDown size={15} aria-hidden="true" className="group-open/summary:rotate-180" />
        </summary>
        <CampaignProposal value={proposal} className="mt-3 border-t border-slate-200 pt-3 leading-relaxed text-slate-700" />
      </details>
    )}
  </article>;
}

function FundingProgress({ campaign }: { campaign: PublicCampaignDetail }) {
  const { goalAmount, currentAmount, currency, title } = campaign;
  const valid = Number.isFinite(goalAmount) && goalAmount > 0 && Number.isFinite(currentAmount);
  const percent = computeFundingPercent(currentAmount, goalAmount);
  const filled = clampPercentForBar(percent);
  const percentLabel = percent.toLocaleString('es-BO', { maximumFractionDigits: 1 }) + '%';

  return <div className="space-y-2">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-bold text-slate-900">
      <span>{amount(currentAmount, currency)}</span>
      {valid && <span className="text-green-800">{percentLabel}</span>}
    </div>
    {valid && <div role="progressbar" aria-label={`Progreso de ${title}`} aria-valuenow={filled} aria-valuetext={percentLabel}
      className="h-2 overflow-hidden rounded-full bg-slate-200">
      <div className="h-full rounded-full bg-[var(--brand-green)]" style={{ width: `${filled}%` }} />
    </div>}
  </div>;
}

function amount(value: number, currency: string) {
  if (!Number.isFinite(value)) return 'Sin información';
  return value.toLocaleString('es-BO', { maximumFractionDigits: 2 }) + ' ' + (currency || '(moneda no informada)');
}

function closingDate(value: string | null, now: number) {
  if (!value) return 'Sin fecha de cierre';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin información';
  const days = Math.ceil((date.getTime() - now) / 86_400_000);
  return <>
    <p>{date.toLocaleString('es-BO')}</p>
    {date.getTime() > now && <p className="mt-1 text-xs text-slate-600">{days === 1 ? '1 día restante' : `${days} días restantes`}</p>}
  </>;
}

function ComparisonRewards({ campaign, now }: { campaign: PublicCampaignDetail; now: number }) {
  const acceptsContributions = ['published', 'partially_funded'].includes(campaign.status)
    && isSupportedCampaignType(campaign.campaignType)
    && (!campaign.endDate || new Date(campaign.endDate).getTime() > now);
  if (!acceptsContributions) return <p>Esta campaña no acepta nuevos aportes.</p>;
  if (!Array.isArray(campaign.rewardTiers)) return <p>Sin información de recompensas</p>;
  const available = campaign.rewardTiers.filter(reward =>
    !rewardUnavailableReason(reward, now) && reward.currency === campaign.currency,
  ).map(reward => {
    const range = rewardAmountRange(reward, campaign.goalAmount);
    return {
      reward,
      min: Math.max(range.min, campaign.minInvestment),
      max: Math.min(range.max, campaign.maxInvestment ?? Infinity),
    };
  }).filter(range => range.min <= range.max);
  if (!available.length) return <p>No hay recompensas disponibles.</p>;
  const rewards = available.map(({ reward, min, max }) => <li key={reward.id} className="wrap-anywhere">
    <p className="font-semibold">{reward.title}</p>
    <p className="text-slate-600">{amount(min, reward.currency)} – {amount(max, reward.currency)}</p>
  </li>);
  return <div className="space-y-2">
    <ul className="space-y-2">{rewards.slice(0, 2)}</ul>
    {rewards.length > 2 && <details>
      <summary className="cursor-pointer font-bold text-green-800">Ver todas ({rewards.length})</summary>
      <ul className="mt-2 space-y-2">{rewards.slice(2)}</ul>
    </details>}
  </div>;
}
