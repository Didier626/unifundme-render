import { useAsyncResource } from '../../hooks/useAsyncResource.ts';

import { getApiErrorMessage } from '../../utils/apiError.ts';
import { useRef, useState } from 'react';
import { RequestErrorNotice } from '../../components/RequestErrorNotice';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { getAllAdmins, createAdmin, deleteAdmin } from '../../api/admin.api';

import { ShieldCheck, ShieldAlert, Mail, Lock } from 'lucide-react';

export function SuperAdminDashboardPage() {


  const mutationPending = useRef(false);
  const refreshPending = useRef(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<{id: string; email: string; error: unknown} | null>(null);
  const [revokeSuccess, setRevokeSuccess] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creds, setCreds] = useState({ email: '', password: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const resource = useAsyncResource(getAllAdmins);
  const admins = resource.data ?? [];
  const loading = resource.loading;
  const actionsBlocked = isSubmitting || deletingId !== null || refreshing || !!refreshError;
  const refreshAdmins = async () => {
    if (refreshPending.current) return;
    refreshPending.current = true;
    setRefreshing(true);
    try {
      resource.setData(await getAllAdmins());
      setRefreshError(null);
    } catch (error: unknown) {
      setRefreshError(error);
    } finally {
      refreshPending.current = false;
      setRefreshing(false);
    }
  };
  const handleDelete = async (id: string, email: string) => {
    if (mutationPending.current || refreshPending.current || loading || resource.error || refreshError) return;
    if (!window.confirm(`ESTAS A PUNTO DE ELIMINAR LOS PERMISOS DE: ${email}\n\n¿Deseas continuar? Pasará a ser un usuario común.`)) return;
    mutationPending.current = true;
    setDeletingId(id);
    setRevokeError(null);
    setRevokeSuccess(null);
    setSubmitSuccess(null);
    try {
      await deleteAdmin(id);
      resource.setData(previous => previous?.filter(admin => admin.id !== id) ?? []);
      setRevokeSuccess(`Se revocaron los permisos de ${email}.`);
      await refreshAdmins();
    } catch(error: unknown) {
      setRevokeError({id, email, error});
    } finally {
      mutationPending.current = false;
      setDeletingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mutationPending.current || refreshPending.current || loading || resource.error || refreshError) return;
    mutationPending.current = true;
    setRevokeError(null);
    setRevokeSuccess(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      setIsSubmitting(true);
      await createAdmin(creds);
      setCreds({ email: '', password: '' });
      setSubmitSuccess('Administrador creado con éxito.');
      await refreshAdmins();
    } catch(err: unknown) {
      console.error(err);
      const apiMsg = getApiErrorMessage(err, '');
      const formattedMsg = Array.isArray(apiMsg) ? apiMsg.join(', ') : apiMsg;
      setSubmitError(formattedMsg || 'Error al intentar crear el administrador.');
    } finally {
      mutationPending.current = false;
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AdminLayout>
        <div role="status" className="h-full flex flex-col items-center justify-center gap-4 py-40">
            <div className="w-10 h-10 border-4 border-gray-200 border-t-[var(--brand-green)] rounded-full animate-spin" />
            <span className="text-xs font-semibold text-gray-400">Sincronizando privilegios...</span>
        </div>
      </AdminLayout>
    );
  }

  if (resource.error) {
    return (
      <AdminLayout>
        <RequestErrorNotice error={resource.error} fallback="No se pudo cargar la lista de administradores." onRetry={resource.retry} />
      </AdminLayout>
    );
  }

  const inputClass = "w-full border-gray-200 border rounded-lg px-4 py-2.5 text-[14px] outline-none transition-all bg-gray-50/50 focus:bg-white focus:border-[var(--brand-green)] focus:ring-3 focus:ring-[var(--brand-green)]/10 placeholder:text-gray-400 font-medium";
  const labelClass = "text-xs font-semibold text-gray-500 mb-2 block";

  return (
    <AdminLayout>
      <div className="mb-8 flex flex-col gap-1.5">
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight leading-none mb-1">Panel de superadministración</h1>
        <p className="text-[14px] font-medium text-gray-400">Crea, audita y gestiona los privilegios de los administradores de la plataforma.</p>
      </div>

      {revokeError && <RequestErrorNotice error={revokeError.error} fallback={`No se pudieron revocar los permisos de ${revokeError.email}.`} onRetry={() => handleDelete(revokeError.id, revokeError.email)} retrying={actionsBlocked} />}
      {revokeSuccess && <p role="status" className="mb-4 rounded-lg bg-green-50 p-4 text-sm text-green-800">{revokeSuccess}</p>}
      {!!refreshError && <RequestErrorNotice error={refreshError} fallback="La operación se completó, pero no se pudo actualizar la lista de administradores." onRetry={refreshAdmins} stale retrying={refreshing} />}
      {refreshing && <p role="status">Actualizando administradores...</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Form Container */}
        <div className="lg:col-span-1 bg-white border border-gray-200 rounded-lg p-6 shadow-sm relative overflow-hidden border-t-4 border-t-[var(--brand-green)]">
           <h2 className="text-[16px] font-bold text-gray-800 tracking-tight mb-6 flex items-center gap-2 relative z-10">
              <ShieldCheck className="text-[var(--brand-green)]" size={20} />
              Acceso institucional
           </h2>

           {submitError && (
             <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-medium relative z-10 flex items-start gap-2">
               <ShieldAlert className="shrink-0 text-red-500" size={16} />
               <span>{submitError}</span>
             </div>
           )}

           {submitSuccess && (
             <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 text-emerald-700 text-xs rounded-lg font-medium relative z-10 flex items-start gap-2">
               <ShieldCheck className="shrink-0 text-[var(--brand-green)]" size={16} />
               <span>{submitSuccess}</span>
             </div>
           )}
           
           <form onSubmit={handleSubmit} className="flex flex-col gap-4 relative z-10">
            <div className="flex flex-col">
              <label className={labelClass}>Correo institucional</label>
              <div className="relative group">
                 <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
                    <Mail size={16} />
                 </div>
                 <input
                   type="email"
                   disabled={actionsBlocked}
                   required
                   value={creds.email}
                   onChange={e => setCreds(p => ({...p, email: e.target.value}))}
                   className={`${inputClass} pl-10`}
                   placeholder="admin@equipo09.com"
                 />
              </div>
            </div>
            <div className="flex flex-col">
              <label className={labelClass}>Contraseña temporal</label>
              <div className="relative group">
                 <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
                    <Lock size={16} />
                 </div>
                 <input
                   type="password"
                   disabled={actionsBlocked}
                   required
                   minLength={8}
                   value={creds.password}
                   onChange={p => setCreds(prev => ({...prev, password: p.target.value}))}
                   className={`${inputClass} pl-10`}
                   placeholder="••••••••"
                 />
              </div>
            </div>
            
            <button 
                type="submit" 
                className="w-full bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white font-semibold py-2.5 rounded-lg transition-all active:scale-95 disabled:opacity-50 border-none cursor-pointer flex items-center justify-center gap-2 mt-4"
                disabled={actionsBlocked}
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Elevando privilegios...
                </>
              ) : (
                <>
                  <ShieldCheck size={18} />
                  Crear administrador
                </>
              )}
            </button>
          </form>
        </div>

        {/* List Container */}
        <div className="lg:col-span-2 bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-gray-200 bg-gray-50/50">
            <h2 className="text-[14px] font-bold text-gray-800 tracking-wide leading-none">Administradores activos</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/70">
                  <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Email</th>
                  <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Nivel</th>
                  <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide">Estado</th>
                  <th className="px-6 py-4 text-xs font-semibold text-gray-500 tracking-wide text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {admins.length === 0 && <tr><td colSpan={4} className="px-6 py-8 text-center text-sm text-gray-500">No hay administradores registrados.</td></tr>}
                {admins.map(a => (
                  <tr key={a.id} className="hover:bg-gray-50/30 transition-colors group">
                    <td className="px-6 py-4 text-[14px] font-semibold text-gray-900 group-hover:text-[var(--brand-green)] transition-colors">{a.email}</td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold  tracking-wider border
                         ${a.access_level === 'super_admin' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-green-50 text-emerald-700 border-emerald-200'}
                       `}>
                         {a.access_level.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                       <span className={`px-2 py-0.5 rounded text-[11px] font-bold  tracking-wider border
                          ${a.is_active ? 'bg-green-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}
                       `}>
                          {a.is_active ? 'activo' : 'inactivo'}
                       </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex justify-end">
                        {a.access_level !== 'super_admin' && (
                           <button 
                             className="bg-white hover:bg-red-50 text-gray-500 hover:text-red-700 font-bold border border-gray-200 hover:border-red-200 rounded-lg px-3 py-1.5 text-[12px] transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
                             disabled={actionsBlocked}
                             onClick={() => handleDelete(a.id, a.email)}
                           >
                             <ShieldAlert size={14} />
                             {deletingId === a.id ? 'Revocando...' : 'Revocar'}
                           </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
