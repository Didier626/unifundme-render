import { CAMPAIGN_FILTERS, campaignStatusLabel, matchesCampaignGroup, type CampaignGroupFilter } from '../../utils/campaignStatus';
import { useState, useMemo } from 'react';
import { RequestErrorNotice } from '../RequestErrorNotice';
import type { EntrepreneurCampaign } from '../../types/campaign.types';
import {
  Lightbulb,
  X,
  SlidersHorizontal,
  Clock,
  FolderOpen,
  PlusCircle,
  ChevronRight,
  TrendingUp,
  Users,
  Loader2,
  AlertCircle
} from 'lucide-react';

type ModalType = 'profile' | 'personal' | 'company' | 'address' | 'banking' | 'avatar' | 'new-campaign' | null;

interface Props {
  openModal: (type: ModalType) => void;
  hasBanking: boolean;
  campaigns: EntrepreneurCampaign[];
  loading: boolean;
  loadError?: unknown;
  onRetry?: () => void;
  onCampaignClick: (campaign: EntrepreneurCampaign) => void;
}


export function CampaignsFeed({ openModal, hasBanking, campaigns, loading, loadError, onRetry, onCampaignClick }: Props) {
  const [showTip, setShowTip] = useState(true);
  const [filter, setFilter] = useState<CampaignGroupFilter>('all');

  const calculatePercentage = (current: number, goal: number) => {
    if (!goal) return 0;
    return Math.min(Math.round((current / goal) * 100), 100);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'partially_funded':
      case 'funded':
      case 'published': return 'bg-[var(--brand-green)] border-gray-100';
      case 'draft': return 'bg-slate-500 border-slate-400';
      case 'pending_review':
      case 'in_review': return 'bg-[var(--brand-wine-400)] border-amber-300';
      case 'approved': return 'bg-[var(--brand-green)] border-gray-100';
      case 'failed':
      case 'rejected': return 'bg-red-500 border-red-300';
      case 'suspended': return 'bg-amber-600 border-amber-300';
      case 'completed': return 'bg-indigo-500 border-indigo-300';
      default: return 'bg-slate-400 border-slate-300';
    }
  };

  const getStatusLabel = campaignStatusLabel;
  const filteredCampaigns = useMemo(
    () => campaigns.filter(c => matchesCampaignGroup(c.status, filter)),
    [campaigns, filter],
  );
  const filterTabs = CAMPAIGN_FILTERS;

  return (
    <div className="w-full min-w-0 flex flex-col gap-4 lg:gap-8 font-['Plus Jakarta Sans',sans-serif]">

      {/* Tip card */}
      {!hasBanking && showTip && (
        <div className="bg-white rounded-lg lg:rounded-[32px] shadow-sm p-4 sm:p-5 lg:p-8 flex justify-between items-start animate-in fade-in slide-in-from-bottom-4 duration-500 border border-gray-100 relative overflow-hidden group">
          <div className="hidden lg:block absolute top-0 right-0 w-32 h-32 bg-[var(--brand-green-50)] rounded-full blur-3xl -mr-16 -mt-16 opacity-50 group-hover:scale-110 transition-transform"></div>

          <div className="relative z-10 flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
            <div className="hidden sm:flex w-10 h-10 lg:w-14 lg:h-14 bg-[var(--brand-green-50)] rounded-md lg:rounded-2xl items-center justify-center text-[var(--brand-green)] shrink-0 shadow-inner">
              <Lightbulb size={28} strokeWidth={2.5} />
            </div>
            <div className="min-w-0 flex-1 pr-7">
              <div className="font-black text-[15px] lg:text-[18px] text-[var(--neutral-900)] mb-2 tracking-tight">Optimiza tu flujo de capital</div>
              <div className="text-[12px] lg:text-[14px] text-slate-500 font-medium leading-[1.6] max-w-md">Vincular tus credenciales bancarias es un requisito de cumplimiento para habilitar la dispersión de fondos.</div>
              <button
                onClick={() => openModal('banking')}
                className="mt-4 lg:mt-5 max-w-full text-left bg-[var(--neutral-900)] hover:bg-[var(--brand-green)] text-white border-none rounded-md lg:rounded-xl px-4 lg:px-6 py-2.5 lg:py-3 text-[12px] lg:text-[14px] font-black cursor-pointer transition-all active:scale-95 shadow-lg shadow-[var(--neutral-900)]/20/10 flex items-center gap-2 group/btn"
              >
                Vincular cuenta bancaria
                <ChevronRight size={16} className="shrink-0 group-hover/btn:translate-x-1 transition-transform" strokeWidth={3} />
              </button>
            </div>
          </div>
          <button
            onClick={() => setShowTip(false)}
            aria-label="Ocultar consejo bancario"
            className="absolute right-2 top-2 z-20 p-2 hover:bg-slate-50 rounded-xl transition-all cursor-pointer text-slate-300 hover:text-red-500 shrink-0 border-none bg-transparent"
          >
            <X size={20} strokeWidth={2.5} />
          </button>
        </div>
      )}

      {/* Internal Tabs for Filtering */}
      <div role="group" aria-label="Filtrar campañas por estado" className="flex w-full min-w-0 flex-wrap gap-2 rounded-2xl border border-gray-100 bg-white p-2 shadow-sm">
        {filterTabs.map((tab) => (
          <button
            key={tab.value}
            aria-pressed={filter === tab.value}
            onClick={() => setFilter(tab.value as CampaignGroupFilter)}
            className={`
              shrink-0 whitespace-nowrap px-3 py-2 rounded-md lg:rounded-xl text-[12px] font-semibold transition-all cursor-pointer border-none
              ${filter === tab.value
                ? 'bg-[var(--neutral-900)] text-white shadow-lg shadow-[var(--neutral-900)]/20/10'
                : 'bg-transparent text-slate-500 hover:bg-[var(--brand-green-50)] hover:text-[var(--brand-green)]'
              }
            `}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Campaigns list */}
      <div className="bg-white rounded-lg lg:rounded-[40px] shadow-sm p-4 sm:p-5 lg:p-8 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150 border border-gray-100">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-5 lg:mb-10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 lg:w-10 lg:h-10 bg-[var(--neutral-900)] text-white rounded-md lg:rounded-xl flex items-center justify-center">
              <SlidersHorizontal size={18} strokeWidth={2.5} />
            </div>
            <span className="text-[15px] lg:text-[20px] font-black text-[var(--neutral-900)] tracking-tight leading-none">
              Campañas creadas
            </span>
          </div>
          <button
            onClick={() => openModal('new-campaign')}
            className="bg-[var(--brand-green)] hover:bg-[var(--neutral-900)] text-white border-none rounded-md lg:rounded-xl px-4 py-2.5 lg:py-3 text-[12px] font-black cursor-pointer transition-all active:scale-95 flex items-center justify-center gap-2 shadow-lg shadow-[var(--neutral-900)]/20/10"
          >
            <PlusCircle size={16} strokeWidth={3} />
            Nueva campaña
          </button>
        </div>

        {loading ? (
          <div role="status" aria-label="Cargando campañas" className="py-16 lg:py-24 flex flex-col items-center justify-center gap-4 lg:gap-6">
            <Loader2 className="w-9 h-9 lg:w-12 lg:h-12 text-[var(--brand-green)] animate-spin" strokeWidth={2.5} />
            <p className="text-slate-400 text-[10px] lg:text-[11px] font-black tracking-[0.2em]">Recuperando proyecciones...</p>
          </div>
        ) : loadError ? (
          <RequestErrorNotice
            error={loadError}
            fallback="No se pudieron cargar tus campañas. Intenta nuevamente."
            onRetry={onRetry}
          />
        ) : filteredCampaigns.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 lg:gap-10">
            {filteredCampaigns.map((campaign) => (
              <div
                key={campaign.id}
                onClick={() => onCampaignClick(campaign)}
                className="border border-gray-100 rounded-lg lg:rounded-[32px] overflow-hidden hover:shadow-2xl transition-all group cursor-pointer bg-white relative ring-1 ring-[var(--brand-green-50)]/50"
              >
                <div className="h-40 sm:h-52 lg:h-[240px] bg-slate-100 relative overflow-hidden">
                  {campaign.coverImageUrl ? (
                    <img
                      src={campaign.coverImageUrl}
                      alt={campaign.title}
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-1000"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-[var(--neutral-900)] to-[var(--brand-green)] group-hover:scale-110 transition-transform duration-1000 flex items-center justify-center">
                      <TrendingUp size={64} className="text-white/10" strokeWidth={1} />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[var(--neutral-900)] via-transparent to-transparent opacity-80"></div>

                  {/* Vista previa Badge */}
                  <div className="absolute top-3 left-3 lg:top-6 lg:left-6 z-20 bg-white/10 backdrop-blur-md border border-white/20 px-3 py-1.5 rounded-lg flex items-center gap-2">
                    <AlertCircle size={12} className="text-white" strokeWidth={3} />
                    <span className="text-[10px] font-black text-white">Vista previa</span>
                  </div>

                  <span className={`${getStatusColor(campaign.status)} text-white text-[10px] font-black   px-3 lg:px-4 py-1.5 rounded-full z-10 shadow-lg absolute top-3 right-3 lg:top-6 lg:right-6 border`}>
                    {getStatusLabel(campaign.status)}
                  </span>
                </div>

                <div className="p-4 lg:p-8">
                  <div className="flex justify-between items-start gap-4 mb-2">
                    <div className="font-black text-[16px] lg:text-[22px] text-[var(--neutral-900)] leading-tight group-hover:text-[var(--brand-green)] transition-colors line-clamp-1 tracking-tight">{campaign.title}</div>
                    <div className="bg-[var(--brand-green-50)] text-[var(--brand-green)] px-2.5 lg:px-3 py-1 rounded-md lg:rounded-lg text-[13px] lg:text-[16px] font-black tracking-tighter">
                      {calculatePercentage(campaign.currentAmount, campaign.goalAmount)}%
                    </div>
                  </div>

                  <div className="text-[13px] lg:text-[14px] text-slate-500 font-medium mb-5 lg:mb-8 line-clamp-2 leading-relaxed lg:min-h-[42px]">
                    {campaign.shortDescription || 'Sin resumen ejecutivo disponible para esta proyección financiera en este momento.'}
                  </div>

                  <div className="grid grid-cols-2 gap-3 lg:gap-6 mb-5 lg:mb-6">
                    <div className="bg-slate-50 p-3 lg:p-4 rounded-lg lg:rounded-2xl border border-slate-100">
                      <span className="text-[10px] lg:text-[11px] font-black text-slate-400 block mb-1">Impacto logrado</span>
                      <span className="text-[16px] lg:text-[20px] font-black text-[var(--neutral-900)] block tracking-tighter leading-none">
                        Bs. {campaign.currentAmount.toLocaleString('es-BO')}
                      </span>
                    </div>
                    <div className="bg-slate-50 p-3 lg:p-4 rounded-lg lg:rounded-2xl border border-slate-100">
                      <span className="text-[10px] lg:text-[11px] font-black text-slate-400 block mb-1">Meta estratégica</span>
                      <span className="text-[16px] lg:text-[20px] font-black text-[var(--brand-green)] block tracking-tighter leading-none">
                        Bs. {campaign.goalAmount.toLocaleString('es-BO')}
                      </span>
                    </div>
                  </div>

                  <div className="h-2.5 lg:h-4 bg-slate-100 rounded-full overflow-hidden mb-5 lg:mb-8 shadow-inner relative">
                    <div
                      className="h-full bg-gradient-to-r from-[var(--brand-lime-300)] via-[var(--brand-green)] to-[var(--brand-green)] rounded-full transition-all duration-1000 ease-out shadow-[0_0_12px_color-mix(in_srgb,var(--brand-green-500)_30%,transparent)]"
                      style={{ width: `${calculatePercentage(campaign.currentAmount, campaign.goalAmount)}%` }}
                    ></div>
                  </div>

                  <div className="flex flex-wrap justify-between items-center gap-3 lg:gap-4 text-[10px] lg:text-[11px] font-black text-slate-400">
                    <div className="flex items-center gap-2 lg:gap-3">
                      <div className="w-7 h-7 lg:w-8 lg:h-8 rounded-md lg:rounded-lg bg-[var(--brand-green-50)] flex items-center justify-center text-[var(--brand-green)]">
                        <Users size={16} strokeWidth={2.5} />
                      </div>
                      <span className="text-slate-700">{campaign.investorCount} donantes activos</span>
                    </div>
                    <div className="flex items-center gap-2 bg-[var(--neutral-900)] text-white px-3 lg:px-4 py-1.5 lg:py-2 rounded-lg lg:rounded-xl shadow-lg shadow-[var(--neutral-900)]/20/10">
                      <Clock size={12} strokeWidth={3} />
                      {campaign.status === 'published' ? 'Donación abierta' : getStatusLabel(campaign.status)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-16 lg:py-24 text-center bg-slate-50/20 border-[2px] border-dashed border-gray-100 rounded-lg lg:rounded-[40px] flex flex-col items-center animate-in fade-in zoom-in-95 duration-500 px-4">
            <div className="w-16 h-16 lg:w-20 lg:h-20 bg-white rounded-2xl lg:rounded-[28px] shadow-sm flex items-center justify-center text-[var(--brand-green-200)] mb-5 lg:mb-6 group hover:scale-110 transition-transform">
              <FolderOpen size={40} strokeWidth={1} />
            </div>
            <p className="text-[var(--neutral-900)] font-black text-[16px] lg:text-[20px] mb-2 tracking-tight">Sin campañas en esta categoría</p>
            <p className="text-slate-400 font-medium text-[13px] lg:text-[15px] max-w-[320px] leading-relaxed mb-8 lg:mb-10">Actualiza tus filtros o inicia una nueva campaña estratégica para movilizar capital hoy mismo.</p>
            {filter !== 'all' && (
              <button
                onClick={() => setFilter('all')}
                className="text-[var(--brand-green)] font-black text-[13px] hover:underline cursor-pointer border-none bg-transparent"
              >
                Ver todas las campañas
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
