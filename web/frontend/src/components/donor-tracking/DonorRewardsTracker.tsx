import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Gift,
  Clock,
  Truck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Package,
  Calendar,
  ArrowRight,
  Search,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { createRewardClaimIncident, type InvestmentHistoryItem, type RewardClaimIncidentSummary } from '../../api/investor.api';
import { getImageUrl } from '../../utils/image.utils';
import { getApiErrorMessage } from '../../utils/apiError';
import {
  hasInvestmentReward,
  rewardTrackingStatus,
  rewardTrackingDate,
  rewardTrackingUrl,
} from '../../utils/rewardTracking';

interface Props {
  investments: InvestmentHistoryItem[];
  loading?: boolean;
}

const CLAIM_STATUS_MAP: Record<string, { label: string; color: string; bg: string; icon: LucideIcon; step: number }> = {
  pending: { label: 'En espera de producción', color: 'var(--brand-wine-500)', bg: 'var(--brand-wine-100)', icon: Clock, step: 1 },
  processing: { label: 'En preparación / empaque', color: 'var(--brand-green-300)', bg: 'var(--neutral-200)', icon: Package, step: 2 },
  shipped: { label: 'En camino / despachada', color: 'var(--brand-green-300)', bg: 'var(--neutral-200)', icon: Truck, step: 3 },
  delivered: { label: 'Entregada con éxito', color: 'var(--brand-green)', bg: 'var(--brand-green-50)', icon: CheckCircle2, step: 4 },
  issue_reported: { label: 'Incidencia reportada', color: 'var(--brand-wine-400)', bg: 'var(--neutral-200)', icon: AlertCircle, step: 0 },
  cancelled: { label: 'Recompensa cancelada', color: 'var(--brand-wine-500)', bg: 'var(--neutral-200)', icon: XCircle, step: 0 },
  unknown: { label: 'Sin seguimiento disponible', color: 'var(--neutral-400)', bg: 'var(--neutral-100)', icon: AlertCircle, step: 0 },
};

export function DonorRewardsTracker({ investments, loading }: Props) {
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [incidentReports, setIncidentReports] = useState<Record<string, RewardClaimIncidentSummary[]>>({});
  const [reportDrafts, setReportDrafts] = useState<Record<string, string>>({});
  const [reportErrors, setReportErrors] = useState<Record<string, string>>({});
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [submittingClaimId, setSubmittingClaimId] = useState<string | null>(null);

  // Filter only investments with a reward
  const rewardInvestments = investments.filter(hasInvestmentReward);
  const reportsFor = (investment: InvestmentHistoryItem) => {
    if (!investment.rewardClaimId) return [];
    const current = incidentReports[investment.rewardClaimId] ?? [];
    const serverReports = investment.rewardIncidents ?? [];
    const serverIds = new Set(serverReports.map(report => report.id));
    return [...serverReports, ...current.filter(report => !serverIds.has(report.id))];
  };
  const statusFor = (investment: InvestmentHistoryItem) => reportsFor(investment).some(report => report.status === 'open')
    ? 'issue_reported'
    : rewardTrackingStatus(investment.rewardClaimStatus);

  const filteredRewards = rewardInvestments.filter((inv) => {
    const status = statusFor(inv);
    const matchesStatus = filterStatus === 'all' || status === filterStatus;
    const matchesSearch =
      inv.rewardTitle?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.campaignTitle.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6 font-['Plus Jakarta Sans',sans-serif]">
      {/* ── Header Card ── */}
      <div className="bg-white rounded-[24px] p-6 sm:p-8 border border-gray-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-800 text-[11px] font-black tracking-widest flex items-center gap-1.5">
              <Gift size={14} strokeWidth={2.5} className="text-amber-600" />
              Recompensas y beneficios
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-[var(--neutral-900)] tracking-tight">
            Seguimiento de mis recompensas
          </h2>
          <p className="text-[13px] sm:text-[14px] text-slate-500 font-medium mt-1 max-w-xl leading-relaxed">
            Supervisa el estado de producción, embalaje y envío de las recompensas asociadas a tus aportes.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-[var(--brand-lime-50)] rounded-2xl p-4 shrink-0 border border-green-100">
          <div className="w-11 h-11 rounded-xl bg-white flex items-center justify-center text-[var(--brand-green)] shadow-sm">
            <Gift size={22} strokeWidth={2.5} />
          </div>
          <div>
            <p className="text-[10px] font-black text-slate-400 tracking-widest">
              Total adquiridas
            </p>
            <p className="text-xl font-black text-[var(--neutral-900)]">
              {rewardInvestments.length} Recompensa{rewardInvestments.length === 1 ? '' : 's'}
            </p>
            <p className="text-[11px] font-bold text-[var(--brand-green)]">
              {rewardInvestments.filter((r) => r.rewardClaimStatus === 'delivered').length} Entregadas
            </p>
          </div>
        </div>
      </div>

      {/* ── Filters & Search ── */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por recompensa o proyecto..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-[13px] font-medium outline-none focus:border-[var(--brand-green)] shadow-sm transition-colors"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <button
            onClick={() => setFilterStatus('all')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider transition-all border-none cursor-pointer shrink-0 ${
              filterStatus === 'all'
                ? 'bg-[var(--neutral-900)] text-white shadow-sm'
                : 'bg-white text-slate-500 hover:text-slate-800 border border-gray-200'
            }`}
          >
            Todas ({rewardInvestments.length})
          </button>
          <button
            onClick={() => setFilterStatus('pending')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider transition-all border-none cursor-pointer shrink-0 ${
              filterStatus === 'pending'
                ? 'bg-[var(--neutral-900)] text-white shadow-sm'
                : 'bg-white text-slate-500 hover:text-slate-800 border border-gray-200'
            }`}
          >
            En espera
          </button>
          <button
            onClick={() => setFilterStatus('processing')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider transition-all border-none cursor-pointer shrink-0 ${
              filterStatus === 'processing'
                ? 'bg-[var(--neutral-900)] text-white shadow-sm'
                : 'bg-white text-slate-500 hover:text-slate-800 border border-gray-200'
            }`}
          >
            En preparación
          </button>
          <button
            onClick={() => setFilterStatus('shipped')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider transition-all border-none cursor-pointer shrink-0 ${
              filterStatus === 'shipped'
                ? 'bg-[var(--neutral-900)] text-white shadow-sm'
                : 'bg-white text-slate-500 hover:text-slate-800 border border-gray-200'
            }`}
          >
            En camino
          </button>
          <button
            onClick={() => setFilterStatus('delivered')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider transition-all border-none cursor-pointer shrink-0 ${
              filterStatus === 'delivered'
                ? 'bg-[var(--neutral-900)] text-white shadow-sm'
                : 'bg-white text-slate-500 hover:text-slate-800 border border-gray-200'
            }`}
          >
            Entregadas
          </button>
          {(['issue_reported', 'cancelled', 'unknown'] as const).map(status => (
            <button key={status} type="button" onClick={() => setFilterStatus(status)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black  tracking-wider border-none cursor-pointer shrink-0 ${filterStatus === status ? 'bg-[var(--neutral-900)] text-white' : 'bg-white text-slate-500'}`}>
              {status === 'issue_reported' ? 'Con incidencia' : status === 'cancelled' ? 'Canceladas' : 'Sin seguimiento'}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ── */}
      {loading ? (
        <div className="bg-white rounded-2xl p-12 text-center border border-gray-100">
          <div className="w-8 h-8 border-3 border-gray-200 border-t-[var(--brand-green)] rounded-full animate-spin mx-auto mb-3" />
          <p className="text-[12px] font-bold text-slate-400 tracking-widest">
            Cargando tus recompensas...
          </p>
        </div>
      ) : filteredRewards.length === 0 ? (
        <div className="bg-white rounded-[32px] border border-dashed border-gray-200 p-12 sm:p-16 text-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-4">
            <Gift size={32} />
          </div>
          <h3 className="text-xl font-black text-[var(--neutral-900)] tracking-tight mb-2">
            {rewardInvestments.length === 0
              ? 'No tienes recompensas reclamadas aún'
              : 'No hay recompensas que coincidan con el filtro'}
          </h3>
          <p className="text-[14px] text-slate-400 font-medium max-w-md mx-auto leading-relaxed">
            {rewardInvestments.length === 0
              ? 'Al realizar donaciones en campañas que ofrecen recompensas físicas o digitales, podrás realizarles seguimiento desde este panel.'
              : 'Prueba cambiando los términos de búsqueda o el estado del filtro.'}
          </p>
          {rewardInvestments.length === 0 && (
            <Link
              to="/explore"
              className="inline-flex items-center gap-2 mt-6 px-6 py-3 rounded-xl bg-[var(--brand-green)] text-white font-black text-[12px] tracking-wider no-underline hover:bg-[var(--brand-green-600)] transition-all shadow-sm"
            >
              <span>Explorar campañas con recompensas</span>
              <ArrowRight size={15} />
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5">
          {filteredRewards.map((item) => {
            const reports = reportsFor(item);
            const hasOpenIncident = reports.some(report => report.status === 'open');
            const rawStatus = statusFor(item);
            const statusConfig = CLAIM_STATUS_MAP[rawStatus];
            const StatusIcon = statusConfig.icon;
            const trackingUrl = rewardTrackingUrl(item.trackingUrl);
            const shippedAt = rewardTrackingDate(item.shippedAt);
            const deliveredAt = rewardTrackingDate(item.deliveredAt);
            const canReportIncident = !!item.rewardClaimId
              && item.investmentStatus === 'completed'
              && Number(item.refundedAmount ?? 0) <= 0
              && rawStatus !== 'issue_reported'
              && rawStatus !== 'cancelled'
              && !hasOpenIncident;

            const submitIncident = async () => {
              const claimId = item.rewardClaimId;
              const description = reportDrafts[claimId ?? '']?.trim() ?? '';
              if (!claimId || description.length < 10 || submittingClaimId) return;
              setSubmittingClaimId(claimId);
              setReportErrors(current => ({ ...current, [claimId]: '' }));
              try {
                const created = await createRewardClaimIncident(claimId, description);
                setIncidentReports(current => ({
                  ...current,
                  [claimId]: [...reports, created],
                }));
                setReportDrafts(current => ({ ...current, [claimId]: '' }));
                setOpenReportId(null);
              } catch (error: unknown) {
                const message = getApiErrorMessage(error, '');
                setReportErrors(current => ({ ...current, [claimId]: message || 'No se pudo enviar el reporte. Intenta nuevamente.' }));
              } finally {
                setSubmittingClaimId(null);
              }
            };

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl sm:rounded-[24px] p-5 sm:p-7 border border-gray-100 shadow-sm hover:border-gray-200 transition-all flex flex-col md:flex-row gap-6 justify-between items-start"
              >
                {/* Left side: details */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-2">
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black tracking-wider"
                      style={{ backgroundColor: statusConfig.bg, color: statusConfig.color }}
                    >
                      <StatusIcon size={12} strokeWidth={2.5} />
                      {statusConfig.label}
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">
                      Aporte: Bs. {item.amount.toLocaleString('es-BO')}
                    </span>
                  </div>

                  <h3 className="text-[17px] sm:text-[19px] font-black text-[var(--neutral-900)] tracking-tight mb-2">
                    {item.rewardTitle || 'Recompensa asociada al aporte'}
                  </h3>

                  {item.rewardDescription && (
                    <p className="text-[13px] text-slate-600 leading-relaxed mb-4 max-w-2xl">
                      {item.rewardDescription}
                    </p>
                  )}

                  {/* Campaign source */}
                  <div className="flex items-center gap-2.5 bg-slate-50 rounded-xl p-2.5 max-w-fit border border-slate-100">
                    <div className="w-7 h-7 rounded-lg overflow-hidden shrink-0 bg-slate-200">
                      {getImageUrl(item.campaignCoverImage) ? (
                        <img src={getImageUrl(item.campaignCoverImage)} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-[var(--neutral-900)]" />
                      )}
                    </div>
                    <span className="text-[12px] font-bold text-slate-700 truncate max-w-xs sm:max-w-md">
                      Proyecto: <span className="text-[var(--neutral-900)] font-black">{item.campaignTitle}</span>
                    </span>
                    <Link
                      to={`/campaign/${item.campaignId}`}
                      className="text-[var(--brand-green)] hover:text-[var(--brand-green-600)] transition-colors"
                      title="Ver campaña"
                    >
                      <ExternalLink size={14} />
                    </Link>
                  </div>

                  {/* Delivery & tracking info if any */}
                  <div className="flex flex-wrap items-center gap-4 mt-4 text-[12px] text-slate-500 font-medium">
                    {item.rewardEstimatedDelivery && (
                      <span className="flex items-center gap-1.5 text-slate-600 font-bold">
                        <Calendar size={14} className="text-[var(--brand-green)]" />
                        Entrega estimada: {item.rewardEstimatedDelivery}
                      </span>
                    )}
                    {item.trackingNumber && (
                      <span className="flex items-center gap-1.5 font-bold text-slate-700 bg-amber-50 px-2.5 py-1 rounded-lg">
                        <Truck size={14} className="text-amber-600" />
                        Guía de envío: {item.trackingNumber}
                      </span>
                    )}
                    {shippedAt && <span>Enviado el {shippedAt}</span>}
                    {deliveredAt && <span>Entregado el {deliveredAt}</span>}
                    {trackingUrl && (
                      <a
                        href={trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-black text-blue-600 hover:underline"
                      >
                        <span>Rastrear paquete</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {reports.length > 0 && (
                    <section aria-label={`Incidencias de ${item.rewardTitle || item.campaignTitle}`} className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4">
                      <h4 className="text-xs font-black text-red-800">Reportes de esta recompensa</h4>
                      <div className="mt-3 space-y-3">
                        {reports.map(report => (
                          <article key={report.id} className="rounded-lg bg-white p-3">
                            <p className="text-[10px] font-black tracking-wider text-slate-600">
                              Reporte #{report.id.slice(0, 8)} · {report.status === 'open' ? 'En revisión' : 'Atendido'} · {rewardTrackingDate(report.reportedAt) ?? 'Fecha no disponible'}
                            </p>
                            <p className="mt-2 whitespace-pre-wrap text-xs text-slate-700">{report.description}</p>
                            {report.resolution && (
                              <p className="mt-2 whitespace-pre-wrap text-xs text-emerald-800">
                                <span className="font-bold">Respuesta del emprendedor:</span> {report.resolution}
                              </p>
                            )}
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {canReportIncident && item.rewardClaimId && (
                    <div className="mt-4">
                      {openReportId === item.rewardClaimId ? (
                        <div className="w-full max-w-xl space-y-2">
                          <label className="block text-xs font-bold text-slate-700">
                            Describe el problema con la entrega
                            <textarea
                              rows={3}
                              minLength={10}
                              maxLength={3000}
                              value={reportDrafts[item.rewardClaimId] ?? ''}
                              onChange={event => setReportDrafts(current => ({ ...current, [item.rewardClaimId!]: event.target.value }))}
                              disabled={submittingClaimId === item.rewardClaimId}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium"
                              placeholder="Cuéntanos qué ocurrió para que el emprendedor pueda revisarlo."
                            />
                          </label>
                          {reportErrors[item.rewardClaimId] && <p role="alert" className="text-xs font-bold text-red-700">{reportErrors[item.rewardClaimId]}</p>}
                          <div className="flex gap-2">
                            <button type="button" onClick={() => void submitIncident()} disabled={submittingClaimId === item.rewardClaimId || (reportDrafts[item.rewardClaimId]?.trim().length ?? 0) < 10} className="rounded-lg bg-red-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50">
                              {submittingClaimId === item.rewardClaimId ? 'Enviando…' : 'Enviar reporte'}
                            </button>
                            <button type="button" onClick={() => setOpenReportId(null)} disabled={submittingClaimId === item.rewardClaimId} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 disabled:opacity-50">
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setOpenReportId(item.rewardClaimId!)} className="rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-black text-red-700 hover:bg-red-50">
                          {reports.some(report => report.status === 'resolved') ? 'Reportar otra incidencia' : 'Reportar un problema con la entrega'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Right side: step tracker preview */}
                <div className="w-full md:w-56 shrink-0 bg-[var(--neutral-50)] rounded-2xl p-4 border border-slate-100 text-left">
                  <p className="text-[10px] font-black text-slate-400 tracking-widest mb-3">
                    Fases de entrega
                  </p>
                  {statusConfig.step === 0 ? (
                    <p className="text-xs text-slate-600">{rawStatus === 'cancelled' ? 'La entrega de esta recompensa está cancelada.' : rawStatus === 'issue_reported' ? 'El emprendedor recibió una incidencia de esta recompensa.' : 'Consulta el estado de seguimiento registrado para esta recompensa.'}</p>
                  ) : <div className="space-y-2.5 text-[11px] font-bold">
                    <div className="flex items-center gap-2 text-slate-700">
                      <div className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[9px] shrink-0">
                        ✓
                      </div>
                      <span className="line-through text-slate-400">Aporte confirmado</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0 ${
                          statusConfig.step >= 2 ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {statusConfig.step >= 2 ? '✓' : '2'}
                      </div>
                      <span className={statusConfig.step >= 2 ? 'text-slate-700' : 'text-slate-400'}>
                        Producción y empaque
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0 ${
                          statusConfig.step >= 3 ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {statusConfig.step >= 3 ? '✓' : '3'}
                      </div>
                      <span className={statusConfig.step >= 3 ? 'text-slate-700' : 'text-slate-400'}>
                        Despacho / envío
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0 ${
                          statusConfig.step >= 4 ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {statusConfig.step >= 4 ? '✓' : '4'}
                      </div>
                      <span className={statusConfig.step >= 4 ? 'text-emerald-600 font-black' : 'text-slate-400'}>
                        Entregado
                      </span>
                    </div>
                  </div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

