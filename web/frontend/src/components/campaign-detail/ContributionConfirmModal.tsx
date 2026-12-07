import { campaignStatusLabel } from '../../utils/campaignStatus';
import { campaignTypeLabel, isSupportedCampaignType } from '../../utils/campaignType.ts';
import { useEffect } from 'react';
import type { RewardTier } from '../../api/public-campaigns.api';
import {
  X,
  ShieldCheck,
  DollarSign,
  Gift,
  ArrowRight,
  AlertTriangle,
  Loader2,
  Heart,
} from 'lucide-react';

/* ── Types ── */
interface CampaignSummary {
  title: string;
  campaignType: string;
  entrepreneurName?: string;
  coverImageUrl?: string;
  currency?: string;
  status?: string;
  location?: string;
  endDate?: string;
  shortDescription?: string;
}

interface ContributionConfirmModalProps {
  campaign: CampaignSummary;
  amount: number;
  selectedTier: RewardTier | null;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/* ── Campaign type badge ── */

/* ───────────────────────────────────────────────── */
/*  MODAL COMPONENT                                  */
/* ───────────────────────────────────────────────── */

export function ContributionConfirmModal({
  campaign,
  amount,
  selectedTier,
  loading,
  onConfirm,
  onCancel,
}: ContributionConfirmModalProps) {
  const supported = isSupportedCampaignType(campaign.campaignType);
  const typeInfo = { label: campaignTypeLabel(campaign.campaignType), icon: !supported ? AlertTriangle : campaign.campaignType === 'reward' ? Gift : Heart, color: supported ? 'var(--brand-green-700)' : 'var(--neutral-400)', bgColor: supported ? 'var(--brand-green-50)' : 'var(--neutral-100)' };
  const TypeIcon = typeInfo.icon;
  const currency = campaign.currency || 'BOB';

  // Lock body scroll while modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [loading, onCancel]);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* ── Backdrop ── */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={!loading ? onCancel : undefined}
        style={{ animation: 'fadeIn 0.2s ease-out' }}
      />

      {/* ── Modal Card ── */}
      <div
        className="relative w-full max-w-[480px] bg-white rounded-[28px] shadow-2xl overflow-hidden flex flex-col"
        style={{ animation: 'slideUp 0.3s ease-out', maxHeight: 'calc(100vh - 2rem)' }}
      >
        {/* ── Header with gradient ── */}
        <div
          className="relative px-5 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 shrink-0"
          style={{
            background: 'linear-gradient(135deg, var(--neutral-900) 0%, var(--brand-green) 100%)',
          }}
        >
          {/* Close button */}
          {!loading && (
            <button
              onClick={onCancel}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer border-none transition-all"
            >
              <X size={18} strokeWidth={2.5} className="text-white/80" />
            </button>
          )}

          <div className="flex items-center gap-3 mb-2 md:mb-4">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'color-mix(in srgb,var(--neutral-white) 15%,transparent)' }}
            >
              <ShieldCheck size={22} strokeWidth={2} className="text-white" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-black text-white tracking-tight leading-tight">
                Confirmar aporte
              </h2>
              <p className="text-[11px] md:text-[12px] font-medium text-white/60 mt-0.5">
                Revisa el resumen antes de continuar
              </p>
            </div>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="px-5 md:px-8 py-5 md:py-6 space-y-5 overflow-y-auto">
          {!supported && <p role="alert" className="text-sm text-red-700">Esta modalidad no admite nuevos aportes. El registro conserva su tipo original.</p>}

          {/* Campaign info */}
          <div className="flex items-start gap-4">
            {/* Campaign thumbnail */}
            <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 bg-slate-100 shadow-sm">
              {campaign.coverImageUrl ? (
                <img
                  src={campaign.coverImageUrl}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[var(--neutral-900)] to-[var(--brand-green)] flex items-center justify-center">
                  <TypeIcon size={20} strokeWidth={1.5} className="text-white/30" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black  tracking-widest border ${
                    campaign.status === 'published' || campaign.status === 'approved'
                      ? 'bg-[var(--brand-green-50)] text-[var(--brand-green)] border-gray-100'
                      : 'bg-amber-50 text-amber-600 border-amber-100'
                  }`}
                >
                  {campaignStatusLabel(campaign.status ?? '')}
                </span>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black tracking-widest"
                  style={{ backgroundColor: typeInfo.bgColor, color: typeInfo.color }}
                >
                  <TypeIcon size={10} strokeWidth={3} />
                  {typeInfo.label}
                </span>
              </div>
              <p className="text-[14px] md:text-[15px] font-black text-[var(--neutral-900)] tracking-tight leading-snug mb-1 line-clamp-2">
                {campaign.title}
              </p>
              {campaign.entrepreneurName && (
                <span className="text-[11px] font-bold text-slate-400">
                  por {campaign.entrepreneurName}
                </span>
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="h-px bg-slate-100" />

          {/* Campaign Metadata */}
          <div className="grid grid-cols-2 gap-4 text-[11px] font-bold">
            <div className="flex flex-col gap-1">
              <span className="text-slate-400 tracking-widest text-[9px]">Ubicación</span>
              <span className="text-slate-700">{campaign.location || 'Global'}</span>
            </div>
            <div className="flex flex-col gap-1 text-right">
              <span className="text-slate-400 tracking-widest text-[9px]">Fecha límite</span>
              <span className="text-slate-700">
                {campaign.endDate 
                  ? new Date(campaign.endDate).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
                  : 'Indefinida'}
              </span>
            </div>
          </div>

          <div className="h-px bg-slate-100" />

          {/* Amount summary */}
          <div className="bg-[var(--neutral-100)] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[12px] font-black text-slate-400 tracking-widest flex items-center gap-1.5">
                <DollarSign size={13} strokeWidth={2.5} />
                Monto del aporte
              </span>
            </div>
            <p className="text-2xl md:text-3xl font-black text-[var(--neutral-900)] tracking-tighter">
              Bs. {amount.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              <span className="text-[12px] md:text-[13px] font-bold text-slate-400 ml-2 tracking-normal">
                {currency}
              </span>
            </p>
          </div>

          {/* Selected reward tier (if any) */}
          {selectedTier ? (
            <div className="border-2 border-amber-100 bg-amber-50/50 rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-2">
                <Gift size={14} strokeWidth={2.5} className="text-amber-600" />
                <span className="text-[11px] font-black text-amber-700 tracking-widest">
                  Recompensa incluida
                </span>
              </div>
              <p className="text-[13px] md:text-[14px] font-black text-[var(--neutral-900)] mb-1">
                {selectedTier.title}
              </p>
              {selectedTier.description && (
                <p className="text-[11px] md:text-[12px] text-slate-500 leading-relaxed">
                  {selectedTier.description}
                </p>
              )}
            </div>
          ) : <p className="text-sm font-bold text-slate-600">Aporte directo sin recompensa.</p>}

          {/* Disclaimer */}
          <div className="flex items-start gap-2.5 bg-slate-50 rounded-xl p-3.5">
            <AlertTriangle size={14} strokeWidth={2.5} className="text-slate-400 shrink-0 mt-0.5" />
            <p className="text-[10px] md:text-[11px] text-slate-400 font-medium leading-relaxed">
              Al confirmar, el monto será procesado y registrado como tu aporte a esta campaña.
              Esta acción no puede revertirse una vez completada.
            </p>
          </div>
        </div>

        {/* ── Footer buttons ── */}
        <div className="px-5 md:px-8 pb-5 md:pb-8 flex flex-col sm:flex-row gap-3 shrink-0 pt-4 md:pt-0">
          <button
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-3.5 md:py-4 rounded-2xl font-black text-[12px] md:text-[13px] tracking-widest bg-slate-100 text-slate-500 border-none cursor-pointer hover:bg-slate-200 transition-all active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancelar
          </button>
          <button
            onClick={() => { if (supported && !loading) onConfirm(); }}
            disabled={loading || !supported}
            className="flex-[1.5] py-3.5 md:py-4 rounded-2xl font-black text-[12px] md:text-[13px] tracking-widest border-none cursor-pointer transition-all active:scale-[0.97] disabled:cursor-not-allowed flex items-center justify-center gap-2 text-white"
            style={{
              background: loading
                ? 'var(--neutral-400)'
                : 'linear-gradient(135deg, var(--brand-green), var(--neutral-900))',
              boxShadow: loading
                ? 'none'
                : '0 8px 24px color-mix(in srgb,var(--brand-green-500) 30%,transparent)',
            }}
          >
            {loading ? (
              <>
                <Loader2 size={16} strokeWidth={2.5} className="animate-spin" />
                Procesando...
              </>
            ) : (
              <>
                Confirmar aporte
                <ArrowRight size={16} strokeWidth={2.5} />
              </>
            )}
          </button>
        </div>
      </div>

      {/* ── Inline keyframe animations ── */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(24px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>
  );
}
