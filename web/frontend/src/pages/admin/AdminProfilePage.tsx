import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { RequestErrorNotice } from '../../components/RequestErrorNotice';
import { useAsyncResource } from '../../hooks/useAsyncResource.ts';
import { getAdministrativeProfile, updateAdministrativeProfile } from '../../api/admin-profile.api.ts';
import type { AdministrativeProfile, AdministrativeProfileFields } from '../../api/admin-profile.api.ts';

export function AdminProfilePage() {
  return <AdminLayout><AdministrativeProfileContent key={localStorage.getItem('accessToken')} /></AdminLayout>;
}

function AdministrativeProfileContent() {
  const resource = useAsyncResource(getAdministrativeProfile);
  const [editing, setEditing] = useState(false);
  const profile = resource.data;
  return <section className="mx-auto max-w-3xl space-y-6">
    <header><h1 className="text-2xl font-bold">Mi perfil administrativo</h1>
      <p className="mt-2 text-sm text-slate-600">Información de tu cuenta de administración.</p></header>
    {resource.loading ? <p role="status">Cargando perfil administrativo...</p>
      : resource.error ? <RequestErrorNotice error={resource.error} fallback="No se pudo cargar tu perfil administrativo." onRetry={resource.retry} />
      : profile && (editing ? <ProfileEditor profile={profile} onCancel={() => setEditing(false)} onSaved={saved => { resource.setData(saved); setEditing(false); }} />
        : <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm">
          <div><h2 className="break-words text-xl font-bold">{[profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Nombre sin registrar'}</h2>
            <p className="mt-2 text-sm font-semibold text-[var(--brand-green)]">{profile.accessLevel === 'super_admin' ? 'Super administrador' : 'Administrador'}</p></div>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="collaboration-field"><dt>Correo de la cuenta</dt><dd>{profile.email}</dd></div>
            <div className="collaboration-field"><dt>Nombre público</dt><dd>{profile.displayName || 'Sin registrar'}</dd></div>
            <div className="collaboration-field sm:col-span-2"><dt>Biografía</dt><dd className="whitespace-pre-wrap">{profile.bio || 'Sin biografía registrada'}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="action-button action-button-primary" onClick={() => setEditing(true)}>Editar perfil administrativo</button>
            <Link to="/admin/account-settings" className="action-button">Configuración de cuenta</Link>
          </div>
        </article>)}
  </section>;
}

function ProfileEditor({ profile, onCancel, onSaved }: { profile: AdministrativeProfile; onCancel: () => void; onSaved: (profile: AdministrativeProfile) => void }) {
  const [fields, setFields] = useState<AdministrativeProfileFields>({ firstName: profile.firstName || '', lastName: profile.lastName || '', displayName: profile.displayName || '', bio: profile.bio || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true; setSaving(true); setError(null);
    try { onSaved(await updateAdministrativeProfile(fields)); }
    catch (failure) { setError(failure); }
    finally { pending.current = false; setSaving(false); }
  }
  return <form aria-label="Editar perfil administrativo" onSubmit={event => void submit(event)} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
    <h2 className="text-xl font-bold">Editar perfil administrativo</h2>
    <fieldset disabled={saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
      {(['firstName', 'lastName', 'displayName', 'bio'] as const).map(key => <label key={key} className={`min-w-0 space-y-2 text-sm font-semibold ${key === 'bio' ? 'sm:col-span-2' : ''}`}>
        <span>{({ firstName: 'Nombre', lastName: 'Apellido', displayName: 'Nombre público', bio: 'Biografía' })[key]}</span>
        {key === 'bio' ? <textarea name={key} value={fields[key] || ''} maxLength={2000} rows={4} onChange={e => setFields(current => ({ ...current, [key]: e.target.value }))} className="block w-full rounded-xl border border-slate-300 p-3 font-normal" />
          : <input name={key} value={fields[key] || ''} required={key !== 'displayName'} minLength={key === 'displayName' ? undefined : 2} maxLength={key === 'displayName' ? 150 : 100} onChange={e => setFields(current => ({ ...current, [key]: e.target.value }))} className="block w-full rounded-xl border border-slate-300 p-3 font-normal" />}
      </label>)}
    </fieldset>
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo guardar el perfil. Tus cambios se conservaron; puedes volver a guardarlos." />}
    <div className="flex flex-wrap gap-3">
      <button type="submit" disabled={saving} className="action-button action-button-primary">{saving ? 'Guardando perfil...' : 'Guardar cambios'}</button>
      <button type="button" disabled={saving} onClick={onCancel} className="action-button">Descartar cambios</button>
    </div>
  </form>;
}
