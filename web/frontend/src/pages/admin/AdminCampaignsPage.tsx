import { RefreshButton } from '../../components/RefreshButton';
import { useAsyncResource } from '../../hooks/useAsyncResource.ts';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CampaignStatus } from '../../types/campaign.types';
import {
  CAMPAIGN_FILTERS,
  campaignStatusLabel,
  matchesCampaignGroup,
} from '../../utils/campaignStatus';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { RequestErrorNotice } from '../../components/RequestErrorNotice';
import { getAllCampaigns, hardDeleteCampaign, getCampaignDetail } from '../../api/admin.api';
import { CampaignPreviewModal } from '../../components/CampaignPreviewModal';
import { formatBudgetMoney } from '../../utils/fundingPlan';
import { Rocket, Search, Trash2, Eye, AlertTriangle } from 'lucide-react';

export function AdminCampaignsPage() {
  const [actionLoading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchParams, setSearchParams] = useSearchParams();
  const previewCampaignId = searchParams.get('campaignId') ?? '';
  const requestedMilestoneId = searchParams.get('milestoneId') ?? undefined;
  const loadPreview = useCallback(() => getCampaignDetail(encodeURIComponent(previewCampaignId)), [previewCampaignId]);
  const preview = useAsyncResource(loadPreview, !!previewCampaignId);
  const selectedDetail = preview.data;
  const modalLoading = preview.loading;
  
  // Dialog state
  const [deleteDialog, setDeleteDialog] = useState<{
    isOpen: boolean;
    campaignId: string;
    campaignTitle: string;
  } | null>(null);

  const load = useCallback(async () => [...await getAllCampaigns()].sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()), []);
  const resource = useAsyncResource(load);
  const campaigns = resource.data ?? [];
  const loading = resource.loading || actionLoading;
  const loadCampaigns = resource.refetch;

  const handlePreviewClick = (id: string) => {
    setSearchParams({ campaignId: id });
  };

  const closePreview = () => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      next.delete('campaignId');
      next.delete('milestoneId');
      return next;
    }, { replace: true });
  };

  const handleDeleteClick = (id: string, title: string) => {
    setDeleteDialog({
      isOpen: true,
      campaignId: id,
      campaignTitle: title
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteDialog) return;
    const { campaignId } = deleteDialog;
    setDeleteDialog(null);
    try {
      setLoading(true);
      await hardDeleteCampaign(campaignId);
      await loadCampaigns();
    } catch (error) {
      console.error('Error deleting campaign:', error);
      alert('Ocurrió un error al eliminar la campaña.');
    } finally {
      setLoading(false);
    }
  };

  // Filtering
  const filteredCampaigns = campaigns.filter(c => {
    const matchesSearch = c.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (c.creator_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (c.creator_email || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = matchesCampaignGroup(c.status, statusFilter);
    return matchesSearch && matchesStatus;
  });

  const getStatusBadge = (status: string) => (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-gray-700 bg-gray-50 border border-gray-200">
      {campaignStatusLabel(status)}
    </span>
  );

  return (
    <AdminLayout>
      <div className="space-y-6 animate-in fade-in duration-500">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
              Gestión de campañas
            </h1>
            <p className="text-gray-500 text-[14px]">
              Supervisa, filtra y audita todas las campañas creadas en Unifundme.
            </p>
          </div>
          <div className="bg-white border border-gray-200 px-4 py-2.5 rounded-xl flex items-center gap-2.5 shadow-sm">
            <span className="text-xs font-semibold text-gray-500 tracking-wider">Total campañas:</span>
            <span className="text-sm font-bold text-gray-800">{campaigns.length}</span>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} aria-hidden="true" />
            <input 
              type="text" 
              aria-label="Buscar campañas por título, creador o correo"
              placeholder="Buscar por título, creador o correo..."
              className="h-11 w-full pl-10 pr-4 bg-gray-50 border border-gray-200 rounded-lg text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:border-[var(--brand-green)] focus:ring-3 focus:ring-[var(--brand-green)]/10 transition-all font-medium text-[13px]"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          
          <div className="flex min-w-0 items-center gap-2 md:shrink-0">
            <select 
              aria-label="Filtrar campañas por estado"
              className="h-11 min-w-0 flex-1 px-3.5 bg-gray-50 border border-gray-200 rounded-lg text-[13px] font-semibold text-gray-700 outline-none cursor-pointer focus:bg-white focus:border-[var(--brand-green)] transition-all md:flex-none"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {CAMPAIGN_FILTERS.map(filter => (
                <option key={filter.value} value={filter.value}>{filter.label}</option>
              ))}
            </select>

            <RefreshButton label="Actualizar" onClick={loadCampaigns} refreshing={loading || resource.refreshing} />
          </div>
        </div>

        {resource.error != null && <RequestErrorNotice error={resource.error} fallback="No se pudo cargar la lista de campañas." stale={resource.data !== null} onRetry={resource.refetch} retrying={resource.loading || resource.refreshing} />}
        {/* Campaigns Table */}
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center space-y-3">
              <div className="w-8 h-8 border-4 border-gray-200 border-t-[var(--brand-green)] rounded-full animate-spin"></div>
              <p className="text-gray-400 font-bold tracking-wider text-[10px]">Cargando campañas...</p>
            </div>
          ) : resource.error != null && filteredCampaigns.length === 0 ? null : filteredCampaigns.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50/50">
                    <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Campaña</th>
                    <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Creador</th>
                    <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Meta de capital</th>
                    <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Estado</th>
                    <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filteredCampaigns.map((campaign) => {
                    const goal = parseFloat(campaign.goal_amount || '0');
                    const current = parseFloat(campaign.current_amount || '0');
                    const currency = campaign.currency?.trim().toUpperCase() || 'BOB';
                    const progress = goal > 0 ? Math.min(100, Math.round((current / goal) * 100)) : 0;

                    return (
                      <tr key={campaign.id} className="hover:bg-gray-50/30 transition-colors group">
                        {/* Campaign title and details */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 group-hover:bg-[var(--brand-lime-50)] group-hover:text-[var(--brand-green)] transition-all">
                              <Rocket size={16} />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-gray-900 font-semibold text-[14px] group-hover:text-[var(--brand-green)] transition-colors line-clamp-1 max-w-xs md:max-w-md">
                                {campaign.title}
                              </span>
                              <span className="text-[10px] text-gray-400">Ref: {campaign.id.substring(0, 8)}</span>
                            </div>
                          </div>
                        </td>

                        {/* Creator Info */}
                        <td className="px-6 py-4 text-gray-600 font-medium text-[13px]">
                          <div className="flex flex-col">
                            <span className="text-gray-900 font-semibold">{campaign.creator_name || 'Sin nombre'}</span>
                            <span className="text-[11px] text-gray-400">{campaign.creator_email}</span>
                          </div>
                        </td>

                        {/* Goal / Progress Info */}
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1.5 min-w-40">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                              <span className="whitespace-nowrap font-bold text-gray-900">{formatBudgetMoney(current, currency)}</span>
                              <span className="whitespace-nowrap text-[10px] text-gray-400">de {formatBudgetMoney(goal, currency)}</span>
                            </div>
                            {/* Simple Progress Bar */}
                            <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-[var(--brand-green)] rounded-full transition-all duration-500"
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Status Column */}
                        <td className="px-6 py-4">
                          {getStatusBadge(campaign.status)}
                        </td>

                        {/* Actions Column */}
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button 
                              onClick={() => handlePreviewClick(campaign.id)}
                              disabled={modalLoading}
                              className="w-8 h-8 flex items-center justify-center bg-white hover:bg-[var(--brand-lime-50)] text-gray-500 hover:text-[var(--brand-green)] border border-gray-200 hover:border-green-200 rounded-lg transition-all shadow-sm cursor-pointer"
                              title="Previsualizar campaña"
                            >
                              <Eye size={15} />
                            </button>
                            <button 
                              onClick={() => handleDeleteClick(campaign.id, campaign.title)}
                              className="w-8 h-8 flex items-center justify-center bg-white hover:bg-red-50 text-gray-500 hover:text-red-600 border border-gray-200 hover:border-red-200 rounded-lg transition-all shadow-sm cursor-pointer"
                              title="Eliminar campaña"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-20 flex flex-col items-center justify-center text-center px-6">
              <div className="w-14 h-14 bg-gray-50 rounded-full flex items-center justify-center text-gray-400 mb-4">
                <Rocket size={28} />
              </div>
              <h3 className="text-base font-bold text-gray-800 mb-1">Sin campañas</h3>
              <p className="text-gray-500 max-w-sm text-xs">
                No se encontraron campañas que coincidan con los filtros seleccionados.
              </p>
            </div>
          )}
        </div>

        {modalLoading && <p role="status" className="text-sm">Cargando la campaña…</p>}
        {preview.error != null && <RequestErrorNotice error={preview.error} fallback="No se pudo cargar el detalle de la campaña." onRetry={preview.retry} />}
        {/* Campaign Preview Modal */}
        {selectedDetail && (
          <CampaignPreviewModal 
            key={requestedMilestoneId ?? selectedDetail.id}
            open
            onClose={closePreview}
            requestedMilestoneId={requestedMilestoneId}
            isAdmin={false} // Make it read-only for general campaign monitoring
            adminView
            campaign={{
              id: selectedDetail.id,
              title: selectedDetail.title,
              slug: selectedDetail.slug || selectedDetail.id,
              shortDescription: selectedDetail.short_description || '',
              description: selectedDetail.description || '',
              location: selectedDetail.location || 'Global',
              campaignType: selectedDetail.campaign_type,
              status: selectedDetail.status as CampaignStatus,
              goalAmount: parseFloat(selectedDetail.goal_amount || '0'),
              currentAmount: selectedDetail.current_amount || 0,
              investorCount: selectedDetail.investor_count || 0,
              currency: selectedDetail.currency || 'BOB',
              coverImageUrl: selectedDetail.main_image_url || selectedDetail.cover_image_url || null,
              categoryName: selectedDetail.category_name,
              categorySlug: '',
              startDate: selectedDetail.start_date,
              endDate: selectedDetail.end_date,
              fundedAt: null,
              isFeatured: false,
              viewCount: 0,
              createdAt: '',
              updatedAt: '',
              publishedAt: null
            }}
            auditScore={selectedDetail.audit_score}
            entrepreneur={{
              firstName: selectedDetail.entrepreneur_first_name || '',
              lastName: selectedDetail.entrepreneur_last_name || '',
              email: selectedDetail.entrepreneur_email || '',
              bio: selectedDetail.entrepreneur_bio,
              avatar: selectedDetail.entrepreneur_avatar,
              linkedin: selectedDetail.entrepreneur_linkedin,
              website: selectedDetail.entrepreneur_website,
            }}
            rewardTiers={selectedDetail.reward_tiers?.map(t => ({
              title: t.title,
              description: t.description,
              amount: t.min_percentage || 0,
              minPercentage: t.min_percentage || 0,
              maxPercentage: t.max_percentage || 100
            })) || []}
            actionLoading={false}
            media={selectedDetail.media}
            minInvestment={selectedDetail.min_investment}
            maxInvestment={selectedDetail.max_investment}
            subtitle={selectedDetail.subtitle}
            risksAndChallenges={selectedDetail.risks_and_challenges}
            videoUrl={selectedDetail.video_url}
            tags={selectedDetail.tags}
            socialLinks={selectedDetail.social_links}
          />
        )}

        {/* Delete Confirmation Dialog */}
        {deleteDialog && deleteDialog.isOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div 
              className="absolute inset-0 bg-gray-950/60 backdrop-blur-sm" 
              onClick={() => setDeleteDialog(null)} 
            />
            <div className="bg-white rounded-2xl w-full max-w-md p-6 relative z-10 shadow-xl border border-gray-200 animate-in zoom-in-95 duration-200">
              <div className="flex items-center gap-3 mb-3 text-red-600">
                <AlertTriangle size={24} />
                <h3 className="text-lg font-bold text-gray-900">¿Eliminar campaña?</h3>
              </div>
              
              <p className="text-gray-500 font-medium text-sm mb-5 leading-relaxed">
                Estás a punto de eliminar permanentemente la campaña <span className="font-bold text-gray-900">{deleteDialog.campaignTitle}</span>. 
                Esta acción no se puede deshacer y borrará toda la información relacionada de la base de datos.
              </p>
              
              <div className="flex justify-end gap-2.5">
                <button
                  onClick={() => setDeleteDialog(null)}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-lg text-xs tracking-wider transition-all active:scale-95 border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-xs tracking-wider transition-all active:scale-95 border-none cursor-pointer"
                >
                  Confirmar eliminación
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </AdminLayout>
  );
}
