import { useClock } from '../hooks/useClock.ts';
import { useEffect, useId, useRef, useState } from 'react';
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
  Users,
  Calendar,
  TrendingUp,
  AlertTriangle,
  Undo2,
  MoreHorizontal,
  Megaphone,
  Flag,
  Share2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ShareModal } from './ShareModal';
import { campaignStatusLabel } from '../utils/campaignStatus';
import { campaignTypeLabel, isSupportedCampaignType } from '../utils/campaignType.ts';

interface Props {
  campaign: EntrepreneurCampaign;
  viewMode?: 'grid' | 'list';
  onPreview?: (campaign: EntrepreneurCampaign) => void;
  onSubmitForReview?: (campaignId: string) => void;
  onPublish?: (campaignId: string) => void;
  onDelete?: (campaignId: string) => void;
  onReturnToDraft?: (campaignId: string) => void;
  onFinalize?: (campaignId: string) => void;
  onPublishUpdate?: (campaignId: string, campaignTitle: string) => void;
  actionCampaignId?: string | null;
}

interface CampaignAction {
  label: string;
  icon: LucideIcon;
  run: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'warning' | 'danger';
}

const ACTION_COLORS = {
  neutral: 'text-slate-700 hover:bg-slate-100',
  primary: 'text-[var(--brand-green)] hover:bg-[var(--brand-green-50)]',
  warning: 'text-amber-800 hover:bg-amber-50',
  danger: 'text-[var(--brand-wine-500)] hover:bg-red-50',
};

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
  viewMode = 'grid',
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
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const isList = viewMode === 'list';
  const confirming = showDeleteConfirm || showFinalizeConfirm;

  useEffect(() => {
    if (!showMenu) return;

    function closeOnOutsidePress(event: PointerEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setShowMenu(false);
      }
    }

    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress);
  }, [showMenu]);

  const statusCfg = { ...STATUS_CONFIG[campaign.status], label: campaignStatusLabel(campaign.status) };
  const rawPercent = computeFundingPercent(campaign.currentAmount, campaign.goalAmount);
  const barWidth = clampPercentForBar(rawPercent);
  const pct = Math.round(rawPercent);

  const canSubmit  = isSupportedCampaignType(campaign.campaignType) && campaign.status === 'draft';
  const canPublish = isSupportedCampaignType(campaign.campaignType) && campaign.status === 'approved';
  const canDelete  = campaign.status === 'draft' || campaign.status === 'rejected';
  const canFinalize = ['published', 'partially_funded', 'funded'].includes(campaign.status);
  const canReturnToDraft = campaign.status === 'approved' && !!campaign.endDate && new Date(campaign.endDate).getTime() <= now;

  const actions: CampaignAction[] = [];
  if (onPreview) {
    actions.push({ label: 'Vista previa', icon: Eye, run: () => onPreview(campaign), disabled: busy });
  }
  if (canSubmit && onSubmitForReview) {
    actions.push({
      label: busy ? 'Enviando…' : 'Enviar a revisión', icon: Send, tone: 'warning',
      run: () => onSubmitForReview(campaign.id), disabled: busy,
    });
  }
  if (canPublish && !canReturnToDraft && onPublish) {
    actions.push({
      label: busy ? 'Publicando…' : 'Publicar campaña', icon: Rocket, tone: 'primary',
      run: () => onPublish(campaign.id), disabled: busy,
    });
  }
  if (canReturnToDraft && onReturnToDraft) {
    actions.push({
      label: 'Devolver a borrador para corregir fecha', icon: Undo2, tone: 'warning',
      run: () => onReturnToDraft(campaign.id), disabled: busy,
    });
  }
  if (canDelete && onDelete) {
    actions.push({
      label: busy ? 'Eliminando…' : 'Eliminar campaña', icon: Trash2, tone: 'danger',
      run: () => setShowDeleteConfirm(true), disabled: busy,
    });
  }
  if (campaign.status === 'published' && onPublishUpdate) {
    actions.push({
      label: 'Publicar novedad', icon: Megaphone, tone: 'primary',
      run: () => onPublishUpdate(campaign.id, campaign.title),
    });
  }
  if (campaign.status === 'published') {
    actions.push({ label: 'Compartir campaña', icon: Share2, tone: 'primary', run: () => setShowShareModal(true) });
  }
  if (canFinalize && onFinalize) {
    actions.push({
      label: busy ? 'Finalizando…' : 'Finalizar campaña', icon: Flag, tone: 'danger',
      run: () => setShowFinalizeConfirm(true), disabled: busy,
    });
  }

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

  const currency = campaign.currency || 'BOB';
  const raised = formatCampaignCurrency(campaign.currentAmount, currency);
  const goal = formatCampaignCurrency(campaign.goalAmount, currency);
  const statusBadge = (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide border"
      style={{ background: statusCfg.bg, color: statusCfg.text, borderColor: statusCfg.border }}
    >
      <span className="size-1.5 rounded-full shrink-0" style={{ background: statusCfg.dot }} />
      {statusCfg.label}
    </span>
  );
  const progressBar = (
    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden" aria-hidden="true">
      <div
        className="h-full rounded-full transition-all duration-700"
        style={{
          width: `${barWidth}%`,
          background: pct >= 100 ? 'var(--brand-wine-500)' : 'var(--brand-green)',
        }}
      />
    </div>
  );
  const title = (
    <h3 className="text-[15px] font-bold text-gray-900 leading-snug break-words line-clamp-2">
      {campaign.title}
    </h3>
  );

  return (
    <article
      className={`relative min-w-0 bg-white border border-[var(--neutral-200)] transition-shadow hover:shadow-md ${
        isList ? 'rounded-xl' : 'flex flex-col rounded-2xl shadow-sm'
      }`}
    >
      {isList ? (
        <div className="flex items-start gap-2 p-3 sm:gap-4 sm:px-5">
          <div className="flex-1 min-w-0 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] sm:items-center sm:gap-5">
            <div className="min-w-0">
              {title}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                {statusBadge}
                <span className="text-xs text-slate-600">{campaignTypeLabel(campaign.campaignType)}</span>
              </div>
            </div>
            <div className="w-full max-w-56">
              <div className="flex flex-wrap justify-between items-baseline gap-x-2 mb-1 text-xs text-slate-600">
                <span><strong className="text-slate-800">{raised}</strong> / {goal}</span>
                <span className="font-bold text-[var(--brand-green)]">{pct}%</span>
              </div>
              {progressBar}
            </div>
          </div>

          {actions.length > 0 && (
            <div
              ref={menuRef}
              className="relative shrink-0 sm:self-center"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setShowMenu(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && showMenu) {
                  event.stopPropagation();
                  setShowMenu(false);
                  menuTriggerRef.current?.focus();
                }
              }}
            >
              <button
                ref={menuTriggerRef}
                type="button"
                aria-label={`Acciones de ${campaign.title}`}
                aria-expanded={showMenu}
                aria-controls={menuId}
                disabled={confirming}
                className="grid size-10 cursor-pointer place-items-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[var(--brand-green)] disabled:cursor-default disabled:opacity-40"
                onClick={() => setShowMenu(open => !open)}
              >
                <MoreHorizontal size={20} aria-hidden="true" />
              </button>
              <div
                id={menuId}
                hidden={!showMenu}
                className="absolute z-20 right-0 top-full mt-1 w-56 max-w-[70vw] rounded-xl bg-white border border-slate-200 shadow-lg p-1"
              >
                {actions.map(({ label, run, disabled, tone }) => (
                  <button
                    key={label}
                    type="button"
                    disabled={disabled}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--brand-green)] disabled:cursor-default disabled:opacity-40 ${ACTION_COLORS[tone ?? 'neutral']}`}
                    onClick={() => {
                      menuTriggerRef.current?.focus();
                      setShowMenu(false);
                      run();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="relative h-[88px] shrink-0 overflow-hidden rounded-t-2xl" style={{ background: bannerGradient }}>
            <div
              className="absolute inset-0 opacity-10"
              style={{
                backgroundImage: 'radial-gradient(circle at 20% 50%, white 1px, transparent 1px), radial-gradient(circle at 80% 20%, white 1px, transparent 1px)',
                backgroundSize: '40px 40px',
              }}
            />
            <div aria-hidden="true" className="absolute right-4 bottom-3 text-white/20 font-black text-[52px] leading-none select-none">
              {pct}%
            </div>
            <div className="absolute top-3 left-3">{statusBadge}</div>
          </div>

          <div className="flex flex-1 flex-col p-4 gap-3">
            <div>
              {title}
              <p className="mt-1 text-[13px] text-slate-600 leading-relaxed line-clamp-2">
                {campaignTypeLabel(campaign.campaignType)} · {campaign.shortDescription || 'Sin descripción breve disponible para esta campaña.'}
              </p>
            </div>

            <div className="flex items-center gap-3 py-3 border-y border-slate-100">
              <div className="flex-1 text-center">
                <p className="text-[11px] text-slate-600 font-semibold mb-0.5 flex items-center justify-center gap-1">
                  <TrendingUp size={11} /> Recaudado
                </p>
                <p className="text-[15px] font-black text-[var(--brand-green)]">
                  {raised}
                </p>
              </div>
              <div className="w-px h-8 bg-slate-100" />
              <div className="flex-1 text-center">
                <p className="text-[11px] text-slate-600 font-semibold mb-0.5 flex items-center justify-center gap-1">
                  <Users size={11} /> Donantes
                </p>
                <p className="text-[15px] font-black text-[var(--neutral-900)]">
                  {campaign.investorCount ?? 0}
                </p>
              </div>
              <div className="w-px h-8 bg-slate-100" />
              <div className="flex-1 text-center">
                <p className="text-[11px] text-slate-600 font-semibold mb-0.5 flex items-center justify-center gap-1">
                  <Calendar size={11} /> Días
                </p>
                <p className="text-[15px] font-black text-[var(--neutral-900)]">
                  {daysLeft !== null ? (daysLeft > 0 ? daysLeft : <span className="text-slate-400">—</span>) : '∞'}
                </p>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5 text-xs">
                <span className="text-slate-600">Progreso</span>
                <span className="font-semibold text-[var(--brand-green)]">{pct}%</span>
              </div>
              {progressBar}
              <div className="flex justify-between mt-1 text-[11px] text-slate-600">
                <span>{raised}</span>
                <span>Meta: {goal}</span>
              </div>
            </div>

            {!confirming && actions.length > 0 && (
              <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
                {actions.map(({ label, icon: Icon, run, disabled, tone }) => (
                  <div key={label} className="group/action relative first:[&>span]:left-0 first:[&>span]:translate-x-0">
                    <button
                      type="button"
                      aria-label={label}
                      disabled={disabled}
                      className={`grid size-10 cursor-pointer place-items-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brand-green)] disabled:cursor-default disabled:opacity-40 ${ACTION_COLORS[tone ?? 'neutral']}`}
                      onClick={run}
                    >
                      <Icon size={19} aria-hidden="true" />
                    </button>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-10 w-max max-w-36 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-center text-xs font-semibold text-white group-hover/action:visible group-focus-within/action:visible"
                    >
                      {label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {confirming && (
        <div className={isList ? 'px-3 pb-3 sm:px-5' : 'px-4 pb-4'}>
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
                   Cancelar
                </button>
                <button
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-[12px] transition-all active:scale-95 shadow-sm"
                  disabled={busy}
                  onClick={() => { setShowDeleteConfirm(false); onDelete!(campaign.id); }}
                >
                   {busy ? 'Eliminando…' : 'Sí, eliminar'}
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
                   Cancelar
                </button>
                <button
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-[12px] transition-all active:scale-95 shadow-sm"
                  disabled={busy}
                  onClick={() => { setShowFinalizeConfirm(false); onFinalize!(campaign.id); }}
                >
                   {busy ? 'Finalizando…' : 'Sí, finalizar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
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
