import { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { changePassword, logout } from '../api/auth.api';
import { administrativeRole } from '../utils/administrativeAccount';
import { getApiErrorMessage } from '../utils/apiError';
import { establishSession, initialPasswordChangeRequired } from '../utils/authSession';

const inputClass = 'block w-full rounded-xl border border-gray-300 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-[var(--brand-green)]';

export function InitialPasswordPage() {
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  if (!initialPasswordChangeRequired()) {
    return <Navigate to={administrativeRole() === 'super_admin' ? '/superadmin' : '/admin'} replace />;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (newPassword !== confirmation) {
      setFailure('Las contraseñas nuevas no coinciden.');
      return;
    }

    setFailure('');
    pending.current = true;
    setBusy(true);
    try {
      const { accessToken, user } = await changePassword(currentPassword, newPassword);
      if (!accessToken || !user || user.mustChangePassword !== false) {
        throw new Error('Inicia sesión de nuevo con tu nueva contraseña para confirmar el cambio.');
      }
      navigate(establishSession(accessToken, user), { replace: true });
    } catch (error) {
      setFailure(getApiErrorMessage(error, 'No se pudo cambiar la contraseña. Intenta nuevamente.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function signOut() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <section className="w-full max-w-md space-y-6 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
        <img src="/logocrowd.jpg" alt="UniFundMe" className="h-10 w-auto" />
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-gray-900">Cambia tu contraseña temporal</h1>
          <p className="text-sm text-gray-600">Elige una nueva contraseña para acceder al panel de administración.</p>
        </div>
        <form className="space-y-4" onSubmit={submit}>
          <fieldset className="space-y-4" disabled={busy}>
            <label className="block space-y-1 text-sm font-semibold">
              Contraseña temporal
              <input className={inputClass} type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}
                maxLength={128} autoComplete="current-password" required />
            </label>
            <label className="block space-y-1 text-sm font-semibold">
              Nueva contraseña
              <input className={inputClass} type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)}
                autoComplete="new-password" minLength={8} maxLength={128} aria-describedby="initial-password-rules" required />
            </label>
            <p id="initial-password-rules" className="text-sm text-gray-600">Usa al menos ocho caracteres, una mayúscula y un número.</p>
            <label className="block space-y-1 text-sm font-semibold">
              Confirmar nueva contraseña
              <input className={inputClass} type="password" value={confirmation} onChange={event => setConfirmation(event.target.value)}
                autoComplete="new-password" maxLength={128} required />
            </label>
            {failure && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{failure}</p>}
            <button type="submit" className="w-full rounded-xl bg-[var(--brand-green)] px-4 py-3 font-bold text-white disabled:opacity-50">
              {busy ? 'Guardando…' : 'Cambiar contraseña y continuar'}
            </button>
          </fieldset>
        </form>
        <button type="button" disabled={busy} onClick={() => void signOut().catch(() => undefined)}
          className="text-sm font-semibold text-gray-600 underline">Cerrar sesión</button>
      </section>
    </main>
  );
}
