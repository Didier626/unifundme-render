import { useClock } from '../hooks/useClock.ts';
import { useState } from 'react';
import type { EntrepreneurCampaign } from '../types/campaign.types';
import {
  formatCampaignCurrency,
  computeFundingPercent,
  clampPercentForBar,
} from '../utils/campaignFunding';
import {
  Eye,
  Send,
  Rocket,
  Trash2,
  CheckCircle2,
  Users,
  Calendar,
  TrendingUp,
  AlertTriangle,
  X,
  ChevronRight,
  MoreHorizontal,
  Flag,
  Share2,
} from 'lucide-react';
import { ShareModal } from './ShareModal';
import { campaignStatusLabel } from '../utils/campaignStatus';
import { campaignTypeLabel, isSupportedCampaignType } from '../utils/campaignType.ts';

interface Props {
  campaign: EntrepreneurCampaign;
  onPreview?: (campaign: EntrepreneurCampaign) => void;
  onSubmitForReview?: (campaignId: string) => void;
  onPublish?: (campaignId: string) => void;
  onDelete?: (campaignId: string) => void;
  onReturnToDraft?: (campaignId: string) => void;
  onFinalize?: (campaignId: string) => void;
  onPublishUpdate?: (campaignId: string, campaignTitle: string) => void;
  actionCampaignId?: string | null;
}

const STATUS_CONFIG: Record<string, { dot: string; bg: string; text: string; border: string }> = {
  published:     { dot: 'var(--brand-green-400)', bg: 'var(--neutral-50)', text: 'var(--brand-green-600)', border: 'var(--brand-green-100)' },
  funded:        { dot: 'var(--brand-green-400)', bg: 'var(--neutral-50)', text: 'var(--brand-green-600)', border: 'var(--brand-green-100)' },
  partially_funded:{ dot: 'var(--brand-green-400)', bg: 'var(--neutral-50)', text: 'var(--brand-green-600)', border: 'var(--brand-green-100)' },
  approved:      { dot: 'var(--brand-green-400)', bg: 'var(--neutral-50)', text: 'var(--brand-green-600)', border: 'var(--brand-green-100)' },
  draft:         { dot: 'var(--neutral-400)', bg: 'var(--neutral-50)', text: 'var(--neutral-600)', border: 'var(--neutral-200)' },
  pending_review:{ dot: 'var(--brand-wine-500)', bg: 'var(--neutral-50)', text: 'var(--brand-wine-600)', border: 'var(--brand-wine-300)' },
  in_review:     { dot: 'var(--brand-wine-500)', bg: 'var(--neutral-50)', text: 'var(--brand-wine-600)', border: 'var(--brand-wine-300)' },
  rejected:      { dot: 'var(--brand-wine-400)', bg: 'var(--neutral-100)', text: 'var(--brand-wine-500)', border: 'var(--brand-wine-100)' },
  completed:     { dot: 'var(--brand-green-300)', bg: 'var(--neutral-100)', text: 'var(--brand-green-400)', border: 'var(--brand-green-100)' },
  failed:        { dot: 'var(--brand-wine-400)', bg: 'var(--neutral-100)', text: 'var(--brand-wine-500)', border: 'var(--brand-wine-100)' },
  cancelled:     { dot: 'var(--neutral-400)', bg: 'var(--neutral-50)', text: 'var(--neutral-600)', border: 'var(--neutral-200)' },
  suspended:     { dot: 'var(--brand-wine-500)', bg: 'var(--neutral-50)', text: 'var(--brand-wine-600)', border: 'var(--brand-wine-300)' },
};

export function CampaignCard({
  campaign,
  onPreview,
  onSubmitForReview,
  onPublish,
  onDelete,
  onFinalize,
  onReturnToDraft,
  onPublishUpdate,
  actionCampaignId,
}: Props) {
  const now = useClock();
  const busy = actionCampaignId === campaign.id;
  const [showFinalizeConfirm, setShowFinalizeConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);

  const statusCfg = { ...STATUS_CONFIG[campaign.status], label: campaignStatusLabel(campaign.status) };
  const rawPercent = computeFundingPercent(campaign.currentAmount, campaign.goalAmount);
  const barWidth = clampPercentForBar(rawPercent);
  const pct = Math.round(rawPercent);

  const canSubmit  = isSupportedCampaignType(campaign.campaignType) && campaign.status === 'draft';
  const canPublish = isSupportedCampaignType(campaign.campaignType) && campaign.status === 'approved';
  const canDelete  = campaign.status === 'draft' || campaign.status === 'rejected';
  const canFinalize = ['published', 'partially_funded', 'funded'].includes(campaign.status);
  const canReturnToDraft = campaign.status === 'approved' && !!campaign.endDate && new Date(campaign.endDate).getTime() <= now;

  let daysLeft: number | null = null;
  if (campaign.endDate) {
    const ms = new Date(campaign.endDate).getTime() - now;
    daysLeft = Math.max(0, Math.ceil(ms / 86_400_000));
  }

  /* --- Banner color gradient by status --- */
  const bannerGradient =
    campaign.status === 'published'  ? 'linear-gradient(135deg, var(--neutral-900) 0%, var(--brand-green) 60%, var(--brand-green) 100%)' :
    campaign.status === 'funded' || campaign.status === 'partially_funded'
                                     ? 'linear-gradient(135deg, var(--brand-green-700) 0%, var(--brand-green-500) 60%, var(--brand-green-500) 100%)' :
    campaign.status === 'draft'      ? 'linear-gradient(135deg, var(--neutral-800) 0%, var(--neutral-700) 100%)' :
    campaign.status === 'pending_review' || campaign.status === 'in_review'
                                     ? 'linear-gradient(135deg, var(--brand-wine-700) 0%, var(--brand-wine-500) 100%)' :
    campaign.status === 'rejected'   ? 'linear-gradient(135deg, var(--brand-wine-600) 0%, var(--brand-wine-500) 100%)' :
    campaign.status === 'completed'  ? 'linear-gradient(135deg, var(--brand-green-500) 0%, var(--brand-green-300) 100%)' :
                                       'linear-gradient(135deg, var(--neutral-800) 0%, var(--brand-green) 100%)';

  return (
    <article
      className="group relative bg-white rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:shadow-md"
      style={{ border: '1px solid var(--neutral-200)', fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* ── Banner superior estilo "cover photo" ── */}
      <div
        className="relative h-[88px] flex-shrink-0 overflow-hidden"
        style={{ background: bannerGradient }}
      >
        {/* Patrón decorativo */}
        <div className="absolute inset-0 opacity-10"
          style={{
            backgroundImage: 'radial-gradient(circle at 20% 50%, white 1px, transparent 1px), radial-gradient(circle at 80% 20%, white 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
        {/* Indicador de porcentaje grande */}
        <div className="absolute right-4 bottom-3 text-white/20 font-black text-[52px] leading-none select-none">
          {pct}%
        </div>

        {/* Status badge */}
        <div className="absolute top-3 left-3">
          <span
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black tracking-widest border backdrop-blur-sm"
            style={{ background: statusCfg.bg + 'dd', color: statusCfg.text, borderColor: statusCfg.border }}
          >
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: statusCfg.dot }} />
            {statusCfg.label}
          </span>
        </div>

        {/* Menú 3 puntos */}
        <div className="absolute top-3 right-3">
          <button
            className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-sm flex items-center justify-center text-white transition-all"
            onClick={() => setShowMenu(v => !v)}
          >
            <MoreHorizontal size={14} />
          </button>
          {showMenu && (
            <div
              className="absolute right-0 top-9 bg-white rounded-2xl shadow-2xl border border-slate-100 py-1 w-40 z-30"
              onMouseLeave={() => setShowMenu(false)}
            >
              {onPreview && (
                <button
                  className="w-full text-left px-4 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                  onClick={() => { setShowMenu(false); onPreview(campaign); }}
                >
                  <Eye size={14} className="text-slate-400" /> Vista previa
                </button>
              )}
              {campaign.status === 'published' && (
                <button
                  className="w-full text-left px-4 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                  onClick={() => { setShowMenu(false); setShowShareModal(true); }}
                >
                  <Share2 size={14} className="text-slate-400" /> Compartir
                </button>
              )}
              {canDelete && onDelete && (
                <button
                  disabled={busy}
                  className="w-full text-left px-4 py-2.5 text-[13px] font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors"
                  onClick={() => { setShowMenu(false); setShowDeleteConfirm(true); }}
                >
                  <Trash2 size={14} /> Eliminar
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Contenido principal ── */}
      <div className="flex-1 flex flex-col p-5 gap-4">

        {/* Título + descripción */}
        <div>
          <h3 className="text-[15px] font-bold text-gray-900 leading-snug mb-1 group-hover:text-[var(--brand-green)] transition-colors line-clamp-2">
            {campaign.title}
          </h3>
          <p className="text-[13px] text-gray-400 leading-relaxed line-clamp-2">
              {campaignTypeLabel(campaign.campaignType)} · {campaign.shortDescription || 'Sin descripción breve disponible para esta campaña.'}
          </p>
        </div>

        {/* ── Stats row estilo "métricas de post" ── */}
        <div className="flex items-center gap-3 py-3 border-y border-slate-100">
          <div className="flex-1 text-center">
            <p className="text-[11px] text-slate-400 font-black tracking-wider mb-0.5 flex items-center justify-center gap-1">
              <TrendingUp size={11} /> Recaudado
            </p>
            <p className="text-[15px] font-black text-[var(--brand-green)]">
              {formatCampaignCurrency(campaign.currentAmount, campaign.currency || 'BOB')}
            </p>
          </div>
          <div className="w-px h-8 bg-slate-100" />
          <div className="flex-1 text-center">
            <p className="text-[11px] text-slate-400 font-black tracking-wider mb-0.5 flex items-center justify-center gap-1">
              <Users size={11} /> Donantes
            </p>
            <p className="text-[15px] font-black text-[var(--neutral-900)]">
              {campaign.investorCount ?? 0}
            </p>
          </div>
          <div className="w-px h-8 bg-slate-100" />
          <div className="flex-1 text-center">
            <p className="text-[11px] text-slate-400 font-black tracking-wider mb-0.5 flex items-center justify-center gap-1">
              <Calendar size={11} /> Días
            </p>
            <p className="text-[15px] font-black text-[var(--neutral-900)]">
              {daysLeft !== null ? (daysLeft > 0 ? daysLeft : <span className="text-slate-400">—</span>) : '∞'}
            </p>
          </div>
        </div>

        {/* Barra de progreso */}
        <div>
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-[12px] text-gray-400">Progreso</span>
            <span className="text-[12px] font-semibold" style={{ color: 'var(--brand-green)' }}>{pct}%</span>
          </div>
          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${barWidth}%`,
                background: pct >= 100 ? 'var(--brand-wine-500)' : 'var(--brand-green)',
              }}
            />
          </div>
          <div className="flex justify-between mt-1">
            <span className="text-[10px] text-slate-400 font-medium">
              {formatCampaignCurrency(campaign.currentAmount, campaign.currency || 'BOB')}
            </span>
            <span className="text-[10px] text-slate-400 font-medium">
              Meta: {formatCampaignCurrency(campaign.goalAmount, campaign.currency || 'BOB')}
            </span>
          </div>
        </div>

        {/* ── Acciones principales ── */}
        {!showFinalizeConfirm && (
          <div className="flex flex-col gap-2 mt-auto">
            {/* Ver preview */}
            {onPreview && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[13px] transition-all active:scale-95"
                onClick={() => onPreview(campaign)}
                disabled={busy}
              >
                <Eye size={15} /> Vista previa
              </button>
            )}

            {/* Enviar a revisión */}
            {canSubmit && onSubmitForReview && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-[13px] transition-all active:scale-95 shadow-sm shadow-amber-200"
                disabled={busy}
                onClick={() => onSubmitForReview(campaign.id)}
              >
                <Send size={15} /> {busy ? 'Enviando…' : 'Enviar a revisión'}
              </button>
            )}

            {/* Publicar */}
            {canPublish && !canReturnToDraft && onPublish && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-white font-bold text-[13px] transition-all active:scale-95 shadow-md shadow-emerald-200"
                disabled={busy}
                onClick={() => onPublish(campaign.id)}
                style={{ background: 'linear-gradient(135deg, var(--brand-green), var(--brand-green))' }}
              >
                <Rocket size={15} /> {busy ? 'Publicando…' : 'Publicar campaña'}
                <ChevronRight size={15} />
              </button>
            )}

            {canReturnToDraft && onReturnToDraft && (
              <button type="button" disabled={busy} onClick={() => onReturnToDraft(campaign.id)}
                className="w-full py-2.5 rounded-xl bg-amber-50 text-amber-900 font-bold text-[13px] border border-amber-200">
                Devolver a borrador para corregir fecha
              </button>
            )}

            {/* Eliminar (borrador/rechazado) */}
            {canDelete && onDelete && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[13px] border border-red-100 transition-all active:scale-95"
                disabled={busy}
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={15} /> {busy ? 'Eliminando…' : 'Eliminar campaña'}
              </button>
            )}

            {/* Publicar novedad */}
            {campaign.status === 'published' && onPublishUpdate && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--brand-green)]/10 text-[var(--brand-green)] border border-[var(--brand-green)]/25 font-bold text-[13px] transition-all active:scale-95 shadow-sm hover:bg-[var(--brand-green)]/20 cursor-pointer"
                onClick={() => onPublishUpdate(campaign.id, campaign.title)}
              >
                <Send size={14} /> Publicar novedad
              </button>
            )}

            {/* Compartir campaña activa */}
            {campaign.status === 'published' && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--brand-green)]/10 text-[var(--brand-green)] border border-[var(--brand-green)]/25 font-bold text-[13px] transition-all active:scale-95 shadow-sm hover:bg-[var(--brand-green)]/20 cursor-pointer"
                onClick={() => setShowShareModal(true)}
              >
                <Share2 size={14} /> Compartir campaña
              </button>
            )}

            {/* Finalizar campaña — abre confirmación inline */}
            {canFinalize && onFinalize && (
              <button
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-[13px] transition-all active:scale-95 shadow-md shadow-red-200/50 cursor-pointer border-none"
                disabled={busy}
                onClick={() => setShowFinalizeConfirm(true)}
              >
                <Flag size={15} /> {busy ? 'Finalizando…' : 'Finalizar campaña'}
              </button>
            )}
          </div>
        )}

        {/* ── Confirmación inline para Eliminar campaña ── */}
        {showDeleteConfirm && (
          <div className="mt-auto rounded-2xl overflow-hidden border border-red-200 bg-red-50 animate-[fadeSlideIn_0.25s_ease]">
            <div className="flex items-start gap-3 p-4 border-b border-red-200">
              <div className="w-8 h-8 rounded-xl bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                <AlertTriangle size={16} className="text-red-600" />
              </div>
              <div>
                <p className="font-black text-[13px] text-red-900 mb-0.5">¿Eliminar esta campaña?</p>
                <p className="text-[12px] text-red-700 font-medium leading-relaxed">
                  Esta acción es <span className="font-black">permanente e irreversible</span>. Se borrará toda la información de la campaña.
                </p>
              </div>
            </div>
            <div className="flex gap-2 p-3">
              <button
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-red-200 bg-white text-slate-700 font-bold text-[12px] transition-all hover:bg-slate-50 active:scale-95"
                onClick={() => setShowDeleteConfirm(false)}
              >
                <X size={13} /> Cancelar
              </button>
              <button
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-[12px] transition-all active:scale-95 shadow-sm"
                disabled={busy}
                onClick={() => { setShowDeleteConfirm(false); onDelete!(campaign.id); }}
              >
                <Trash2 size={13} /> {busy ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        )}

        {/* ── Confirmación inline para Finalizar campaña ── */}
        {showFinalizeConfirm && (
          <div className="mt-auto rounded-2xl overflow-hidden border border-amber-200 bg-amber-50 animate-[fadeSlideIn_0.25s_ease]">
            <div className="flex items-start gap-3 p-4 border-b border-amber-200">
              <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                <AlertTriangle size={16} className="text-amber-600" />
              </div>
              <div>
                <p className="font-black text-[13px] text-amber-900 mb-0.5">¿Finalizar esta campaña?</p>
                <p className="text-[12px] text-amber-700 font-medium leading-relaxed">
                  Esta acción <span className="font-black">no se puede deshacer</span>. La campaña quedará cerrada.
                  {campaign.currentAmount < campaign.goalAmount && (
                    <span className="block mt-1.5 text-red-700 font-black">
                      La meta no fue alcanzada. Todos los donantes recibirán un reembolso automático inmediato.
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex gap-2 p-3">
              <button
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-amber-300 bg-white text-slate-700 font-bold text-[12px] transition-all hover:bg-slate-50 active:scale-95"
                onClick={() => setShowFinalizeConfirm(false)}
              >
                <X size={13} /> Cancelar
              </button>
              <button
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-[12px] transition-all active:scale-95 shadow-sm"
                disabled={busy}
                onClick={() => { setShowFinalizeConfirm(false); onFinalize!(campaign.id); }}
              >
                <CheckCircle2 size={13} /> {busy ? 'Finalizando…' : 'Sí, finalizar'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Línea inferior de color por estado */}
      <div
        className="h-[3px] w-full mt-auto"
        style={{
          background: campaign.status === 'published'
            ? 'linear-gradient(90deg, var(--brand-green), var(--brand-green))'
            : campaign.status === 'draft'
            ? 'var(--neutral-200)'
            : campaign.status === 'pending_review' || campaign.status === 'in_review'
            ? 'var(--brand-wine-500)'
            : campaign.status === 'rejected'
            ? 'var(--brand-wine-400)'
            : 'var(--neutral-200)',
        }}
      />
      {showShareModal && (
        <ShareModal
          campaignId={campaign.id}
          campaignTitle={campaign.title}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </article>
  );
}
