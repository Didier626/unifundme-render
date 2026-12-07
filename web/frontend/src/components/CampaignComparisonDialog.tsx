import { useCallback, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { fetchPublicCampaignById, type PublicCampaignDetail } from '../api/public-campaigns.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { useClock } from '../hooks/useClock';
import { rewardAmountRange, rewardUnavailableReason } from '../utils/rewardSelection';
import { campaignTypeLabel, isSupportedCampaignType } from '../utils/campaignType';
import { getImageUrl } from '../utils/image.utils';
import { getApiErrorStatus } from '../utils/apiError';
import { RequestErrorNotice } from './RequestErrorNotice';

export interface ComparisonSelection {
  id: string;
  title: string;
}

interface Props {
  selected: ComparisonSelection[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

export function CampaignComparisonDialog({ selected, onClose, onRemove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl overflow-y-auto rounded-2xl border border-gray-200 bg-gray-50 p-0 shadow-xl backdrop:bg-black/50">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b bg-white p-5">
      <h2 id="comparison-title" className="text-xl font-bold text-gray-900">Comparar campañas</h2>
      <button type="button" aria-label="Cerrar comparación" onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100"><X size={20} /></button>
    </header>
    <div className={`grid gap-4 p-4 sm:p-6 ${selected.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
      {selected.map(campaign => <ComparisonCampaign key={campaign.id} selected={campaign} onRemove={() => onRemove(campaign.id)} />)}
    </div>
  </dialog>;
}

function ComparisonCampaign({ selected, onRemove }: { selected: ComparisonSelection; onRemove: () => void }) {
  const load = useCallback(() => fetchPublicCampaignById(selected.id), [selected.id]);
  const resource = useAsyncResource(load);
  const location = useLocation();
  const now = useClock();
  const campaign = resource.data;

  return <article aria-label={campaign?.title || selected.title} className="min-w-0 rounded-xl border border-gray-200 bg-white p-5">
    <div className="mb-5 flex items-start justify-between gap-3">
      <h3 className="break-words text-lg font-bold text-gray-900">{campaign?.title || selected.title}</h3>
      <button type="button" aria-label={`Quitar ${selected.title} de la comparación`} onClick={onRemove} className="shrink-0 rounded-lg p-1 text-gray-500 hover:bg-gray-100"><X size={18} /></button>
    </div>
    {resource.loading ? <p role="status">Cargando datos de campaña...</p>
      : resource.error ? getApiErrorStatus(resource.error) === 404
        ? <div role="alert" className="space-y-3 text-sm text-gray-600">
          <p>Esta campaña ya no está disponible para consulta pública.</p>
          <button type="button" onClick={resource.retry} className="action-button font-semibold text-green-800">Reintentar</button>
        </div>
        : <RequestErrorNotice error={resource.error} fallback="No se pudo cargar esta campaña para comparar." onRetry={resource.retry} />
      : campaign && <>
        {campaign.coverImageUrl && <img src={getImageUrl(campaign.coverImageUrl)} alt="" className="mb-5 h-36 w-full rounded-lg object-cover" />}
        <dl className="space-y-5 text-sm">
          <div><dt className="font-semibold text-gray-500">Objetivo</dt><dd className="mt-1 whitespace-pre-wrap break-words line-clamp-6">{campaign.description || campaign.shortDescription || 'Sin objetivo informado'}</dd></div>
          <div><dt className="font-semibold text-gray-500">Categoría</dt><dd className="mt-1">{campaign.categoryName || 'Sin categoría informada'}</dd></div>
          <div><dt className="font-semibold text-gray-500">Modalidad</dt><dd className="mt-1">{campaignTypeLabel(campaign.campaignType)}</dd></div>
          <div><dt className="font-semibold text-gray-500">Meta</dt><dd className="mt-1 font-bold">{amount(campaign.goalAmount, campaign.currency)}</dd></div>
          <div><dt className="font-semibold text-gray-500">Recaudación</dt><dd className="mt-1 font-bold">{amount(campaign.currentAmount, campaign.currency)}</dd></div>
          <div><dt className="font-semibold text-gray-500">Progreso</dt><dd className="mt-1">
            {Number.isFinite(campaign.goalAmount) && campaign.goalAmount > 0 && Number.isFinite(campaign.currentAmount)
              ? (campaign.currentAmount / campaign.goalAmount * 100).toLocaleString('es-BO', { maximumFractionDigits: 1 }) + '%'
              : 'Sin información'}
          </dd></div>
          <div><dt className="font-semibold text-gray-500">Fecha de cierre</dt><dd className="mt-1">{closingDate(campaign.endDate)}</dd></div>
          <div><dt className="font-semibold text-gray-500">Identidad del emprendedor</dt><dd className="mt-1">
            <span>{campaign.entrepreneurIdentityVerified === true ? 'Verificada'
              : campaign.entrepreneurIdentityVerified === false ? 'Sin verificar' : 'Sin información de verificación'}</span>
            <p className="mt-1 text-xs text-gray-500">Corresponde a la revisión de identidad del emprendedor.</p>
          </dd></div>
          <div><dt className="font-semibold text-gray-500">Recompensas disponibles</dt><dd className="mt-1"><ComparisonRewards campaign={campaign} now={now} /></dd></div>
        </dl>
        <Link to={`/campaign/${campaign.id}`} state={{ from: location.pathname + location.search }}
          className="mt-6 inline-block rounded-xl bg-green-800 px-4 py-2 text-sm font-semibold text-white">Ver campaña</Link>
      </>}
  </article>;
}

function amount(value: number, currency: string) {
  if (!Number.isFinite(value)) return 'Sin información';
  return value.toLocaleString('es-BO', { maximumFractionDigits: 2 }) + ' ' + (currency || '(moneda no informada)');
}

function closingDate(value: string | null) {
  if (!value) return 'Sin fecha de cierre';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Sin información' : date.toLocaleString('es-BO');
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
  return <ul className="space-y-3">
    {available.map(({ reward, min, max }) => <li key={reward.id} className="break-words">
        <p className="font-semibold">{reward.title}</p>
        <p className="text-gray-600">{amount(min, reward.currency)} – {amount(max, reward.currency)}</p>
      </li>)}
  </ul>;
}
