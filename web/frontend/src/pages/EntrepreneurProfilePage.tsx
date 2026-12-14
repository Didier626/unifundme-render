import { CampaignReportDownloads } from '../components/CampaignReportDownloads';
import { CampaignWithdrawals } from '../components/CampaignWithdrawals';
import { CampaignDisbursementRequests } from '../components/CampaignDisbursementRequests';
import { lazy, useCallback, useState, useEffect, useRef } from 'react';
import { AsyncContent } from '../components/AsyncContent.tsx';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { useAsyncResource } from '../hooks/useAsyncResource.ts';
import type { EntrepreneurCampaign, CreateCampaignDto } from '../types/campaign.types';
import type { CreateEntrepreneurProfileDto } from '../types/entrepreneur.types';
import { useEntrepreneurProfile } from '../hooks/useEntrepreneurProfile';
import { useCampaigns } from '../hooks/useCampaigns';
import { getCampaignFinancialProgress, getMyCampaignById } from '../api/campaign.api';
import { Navbar } from '../components/Navbar';

import { ProfileHeader } from '../components/entrepreneur-profile/ProfileHeader';
import { ProfileTabs } from '../components/entrepreneur-profile/ProfileTabs';
import { ProfileSidebar } from '../components/entrepreneur-profile/ProfileSidebar';
import { CampaignsFeed } from '../components/entrepreneur-profile/CampaignsFeed';
import { EditProfileModal } from '../components/entrepreneur-profile/EditProfileModal';
import { NewCampaignFAB } from '../components/entrepreneur-profile/NewCampaignFAB';
import { CampaignPreviewModal } from '../components/CampaignPreviewModal';
import { CampaignForm } from '../components/CampaignForm';
import { KYCUploadModal } from '../components/KYCUploadModal';
import {
  FolderOpen,
  AlertCircle,
  Loader2,
  User,
  MapPin,
  CreditCard,
  Globe,
  ExternalLink,
  Rocket,
  Wallet,
  Building,
} from 'lucide-react';

const CampaignFinancialMovements = lazy(() =>
  import('../components/CampaignFinancialMovements').then(module => ({ default: module.CampaignFinancialMovements })),
);

const CampaignAnalyticsDashboard = lazy(() =>
  import('../components/CampaignAnalyticsDashboard').then((module) => ({
    default: module.CampaignAnalyticsDashboard,
  })),
);

type ModalType = 'profile' | 'personal' | 'company' | 'address' | 'banking' | 'avatar' | 'new-campaign' | 'edit-campaign' | 'kyc' | null;

export function EntrepreneurProfilePage() {
  const {
    profile,
    loading: profileLoading,
    saving,
    error: profileError,
    loadError: profileLoadError,
    retryProfile,
    isNewProfile,
    submitProfile,
    uploadAvatarPhoto,
    uploadCoverPhoto,
    deleteProfile: performDeleteProfile,
  } = useEntrepreneurProfile();

  const handleDeleteProfile = async () => {
    const ok = window.confirm(
      '¿Eliminar tu perfil de emprendedor? Tu cuenta seguirá activa. No es posible si ya tienes campañas registradas en la plataforma.',
    );
    if (!ok) return;
    await performDeleteProfile();
  };

  const [selectedCampaign, setSelectedCampaign] = useState<EntrepreneurCampaign | null>(null);
  const [movementVersion, setMovementVersion] = useState(0);
  const [disbursementVersion, setDisbursementVersion] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewActionPending = useRef(false);
  const {
    campaigns,
    loading: campaignsLoading,
    loadError: campaignsLoadError,
    fetchCampaigns,
    refreshError: campaignsRefreshError,
    refreshing: campaignsRefreshing,
    refreshCampaigns,
    addCampaign,
    updateCampaign,
    submitForReview,
    publishCampaign,
    finalizeCampaign,
    returnToDraft,
    uploadCampaignImage,
    adding,
    addError,
    resetSaveState,
    saveProgress,
    actionCampaignId,
    error: campaignActionError,
    setError: setCampaignActionError,
  } = useCampaigns();

  const performPreviewAction = async (action: (campaignId: string) => Promise<boolean>) => {
    if (!selectedCampaign || previewActionPending.current) return;
    previewActionPending.current = true;
    try {
      const ok = await action(selectedCampaign.id);
      if (ok) {
        setPreviewOpen(false);
        setSelectedCampaign(null);
      }
    } finally {
      previewActionPending.current = false;
    }
  };

  const [modalType, setModalType] = useState<ModalType>(null);
  const [activeTab, setActiveTab] = useState('campaigns');
  const [onboardingTriggered, setOnboardingTriggered] = useState(false);

  const [selectedFinanceCampaignId, setSelectedFinanceCampaignId] = useState<string>('');
  const financeCampaign = campaigns.find(campaign => campaign.id === selectedFinanceCampaignId) ?? campaigns[0];
  const financeCampaignId = financeCampaign?.id ?? '';
  const loadFinance = useCallback(() => getCampaignFinancialProgress(financeCampaignId), [financeCampaignId]);
  const financeResource = useAsyncResource(loadFinance, !!financeCampaignId);
  const campaignFinance = financeResource.data;
  const financeLoading = financeResource.loading;
  const userEmail = localStorage.getItem('userEmail') ?? '';

  // Auto-onboarding: Abrir modal si el perfil está vacío por primera vez
  useEffect(() => {
    if (isNewProfile && !onboardingTriggered) {
      const timer = setTimeout(() => {
        setModalType('profile');
        setOnboardingTriggered(true);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [isNewProfile, onboardingTriggered]);

  const handleSave = async (type: string, data: Partial<CreateEntrepreneurProfileDto> & Partial<CreateCampaignDto>, file?: File, documents?: { file: File; justification: string }[]) => {
    if (type === 'new-campaign') {
      const id = await addCampaign({ ...data, title: data.title ?? '', description: data.description ?? '', goalAmount: data.goalAmount ?? 0 }, file, documents);
      return id !== null;
    } else if (type === 'edit-campaign' && selectedCampaign) {
      return updateCampaign(selectedCampaign.id, data, file, documents);
    } else {
      // Filtrar el payload para enviar solo campos permitidos por el DTO
      const baseData = { ...profile, ...data };

      // Si es un perfil nuevo, necesitamos asegurar firstName y lastName (campos obligatorios en DTO)
      if (!profile) {
        if (!baseData.firstName) baseData.firstName = 'Usuario';
        if (!baseData.lastName) baseData.lastName = 'Sin Registrar';
      }

      const sanitizedData: CreateEntrepreneurProfileDto = {
        firstName: baseData.firstName || 'Usuario', lastName: baseData.lastName || 'Sin Registrar',
        displayName: baseData.displayName ?? undefined, bio: baseData.bio ?? undefined, companyName: baseData.companyName ?? undefined,
        website: baseData.website ?? undefined, linkedinUrl: baseData.linkedinUrl ?? undefined, addressLine: baseData.addressLine ?? undefined,
        city: baseData.city ?? undefined, state: baseData.state ?? undefined, country: baseData.country ?? undefined, postalCode: baseData.postalCode ?? undefined,
        bankAccountNumber: baseData.bankAccountNumber ?? undefined, bankName: baseData.bankName ?? undefined,
      };

      const saved = await submitProfile(sanitizedData);
      if (!saved) return false;

      if (type === 'avatar' && file) {
        await uploadAvatarPhoto(file);
      }
    }
    setModalType(null);
    return true;
  };

  const handleOpenModal = (type: ModalType) => {
    if (profileLoading || profileLoadError) return;
    if (type === 'new-campaign' || type === 'edit-campaign') resetSaveState();
    if (type === 'new-campaign') {
      if (!profile || !profile.identityVerified) {
        setModalType('kyc');
        return;
      }
    }
    setModalType(type);
  };

  return (
    <div className="min-h-screen font-sans bg-[var(--neutral-100)] flex flex-col font-['Plus Jakarta Sans',sans-serif]">
      <Navbar />

      <main className="flex-1 w-full relative z-0 pb-20">

        {profileLoading ? (
          <div role="status" className="max-w-[1100px] mx-auto py-32 flex flex-col items-center justify-center gap-6">
            <Loader2 className="w-14 h-14 text-[var(--brand-green)] animate-spin" strokeWidth={2.5} />
            <p className="text-slate-400 font-black tracking-widest text-[11px]">Sincronizando perfil corporativo...</p>
          </div>
        ) : profileLoadError ? (
          <div className="max-w-[1100px] mx-auto p-6">
            <RequestErrorNotice error={profileLoadError} fallback="No se pudo cargar tu perfil de emprendedor." onRetry={retryProfile} />
          </div>
        ) : (
          <>
            {Boolean(campaignsRefreshError) && (
              <div className="max-w-[1100px] mx-auto px-6">
                <RequestErrorNotice
                  error={campaignsRefreshError}
                  fallback="No se pudo actualizar el listado de campañas. Los cambios confirmados se conservaron."
                  stale
                  onRetry={refreshCampaigns}
                  retrying={campaignsRefreshing}
                />
              </div>
            )}
            {/* HEADER & TABS */}
            <div className="bg-white shadow-sm">
              <ProfileHeader
                profile={profile}
                onEdit={(type) => setModalType(type as ModalType)}
                uploadAvatar={uploadAvatarPhoto}
                uploadCover={uploadCoverPhoto}
              />
              <div className="sticky top-[72px] z-10 bg-white shadow-sm">
                <ProfileTabs
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                />
              </div>
            </div>

            {/* MAIN GRID */}
            <div className="max-w-[1100px] mx-auto px-4 sm:px-6 mt-8 flex flex-col lg:flex-row gap-8 items-start">

              <ProfileSidebar
                profile={profile}
                openModal={handleOpenModal}
                userEmail={userEmail}
                onDeleteProfile={profile ? handleDeleteProfile : undefined}
              />

              <div className="flex-1 min-w-0 flex flex-col  w-full">
                {/* Mensajes de Estado y Onboarding */}
                <div className="w-full mb-2 flex flex-col gap-4 empty:hidden">
                  {isNewProfile && (
                    <div className="bg-gradient-to-r from-emerald-600 to-emerald-800 text-white p-6 rounded-[32px] shadow-xl shadow-gray-900/10 flex items-center justify-between animate-in slide-in-from-top-4 duration-700">
                      <div className="flex items-center gap-5">
                        <div className="w-12 h-12 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center text-white ring-1 ring-white/30">
                          <Rocket size={24} strokeWidth={2.5} />
                        </div>
                        <div>
                          <h4 className="text-[16px] font-black tracking-tight tracking-widest leading-none mb-1">¡Casi listo para emprender!</h4>
                          <p className="text-green-100/80 text-[13px] font-medium leading-tight">Completa tu información principal para poder publicar tu primera campaña.</p>
                        </div>
                      </div>
                      <button
                        onClick={() => setModalType('profile')}
                        className="bg-white text-[var(--brand-green)] px-6 py-3 rounded-xl text-[13px] font-black tracking-widest hover:bg-green-50 transition-all active:scale-95 shadow-lg border-none cursor-pointer"
                      >
                        Completar ahora
                      </button>
                    </div>
                  )}

                  {profile?.kycStatus === 'rejected' && (
                    <div className="bg-gradient-to-r from-red-600 to-red-800 text-white p-6 rounded-[32px] shadow-xl shadow-red-900/10 flex items-center justify-between animate-in slide-in-from-top-4 duration-700">
                      <div className="flex items-center gap-5">
                        <div className="w-12 h-12 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center text-white ring-1 ring-white/30 shrink-0">
                          <AlertCircle size={24} strokeWidth={2.5} />
                        </div>
                        <div>
                          <h4 className="text-[16px] font-black tracking-tight tracking-widest leading-none mb-1">Verificación KYC rechazada</h4>
                          <p className="text-red-100/90 text-[13px] font-medium leading-tight">
                            {profile.kycRejectionReason || 'Tus documentos no cumplen con los requisitos. Por favor, vuelve a intentar.'}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => setModalType('kyc')}
                        className="bg-white text-red-700 px-6 py-3 rounded-xl text-[13px] font-black tracking-widest hover:bg-red-50 transition-all active:scale-95 shadow-lg border-none cursor-pointer shrink-0 ml-4"
                      >
                        Reintentar KYC
                      </button>
                    </div>
                  )}
                </div>

                {activeTab === 'campaigns' ? (
                  <CampaignsFeed
                    openModal={handleOpenModal}
                    hasBanking={!!profile?.bankAccountNumber}
                    campaigns={campaigns}
                    loading={campaignsLoading}
                    loadError={campaignsLoadError}
                    onRetry={fetchCampaigns}
                    onCampaignClick={async (campaign) => {
                      setCampaignActionError(null);
                      try {
                        const fullCampaign = await getMyCampaignById(campaign.id);
                        setSelectedCampaign(fullCampaign);
                      } catch (err) {
                        console.error('Error fetching full campaign for preview:', err);
                        setSelectedCampaign(campaign);
                      }
                      setPreviewOpen(true);
                    }}
                  />
                ) : activeTab === 'info' ? (
                  <div className="flex flex-col gap-8">
                    {/* Personal */}
                    <section className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-green-50 text-[var(--brand-green)] rounded-xl flex items-center justify-center">
                            <User size={20} strokeWidth={2.5} />
                          </div>
                          <h3 className="text-[15px] font-black text-[var(--neutral-900)] tracking-widest">Datos personales</h3>
                        </div>
                        <button onClick={() => setModalType('profile')} className="text-[var(--brand-green)] font-black text-[12px] cursor-pointer hover:underline border-none bg-transparent">Editar</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[14px]">
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Nombre completo</p><p className="font-bold text-[var(--neutral-900)]">{profile?.firstName} {profile?.lastName}</p></div>
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Nombre público</p><p className="font-bold text-[var(--brand-green)]">@{profile?.displayName || 'No definido'}</p></div>
                        <div className="md:col-span-2"><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">LinkedIn</p><p className="font-bold text-[var(--brand-green)] flex items-center gap-2"><ExternalLink size={14} /> {profile?.linkedinUrl || '-'}</p></div>
                        <div className="md:col-span-2"><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Biografía</p><p className="text-slate-600 leading-relaxed">{profile?.bio || 'Sin biografía.'}</p></div>
                      </div>
                    </section>

                    {/* Company */}
                    <section className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-green-50 text-[var(--brand-green)] rounded-xl flex items-center justify-center">
                            <Building size={20} strokeWidth={2.5} />
                          </div>
                          <h3 className="text-[15px] font-black text-[var(--neutral-900)] tracking-widest">Startup y sitio web</h3>
                        </div>
                        <button onClick={() => setModalType('company')} className="text-[var(--brand-green)] font-black text-[12px] cursor-pointer hover:underline border-none bg-transparent">Editar</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[14px]">
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Nombre de empresa</p><p className="font-bold text-[var(--neutral-900)]">{profile?.companyName || '-'}</p></div>
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Sitio web</p><p className="font-bold text-[var(--brand-green)] flex items-center gap-2"><Globe size={14} /> {profile?.website || '-'}</p></div>
                      </div>
                    </section>

                    {/* Location */}
                    <section className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-green-50 text-[var(--brand-green)] rounded-xl flex items-center justify-center">
                            <MapPin size={20} strokeWidth={2.5} />
                          </div>
                          <h3 className="text-[15px] font-black text-[var(--neutral-900)] tracking-widest">Ubicación</h3>
                        </div>
                        <button onClick={() => setModalType('address')} className="text-[var(--brand-green)] font-black text-[12px] cursor-pointer hover:underline border-none bg-transparent">Editar</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[14px]">
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">País</p><p className="font-bold text-[var(--neutral-900)]">{profile?.country || '-'}</p></div>
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Estado / ciudad</p><p className="font-bold text-[var(--neutral-900)]">{profile?.state}, {profile?.city}</p></div>
                        <div className="md:col-span-2"><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Dirección</p><p className="font-bold text-[var(--neutral-900)]">{profile?.addressLine || '-'}</p></div>
                      </div>
                    </section>

                    {/* Banking */}
                    <section className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm text-center md:text-left">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-green-50 text-[var(--brand-green)] rounded-xl flex items-center justify-center">
                            <CreditCard size={20} strokeWidth={2.5} />
                          </div>
                          <h3 className="text-[15px] font-black text-[var(--neutral-900)] tracking-widest">Canal de fondos</h3>
                        </div>
                        <button onClick={() => setModalType('banking')} className="text-[var(--brand-green)] font-black text-[12px] cursor-pointer hover:underline border-none bg-transparent">Editar</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[14px]">
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Banco</p><p className="font-bold text-[var(--neutral-900)]">{profile?.bankName || '-'}</p></div>
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Cuenta</p><p className="font-bold text-[var(--neutral-900)] tracking-widest">{profile?.bankAccountNumber ? `**** **** ${profile.bankAccountNumber.slice(-4)}` : '-'}</p></div>
                      </div>
                    </section>
                  </div>
                ) : activeTab === 'banking' ? (
                  <div className="flex flex-col gap-8">
                    {/* Banking */}
                    <section className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm text-center md:text-left">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-green-50 text-[var(--brand-green)] rounded-xl flex items-center justify-center">
                            <CreditCard size={20} strokeWidth={2.5} />
                          </div>
                          <h3 className="text-[15px] font-black text-[var(--neutral-900)] tracking-widest">Canal de fondos</h3>
                        </div>
                        <button onClick={() => setModalType('banking')} className="text-[var(--brand-green)] font-black text-[12px] cursor-pointer hover:underline border-none bg-transparent">Editar</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[14px]">
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Banco</p><p className="font-bold text-[var(--neutral-900)]">{profile?.bankName || '-'}</p></div>
                        <div><p className="text-slate-400 font-black text-[10px] tracking-widest mb-1">Cuenta</p><p className="font-bold text-[var(--neutral-900)] tracking-widest">{profile?.bankAccountNumber ? `**** **** ${profile.bankAccountNumber.slice(-4)}` : '-'}</p></div>
                      </div>
                    </section>
                  </div>
                ) : activeTab === 'finance' ? (
                  <div className="space-y-6 w-full">
                    {/* Header y Selector */}
                    <div className="bg-white rounded-[32px] border border-green-50 p-8 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
                      <div>
                        <h3 className="text-[16px] font-black text-[var(--neutral-900)] tracking-widest mb-1">Metas económicas</h3>
                        <p className="text-slate-400 text-xs font-semibold">Análisis en tiempo real y proyecciones de recaudación</p>
                      </div>
                      
                      {campaigns.length > 0 ? (
                        <div className="relative min-w-[240px]">
                          <select
                            aria-label="Campaña para estadísticas financieras"
                            value={financeCampaignId}
                            onChange={(e) => setSelectedFinanceCampaignId(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-[13px] font-bold outline-none focus:border-[var(--brand-green)] transition-colors appearance-none cursor-pointer"
                          >
                            {campaigns.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.title}
                              </option>
                            ))}
                          </select>
                          <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                            ▼
                          </div>
                        </div>
                      ) : !campaignsLoading && !campaignsLoadError ? (
                        <p className="text-slate-400 text-xs font-black tracking-widest">Sin campañas registradas</p>
                      ) : null}
                    </div>

                    {financeCampaignId && (
                      <CampaignWithdrawals key={financeCampaignId} campaignId={financeCampaignId}
                        onFinalize={finalizeCampaign} finalizeError={campaignActionError}
                        onWithdrawn={() => setMovementVersion(value => value + 1)} />
                    )}
                    {financeCampaignId && <CampaignDisbursementRequests key={`disbursements-${financeCampaignId}`} campaignId={financeCampaignId} refreshKey={disbursementVersion} />}
                    {campaignsLoading ? <p role="status">Cargando campañas…</p>
                      : campaignsLoadError ? <RequestErrorNotice error={campaignsLoadError} fallback="No se pudieron cargar las campañas." onRetry={fetchCampaigns} />
                      : financeLoading ? (
                      <div className="bg-white rounded-[32px] border border-green-50 p-12 text-center py-32 flex flex-col items-center justify-center gap-4">
                        <Loader2 className="w-10 h-10 text-[var(--brand-green)] animate-spin" />
                        <p className="text-slate-400 text-xs font-black tracking-widest">Cargando métricas financieras...</p>
                      </div>
                    ) : financeResource.error ? (
                      <RequestErrorNotice error={financeResource.error} fallback="No se pudieron cargar las métricas financieras."
                        onRetry={financeResource.retry} />
                    ) : campaignFinance ? (
                      <AsyncContent label="Cargando estadísticas...">
                        <CampaignAnalyticsDashboard
                          finance={campaignFinance}
                          campaignType={
                            financeCampaign?.campaignType
                          }
                          startDate={financeCampaign?.startDate}
                          createdAt={financeCampaign?.createdAt}
                        />
                      </AsyncContent>
                    ) : (
                      <div className="bg-white rounded-[32px] border border-green-50 p-12 text-center text-slate-400 py-32">
                        <Wallet size={80} strokeWidth={1} className="text-green-100 mb-6 mx-auto" />
                        <h3 className="text-2xl font-black text-[var(--neutral-900)] tracking-tight mb-3 tracking-widest">
                          Gestión financiera
                        </h3>
                        <p className="max-w-md mx-auto text-[15px] font-medium leading-relaxed text-slate-500">
                          {financeCampaignId ? 'Esta campaña todavía no tiene estadísticas disponibles.' : 'Crea tu primera campaña para consultar sus estadísticas financieras.'}
                        </p>
                      </div>
                    )}
                    {financeCampaignId && <>
                      <CampaignReportDownloads key={'reports-' + financeCampaignId} campaignId={financeCampaignId} />
                      <AsyncContent label="Cargando movimientos…">
                        <CampaignFinancialMovements key={financeCampaignId} campaignId={financeCampaignId} refreshKey={movementVersion} onChanged={async () => {
                          setDisbursementVersion(value => value + 1);
                          await financeResource.refetch();
                        }} />
                      </AsyncContent>
                    </>}
                  </div>
                ) : (
                  <div className="bg-white rounded-[50px] shadow-sm border border-green-50 p-12 text-center text-slate-400 py-32 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-green-50 rounded-full blur-[100px] -mr-32 -mt-32 opacity-50"></div>
                    <div className="text-green-100 mb-6 flex justify-center">
                      <FolderOpen size={80} strokeWidth={1} />
                    </div>
                    <h3 className="text-2xl font-black text-[var(--neutral-900)] tracking-tight mb-3 tracking-widest">
                      Módulo en desarrollo
                    </h3>
                    <p className="max-w-md mx-auto text-[15px] font-medium leading-relaxed text-slate-500">
                      Este módulo estará disponible próximamente para fortalecer la transparencia de tu perfil corporativo.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

      </main>

      {/* Acciones Rápidas */}
      {!profileLoading && !profileLoadError && <NewCampaignFAB
        openModal={handleOpenModal}
      />}

      {/* Modales */}
      <EditProfileModal
        type={!profileLoading && !profileLoadError && modalType !== 'new-campaign' && modalType !== 'edit-campaign' && modalType !== 'kyc' ? modalType : null}
        profile={profile}
        saving={saving}
        error={profileError}
        onClose={() => setModalType(null)}
        onSave={async (section, data, file) => {
          return handleSave(section, data, file);
        }}
      />

      {(modalType === 'new-campaign' || modalType === 'edit-campaign') && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[var(--neutral-900)]/80 backdrop-blur-sm" onClick={() => { if (!adding && !actionCampaignId && !saveProgress) {resetSaveState(); setModalType(null);} }} />
          <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto">
            <CampaignForm
              initialData={modalType === 'edit-campaign' ? selectedCampaign : null}
              onSuccess={(dto, file, documents) => handleSave(modalType, dto, file, documents).then(result => result === true)}
              onSubmitForReview={async (dto, file, documents) => {
                let campaignId: string | null = null;
                if (modalType === 'new-campaign') {
                  campaignId = await addCampaign(dto, file, documents);
                } else if (modalType === 'edit-campaign' && selectedCampaign) {
                  const ok = await updateCampaign(selectedCampaign.id, dto, file, documents);
                  campaignId = ok ? selectedCampaign.id : null;
                }
                if (!campaignId) return false;
                return await submitForReview(campaignId);
              }}
              onCancel={() => {resetSaveState(); setModalType(null);}}
              saving={adding}
              saveError={addError}
              saveProgress={saveProgress}
            />
          </div>
        </div>
      )}

      {modalType === 'kyc' && (
        <KYCUploadModal
          onClose={() => setModalType(null)}
          onSuccess={() => {
            setModalType(null);
            window.location.reload();
          }}
        />
      )}

      <CampaignPreviewModal
        open={previewOpen}
        campaign={selectedCampaign}
        onClose={() => {
          if (previewActionPending.current) return;
          setPreviewOpen(false);
          setSelectedCampaign(null);
          setCampaignActionError(null);
        }}
        onSubmitForReview={() => performPreviewAction(submitForReview)}
        onPublish={() => performPreviewAction(publishCampaign)}
        onReturnToDraft={() => performPreviewAction(returnToDraft)}
        actionError={campaignActionError}
        onEdit={async (campaign) => {
          resetSaveState();
          setPreviewOpen(false);
          try {
            const fullCampaign = await getMyCampaignById(campaign.id);
            setSelectedCampaign(fullCampaign);
            setModalType('edit-campaign');
          } catch (err) {
            console.error('Error fetching campaign detail for edit:', err);
            setSelectedCampaign(campaign);
            setModalType('edit-campaign');
          }
        }}
        onUploadImage={async (id, file) => {
          const confirmed = await uploadCampaignImage(id, file);
          if (confirmed) setSelectedCampaign(current => current?.id === id ? { ...current, ...confirmed } : current);
          return confirmed;
        }}
        refreshError={campaignsRefreshError}
        refreshing={campaignsRefreshing}
        onRefresh={refreshCampaigns}
        actionLoading={adding || actionCampaignId === selectedCampaign?.id}
        entrepreneur={profile ? {
          firstName: profile.firstName,
          lastName: profile.lastName,
          email: userEmail,
          avatar: profile.avatarUrl ?? undefined,
          website: profile.website ?? undefined,
          linkedin: profile.linkedinUrl ?? undefined
        } : undefined}
      />

    </div>
  );
}
