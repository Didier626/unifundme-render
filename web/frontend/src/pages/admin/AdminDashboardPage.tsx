import { useAsyncResource } from '../../hooks/useAsyncResource.ts';
import { useCallback } from 'react';


import { useNavigate } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { RequestErrorNotice } from '../../components/RequestErrorNotice';
import {
  getDashboardStats,
  getPendingCampaigns,
  getPendingKyc,
  getAdminFinancialAuditSummary,
} from '../../api/admin.api';

import {
  Users,
  Rocket,
  BarChart3,
  Clock,
  ChevronRight,
  UserCheck,
  AlertCircle,
  FileCheck,
  Receipt,
} from 'lucide-react';

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const loadPendingCampaigns = useCallback(() => getPendingCampaigns({page:1, limit:3, status:'pending_review'}), []);
  const statsResource = useAsyncResource(getDashboardStats);
  const campaignsResource = useAsyncResource(loadPendingCampaigns);
  const kycResource = useAsyncResource(getPendingKyc);
  const auditResource = useAsyncResource(getAdminFinancialAuditSummary);
  const stats = statsResource.data;
  const pendingCampaigns = campaignsResource.data;
  const pendingKyc = kycResource.data;
  const auditSummary = auditResource.data;

  return (
    <AdminLayout>
      <div className="space-y-8 animate-in fade-in duration-500">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Panel de control</h1>
            <p className="text-gray-500 text-[14px] mt-1">Supervisión en tiempo real de Unifundme Bolivia.</p>
          </div>
        </div>

        {/* Stats Grid - Premium Minimalist Cards */}
        <section aria-label="Estadísticas generales">
        {statsResource.loading && <p role="status">Cargando estadísticas generales...</p>}
        {statsResource.error != null && <RequestErrorNotice error={statsResource.error} fallback="No se pudieron cargar las estadísticas generales." onRetry={statsResource.retry} retrying={statsResource.loading} />}
        {stats && !statsResource.loading && statsResource.error == null && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: Total Users */}
          <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md group">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-bold text-gray-400 tracking-wider block">Usuarios totales</span>
                <span className="text-3xl font-extrabold text-gray-950 tracking-tight mt-2.5 block">{stats.totalUsers}</span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center text-gray-400 group-hover:text-[var(--brand-green)] group-hover:bg-[var(--brand-lime-50)] transition-all duration-300">
                <Users size={20} />
              </div>
            </div>
          </div>

          {/* Card 2: Active Campaigns */}
          <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md group">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-bold text-gray-400 tracking-wider block">Campañas totales</span>
                <span className="text-3xl font-extrabold text-gray-950 tracking-tight mt-2.5 block">{stats.totalCampaigns}</span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center text-gray-400 group-hover:text-[var(--brand-green)] group-hover:bg-[var(--brand-lime-50)] transition-all duration-300">
                <Rocket size={20} />
              </div>
            </div>
          </div>

          {/* Card 3: Total Investments */}
          <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md group">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-bold text-gray-400 tracking-wider block">Total donado</span>
                <span className="text-3xl font-extrabold text-gray-950 tracking-tight mt-2.5 block">
                  Bs. {stats.totalFunded.toLocaleString('es-BO')}
                </span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center text-gray-400 group-hover:text-[var(--brand-green)] group-hover:bg-[var(--brand-lime-50)] transition-all duration-300">
                <BarChart3 size={20} />
              </div>
            </div>
          </div>
        </div>
        )}
        </section>

        {/* Quick Access Tools Grid */}
        <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <span>Módulos de gestión administrativa</span>
            </h2>
            <span className="text-xs text-gray-400 font-medium">Herramientas centralizadas</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <button
              onClick={() => navigate('/admin/users')}
              className="p-4 rounded-xl border border-gray-100 hover:border-[var(--brand-green)]/40 hover:bg-[var(--brand-lime-50)]/40 bg-gray-50/50 text-left transition-all duration-200 group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                <Users size={18} />
              </div>
              <div className="text-xs font-bold text-gray-900 group-hover:text-[var(--brand-green-700)]">Usuarios</div>
              <div className="text-[11px] text-gray-500 mt-0.5">Supervisión y estados</div>
            </button>

            <button
              onClick={() => navigate('/admin/campaigns')}
              className="p-4 rounded-xl border border-gray-100 hover:border-[var(--brand-green)]/40 hover:bg-[var(--brand-lime-50)]/40 bg-gray-50/50 text-left transition-all duration-200 group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                <Rocket size={18} />
              </div>
              <div className="text-xs font-bold text-gray-900 group-hover:text-[var(--brand-green-700)]">Campañas</div>
              <div className="text-[11px] text-gray-500 mt-0.5">Catálogo y seguimiento</div>
            </button>

            <button
              onClick={() => navigate('/admin/kyc')}
              className="p-4 rounded-xl border border-gray-100 hover:border-[var(--brand-green)]/40 hover:bg-[var(--brand-lime-50)]/40 bg-gray-50/50 text-left transition-all duration-200 group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                <UserCheck size={18} />
              </div>
              <div className="text-xs font-bold text-gray-900 group-hover:text-[var(--brand-green-700)]">Verificación KYC</div>
              <div className="text-[11px] text-gray-500 mt-0.5">Validación de identidad</div>
            </button>

            <button
              onClick={() => navigate('/admin/campaigns/review')}
              className="p-4 rounded-xl border border-gray-100 hover:border-[var(--brand-green)]/40 hover:bg-[var(--brand-lime-50)]/40 bg-gray-50/50 text-left transition-all duration-200 group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                <FileCheck size={18} />
              </div>
              <div className="text-xs font-bold text-gray-900 group-hover:text-[var(--brand-green-700)]">Revisión</div>
              <div className="text-[11px] text-gray-500 mt-0.5">Aprobación de campañas</div>
            </button>

            <button
              onClick={() => navigate('/admin/expenses')}
              className="p-4 rounded-xl border border-gray-100 hover:border-[var(--brand-green)]/40 hover:bg-[var(--brand-lime-50)]/40 bg-gray-50/50 text-left transition-all duration-200 group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                <Receipt size={18} />
              </div>
              <div className="text-xs font-bold text-gray-900 group-hover:text-[var(--brand-green-700)]">Auditoría gastos</div>
              <div className="text-[11px] text-gray-500 mt-0.5">Facturas y evidencias</div>
            </button>
          </div>
        </div>

        {/* Dashboard split layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* Left: Actions Required Panel */}
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
              <h2 className="text-base font-bold text-gray-900 mb-5 flex items-center gap-2">
                <AlertCircle size={18} className="text-[var(--brand-green)]" />
                Acciones requeridas
              </h2>
              
              <div className="space-y-4">
                {/* Pending Campaigns Alert */}
                <div className="p-4 rounded-xl border border-amber-100 bg-amber-50/50 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                      <Clock size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-amber-900">Campañas pendientes de revisión</h4>
                      {campaignsResource.loading ? <p role="status">Cargando campañas pendientes...</p>
                        : campaignsResource.error != null ? <p>Cantidad de propuestas no disponible.</p>
                        : pendingCampaigns && <p className="text-xs text-amber-700/80 mt-0.5">Hay <span className="font-bold">{pendingCampaigns.total}</span> propuestas esperando auditoría y aprobación.</p>}
                    </div>
                  </div>
                  <button 
                    onClick={() => navigate('/admin/campaigns/review')}
                    className="w-full py-2 bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-98 border-none"
                  >
                    Ir a revisar <ChevronRight size={14} />
                  </button>
                </div>

                {/* Pending KYC Alert */}
                <div role="region" aria-label="Verificaciones KYC pendientes" className="p-4 rounded-xl border border-indigo-100 bg-indigo-50/50 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                      <UserCheck size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-indigo-900">Verificaciones KYC pendientes</h4>
                      {kycResource.loading && <p role="status">Cargando verificaciones KYC...</p>}
                      {kycResource.error != null && <RequestErrorNotice error={kycResource.error} fallback="No se pudieron cargar las verificaciones KYC pendientes." onRetry={kycResource.retry} retrying={kycResource.loading} />}
                      {pendingKyc && !kycResource.loading && kycResource.error == null && <p className="text-xs text-indigo-700/80 mt-0.5">Hay <span className="font-bold">{pendingKyc.length}</span> solicitudes de identidad por revisar.</p>}
                    </div>
                  </div>
                  <button 
                    onClick={() => navigate('/admin/kyc')}
                    className="w-full py-2 bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-98 border-none"
                  >
                    Ir a verificar <ChevronRight size={14} />
                  </button>
                </div>

                {/* Pending Expenses & Evidence Audit Alert */}
                <div role="region" aria-label="Auditoría de gastos y evidencias" className="p-4 rounded-xl border border-rose-100 bg-rose-50/50 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-rose-100 flex items-center justify-center text-rose-600 shrink-0">
                      <Receipt size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-rose-900">Auditoría de gastos y evidencias</h4>
                      {auditResource.loading && <p role="status">Cargando resumen financiero...</p>}
                      {auditResource.error != null && <RequestErrorNotice error={auditResource.error} fallback="No se pudo cargar el resumen financiero." onRetry={auditResource.retry} retrying={auditResource.loading} />}
                      {auditSummary && !auditResource.loading && auditResource.error == null && <p className="text-xs text-rose-700/80 mt-0.5">
                        Hay <span className="font-bold">{auditSummary.pendingCount + auditSummary.flaggedCount}</span> movimientos financieros y comprobantes con revisión pendiente u observación.
                      </p>}
                    </div>
                  </div>
                  <button 
                    onClick={() => navigate('/admin/expenses')}
                    className="w-full py-2 bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-98 border-none"
                  >
                    Auditar gastos <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Recent activity / quick view */}
          <div className="lg:col-span-2 space-y-6">
            <div role="region" aria-label="Propuestas de campaña recientes" className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/40">
                <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <FileCheck size={18} className="text-[var(--brand-green)]" />
                  Propuestas de campaña recientes
                </h2>
                <span className="text-xs text-gray-400 font-medium">Bandeja de entrada</span>
              </div>
              
              <div className="divide-y divide-gray-100">
                {campaignsResource.loading ? <p role="status" className="p-5">Cargando propuestas recientes...</p>
                  : campaignsResource.error != null ? <RequestErrorNotice error={campaignsResource.error} fallback="No se pudieron cargar las campañas pendientes ni las propuestas recientes." onRetry={campaignsResource.retry} />
                  : pendingCampaigns && (pendingCampaigns.campaigns.length > 0 ? (
                  pendingCampaigns.campaigns.map((campaign) => (
                    <div key={campaign.id} className="p-5 flex items-center justify-between hover:bg-gray-50/30 transition-colors group">
                      <div className="flex items-center gap-3.5">
                        <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center font-bold text-xs text-gray-500 group-hover:bg-[var(--brand-lime-50)] group-hover:text-[var(--brand-green)] transition-all duration-200">
                          {campaign.title.substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-gray-900 group-hover:text-[var(--brand-green)] transition-colors">{campaign.title}</h4>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] text-gray-400 font-bold tracking-wider">{campaign.category_name}</span>
                            <span className="text-[10px] text-gray-300">•</span>
                            <span className="text-[11px] text-gray-500">{campaign.entrepreneur_name}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <span className="text-sm font-bold text-gray-900">Bs. {parseFloat(campaign.goal_amount).toLocaleString('es-BO')}</span>
                          <span className="text-[10px] text-gray-400 font-bold tracking-wider ml-1 block">BOB</span>
                        </div>
                        <button 
                          onClick={() => navigate('/admin/campaigns/review')}
                          className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:text-[var(--brand-green)] hover:bg-[var(--brand-lime-50)] transition-all cursor-pointer"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-16 text-center">
                    <p className="text-gray-400 text-sm">No hay propuestas de campañas pendientes en este momento.</p>
                  </div>
                ))}
              </div>
              
              <div className="px-6 py-3 bg-gray-50/50 border-t border-gray-200 text-right">
                <button 
                  onClick={() => navigate('/admin/campaigns/review')}
                  className="text-xs font-bold text-[var(--brand-green)] hover:text-[var(--brand-green-700)] inline-flex items-center gap-1 cursor-pointer bg-transparent border-none"
                >
                  Ver todas las propuestas <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
          
        </div>
      </div>
    </AdminLayout>
  );
}
