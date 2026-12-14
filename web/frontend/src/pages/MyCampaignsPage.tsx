import { RefreshButton } from '../components/RefreshButton';
// v2026-05-24: Full social-feed redesign for MyCampaignsPage
import { useState, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCampaigns } from '../hooks/useCampaigns';
import { useEntrepreneurProfile } from '../hooks/useEntrepreneurProfile';
import { Navbar } from '../components/Navbar';
import { CampaignCard } from '../components/CampaignCard';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { CampaignPreviewModal } from '../components/CampaignPreviewModal';
import { CampaignForm } from '../components/CampaignForm';
import { PublishUpdateModal } from '../components/PublishUpdateModal';
import { KYCUploadModal } from '../components/KYCUploadModal';
import type { EntrepreneurCampaign } from '../types/campaign.types';
import { getMyCampaignById } from '../api/campaign.api';
import { CAMPAIGN_FILTERS, matchesCampaignGroup } from '../utils/campaignStatus';
import {
  Rocket,
  Search,
  AlertCircle,
  Loader2,
  LayoutGrid,
  List,
  ShieldAlert,
} from 'lucide-react';

/* ─── Small Summary Card ─── */

const STATUS_TABS = CAMPAIGN_FILTERS;

export function MyCampaignsPage() {
  const {
    campaigns,
    loading,
    error,
    setError: setCampaignActionError,
    refreshError,
    refreshing,
    refreshCampaigns,
    adding,
    addError,
    resetSaveState,
    saveProgress,
    addCampaign,
    updateCampaign,
    submitForReview,
    publishCampaign,
    returnToDraft,
    uploadCampaignImage,
    deleteCampaign: handleDelete,
    finalizeCampaign: handleFinalize,
    actionCampaignId,
  } = useCampaigns();

  const { profile } = useEntrepreneurProfile();

  const [previewCampaign, setPreviewCampaign] = useState<EntrepreneurCampaign | null>(null);
  const [editingCampaign, setEditingCampaign] = useState<EntrepreneurCampaign | null>(null);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [updateModalCampaign, setUpdateModalCampaign] = useState<{ id: string; title: string } | null>(null);
  const [showKycModal, setShowKycModal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedCampaignId = searchParams.get('campaignId');
  const [linkedAttempt, setLinkedAttempt] = useState(0);
  const [linkedFailure, setLinkedFailure] = useState<{ id: string; attempt: number; error: unknown } | null>(null);
  const linkedError = linkedFailure?.id === linkedCampaignId && linkedFailure.attempt === linkedAttempt ? linkedFailure.error : null;
  useEffect(() => {
    if (!linkedCampaignId) return;
    let active = true;
    getMyCampaignById(linkedCampaignId).then(campaign => {
      if (!active) return;
      setPreviewCampaign(campaign);
      setSearchParams(current => {
        const next = new URLSearchParams(current);
        next.delete('campaignId');
        return next;
      }, { replace: true });
    }).catch(error => {
      if (active) setLinkedFailure({ id: linkedCampaignId, attempt: linkedAttempt, error });
    });
    return () => { active = false; };
  }, [linkedCampaignId, linkedAttempt, setSearchParams]);

  const handleLaunchClick = () => {
    if (adding) return;
    resetSaveState();
    if (profile && !profile.identityVerified) {
      setShowKycModal(true);
      return;
    }
    setCreatingCampaign(true);
  };

  const handleModalPreview = useCallback((c: EntrepreneurCampaign) => setPreviewCampaign(c), []);

  const handleModalEdit = useCallback(async (c: EntrepreneurCampaign) => {
    resetSaveState();
    setPreviewCampaign(null);
    try {
      const fullCampaign = await getMyCampaignById(c.id);
      setEditingCampaign(fullCampaign);
    } catch {
      setEditingCampaign(c);
    }
  }, [resetSaveState]);

  const filteredCampaigns = campaigns.filter(c => {
    const matchesSearch = c.title.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = matchesCampaignGroup(c.status, statusFilter);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="min-h-screen bg-gray-50 pb-16" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      <Navbar />
      {linkedCampaignId && linkedError === null && <p role="status" className="p-6 text-center">Abriendo la campaña del aviso...</p>}
      {linkedCampaignId && linkedError !== null && <RequestErrorNotice error={linkedError}
        fallback="No se pudo abrir la campaña del aviso. Puede que ya no esté disponible o que no tengas acceso."
        onRetry={() => setLinkedAttempt(current => current + 1)} />}

      {/* Hero / Cover Section */}
      <div className="bg-white border-b border-gray-200 py-8 sm:py-10 px-4 sm:px-6">
        <div className="max-w-[1200px] mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <span className="inline-block px-3 py-1 rounded-full text-[12px] font-semibold bg-[var(--brand-lime-50)] text-[var(--brand-green-700)] mb-3">
                Centro de operaciones
              </span>
              <h1 className="text-3xl md:text-4xl font-bold text-gray-900 tracking-tight mb-2">
                Mis campañas
              </h1>
              <p className="text-[15px] text-gray-500 max-w-lg leading-relaxed">
                Gestiona tus proyectos, monitorea el crecimiento y lanza nuevas iniciativas.
              </p>
            </div>

            {/* CTA principal */}
            <button
              id="btn-launch-campaign"
              onClick={handleLaunchClick}
              className="flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-[14px] text-white border-none cursor-pointer transition-all active:scale-95"
              style={{
                background: 'var(--brand-green)',
                fontFamily: "'Plus Jakarta Sans', sans-serif"
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--brand-green-700)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'var(--brand-green)')}
            >
              Lanzar campaña
            </button>
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-8">
        {/* Banner de Verificación KYC si no está verificada */}
        {profile && !profile.identityVerified && (
          <div className="mb-6 animate-in fade-in duration-300">
            {profile.kycStatus === 'rejected' ? (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-red-700 shadow-sm">
                <div className="flex items-start gap-3">
                  <AlertCircle size={22} className="shrink-0 text-red-500 mt-0.5" />
                  <div>
                    <h4 className="text-[15px] font-bold">Verificación KYC rechazada</h4>
                    <p className="text-[13px] text-red-600 mt-0.5 leading-relaxed">
                      {profile.kycRejectionReason || 'Tus documentos no cumplieron con los criterios de validación. Vuelve a intentarlo con imágenes claras y vigentes.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKycModal(true)}
                  className="shrink-0 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold tracking-wider transition-all border-none cursor-pointer active:scale-95 shadow-md shadow-red-500/20"
                >
                  Reintentar KYC
                </button>
              </div>
            ) : profile.kycStatus === 'pending' ? (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 text-amber-800 shadow-sm">
                <ShieldAlert size={22} className="shrink-0 text-amber-500" />
                <div>
                  <h4 className="text-[15px] font-bold">Verificación KYC en proceso</h4>
                  <p className="text-[13px] text-amber-700 mt-0.5 leading-relaxed">
                    Tus documentos de identidad han sido enviados y están siendo evaluados por nuestro equipo. Podrás publicar campañas una vez aprobada.
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-[var(--brand-lime-50)] border border-[var(--brand-lime-300)]/50 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[var(--neutral-900)] shadow-sm">
                <div className="flex items-start gap-3">
                  <ShieldAlert size={22} className="shrink-0 text-[var(--brand-green)] mt-0.5" />
                  <div>
                    <h4 className="text-[15px] font-bold">Verificación de identidad (KYC) requerida</h4>
                    <p className="text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                      Para garantizar la transparencia ante donantes y publicar campañas, es necesario completar la validación KYC.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKycModal(true)}
                  className="shrink-0 px-5 py-2.5 bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white rounded-xl text-xs font-bold tracking-wider transition-all border-none cursor-pointer active:scale-95 shadow-md shadow-green-500/20"
                >
                  Verificar identidad
                </button>
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-xl border border-gray-200 mb-6 overflow-hidden shadow-sm">
          {/* Status tabs */}
          <div className="flex overflow-x-auto border-b border-gray-100 px-4 gap-0 scrollbar-hide">
            {STATUS_TABS.map(tab => (
              <button
                key={tab.value}
                onClick={() => setStatusFilter(tab.value)}
                className="relative px-5 py-3.5 text-[13px] font-semibold transition-colors whitespace-nowrap flex-shrink-0 cursor-pointer border-none bg-transparent"
                style={{
                  color: statusFilter === tab.value ? 'var(--brand-green)' : 'var(--neutral-400)',
                  borderBottom: statusFilter === tab.value ? '2px solid var(--brand-green)' : '2px solid transparent',
                  fontFamily: "'Plus Jakarta Sans', sans-serif"
                }}
              >
                {tab.label}
                {tab.value !== 'all' && (
                  <span className="ml-1.5 text-[11px] font-medium text-gray-400">
                    ({
                      campaigns.filter(c => matchesCampaignGroup(c.status, tab.value)).length
                    })
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Search row */}
          <div className="flex items-center gap-3 px-4 py-3 bg-white">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input
                id="input-search-campaigns"
                type="text"
                placeholder="Buscar campaña por título..."
                className="h-11 w-full bg-gray-50 border border-gray-200 rounded-lg pl-10 pr-4 text-[13px] font-medium outline-none focus:border-[var(--brand-green)] focus:ring-3 focus:ring-[var(--brand-green)]/10 transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              />
            </div>

            {/* View toggle */}
            <div role="group" aria-label="Vista de campañas" className="flex h-11 shrink-0 bg-gray-100 p-1 rounded-lg">
              <button
                id="btn-view-grid"
                type="button"
                aria-label="Vista de cuadrícula"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`p-2 rounded-md transition-all cursor-pointer border-none ${viewMode === 'grid' ? 'bg-white text-[var(--brand-green)] shadow-sm' : 'text-gray-400 hover:text-gray-600 bg-transparent'}`}
              >
                <LayoutGrid size={16} />
              </button>
              <button
                id="btn-view-list"
                type="button"
                aria-label="Vista de lista"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`p-2 rounded-md transition-all cursor-pointer border-none ${viewMode === 'list' ? 'bg-white text-[var(--brand-green)] shadow-sm' : 'text-gray-400 hover:text-gray-600 bg-transparent'}`}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* ── Main content ── */}
        {Boolean(refreshError) && (
          <RequestErrorNotice
            error={refreshError}
            fallback="No se pudo actualizar el listado de campañas. Los cambios confirmados se conservaron."
            stale
            onRetry={refreshCampaigns}
            retrying={refreshing}
          />
        )}
        {loading ? (
          <div className="py-28 flex flex-col items-center justify-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center shadow-sm border border-gray-200">
              <Loader2 className="text-[var(--brand-green)] animate-spin" size={24} strokeWidth={2} />
            </div>
            <p className="text-gray-400 text-xs font-semibold">Cargando campañas…</p>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-10 text-center mb-8">
            <AlertCircle className="text-red-400 mx-auto mb-4" size={36} />
            <p className="text-red-700 font-bold mb-4 text-[15px]">{error}</p>
            {error.includes('Verifica tu correo') && <a href="/account-settings" className="block mb-4 text-[var(--brand-green-700)] underline">Ir a configuración de cuenta para verificar mi correo</a>}
            <RefreshButton label="Reintentar conexión" onClick={() => window.location.reload()} />
          </div>
        ) : filteredCampaigns.length === 0 ? (
          /* Empty state */
          <div className="bg-white rounded-xl p-16 text-center border-2 border-dashed border-gray-300 mb-8">
            <div className="w-16 h-16 bg-[var(--brand-lime-50)] rounded-xl flex items-center justify-center mx-auto mb-5">
              <Rocket size={32} className="text-[var(--brand-green)]" strokeWidth={2} />
            </div>
            <h3 className="text-xl font-bold text-gray-900 tracking-tight mb-2">
              {searchTerm || statusFilter !== 'all' ? 'Sin resultados' : 'Empieza tu primera campaña'}
            </h3>
            <p className="text-gray-400 font-medium max-w-sm mx-auto mb-6 text-[14px]">
              {searchTerm || statusFilter !== 'all'
                ? 'No encontramos campañas con ese filtro. Prueba con otros criterios.'
                : 'Todavía no tienes campañas. ¡Lanza tu primer proyecto y comienza a recaudar!'}
            </p>
            {!searchTerm && statusFilter === 'all' && (
              <button
                onClick={handleLaunchClick}
                className="flex items-center gap-2 mx-auto px-5 py-3 rounded-xl font-semibold text-[13px] text-white border-none cursor-pointer transition-all hover:bg-[var(--brand-green-700)]"
                style={{ background: 'var(--brand-green)', fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              >
                 Crear campaña
              </button>
            )}
          </div>
        ) : (
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-10'
                : 'flex flex-col gap-2 mb-10'
            }
          >
            {filteredCampaigns.map((c) => (
              <CampaignCard
                key={c.id}
                campaign={c}
                viewMode={viewMode}
                onPreview={handleModalPreview}
                onSubmitForReview={submitForReview}
                onPublish={publishCampaign}
                onDelete={handleDelete}
                onFinalize={handleFinalize}
                onReturnToDraft={returnToDraft}
                onPublishUpdate={(id, title) => setUpdateModalCampaign({ id, title })}
                actionCampaignId={actionCampaignId}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── Modals ── */}
      {(editingCampaign || creatingCampaign) && (
        <div className="fixed inset-0 bg-[var(--neutral-900)]/70 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
            <CampaignForm
              initialData={editingCampaign}
              onSuccess={async (dto, file, documents) => {
                const success = editingCampaign?.id
                  ? await updateCampaign(editingCampaign.id, dto, file, documents)
                  : await addCampaign(dto, file, documents);
                return Boolean(success);
              }}
              onCancel={() => {resetSaveState(); setEditingCampaign(null); setCreatingCampaign(false);}}
              saving={adding}
              saveError={addError}
              saveProgress={saveProgress}
            />
          </div>
        </div>
      )}

      {previewCampaign && (
        <CampaignPreviewModal
          open={!!previewCampaign}
          campaign={previewCampaign}
          actionLoading={actionCampaignId === previewCampaign.id}
          actionError={error}
          refreshError={refreshError}
          refreshing={refreshing}
          onRefresh={refreshCampaigns}
          onUploadImage={async (id, file) => {
            const confirmed = await uploadCampaignImage(id, file);
            if (confirmed) setPreviewCampaign(current => current?.id === id ? { ...current, ...confirmed } : current);
            return confirmed;
          }}
          onClose={() => { setPreviewCampaign(null); setCampaignActionError(null); }}
          onSubmitForReview={async () => {
            if (previewCampaign) {
              const ok = await submitForReview(previewCampaign.id);
              if (ok) setPreviewCampaign(null);
            }
          }}
          onReturnToDraft={async () => {
            if (previewCampaign && await returnToDraft(previewCampaign.id)) setPreviewCampaign(null);
          }}
          onPublish={async () => {
            if (previewCampaign) {
              const ok = await publishCampaign(previewCampaign.id);
              if (ok) setPreviewCampaign(null);
            }
          }}
          onEdit={handleModalEdit}
          entrepreneur={profile ? {
            firstName: profile.firstName,
            lastName:  profile.lastName,
            email:     profile.displayName || '',
            avatar:    profile.avatarUrl ?? undefined,
            bio:       profile.bio ?? undefined,
            website:   profile.website ?? undefined,
            linkedin:  profile.linkedinUrl ?? undefined,
          } : undefined}
        />
      )}

      {updateModalCampaign && (
        <PublishUpdateModal
          campaignId={updateModalCampaign.id}
          campaignTitle={updateModalCampaign.title}
          open={!!updateModalCampaign}
          onClose={() => setUpdateModalCampaign(null)}
          onSuccess={() => {
            // Can reload campaigns if needed, but stories are loaded on investor feed
          }}
        />
      )}

      {showKycModal && (
        <KYCUploadModal
          onClose={() => setShowKycModal(false)}
          onSuccess={() => {
            setShowKycModal(false);
            window.location.reload();
          }}
        />
      )}

      {/* Keyframe inline para animación del confirm */}
      <style>{`
        @keyframes fadeSlideIn {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
