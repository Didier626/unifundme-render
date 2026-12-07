import { useNotificationActions } from '../hooks/useNotificationActions.ts';
import { Link, useLocation } from 'react-router-dom';

export function NotificationActionNotice() {
  // Recheck the session when navigating, including after signing out.
  const location = useLocation();
  const { failure, retry, dismiss } = useNotificationActions();
  if (!failure) return null;

  const labels = {
    read: 'No se pudo registrar la lectura de la notificación.',
    'read-all': 'No se pudieron marcar todas las notificaciones como leídas.',
    delete: 'No se pudo eliminar la notificación.',
    'clear-read': 'No se pudieron limpiar las notificaciones leídas.',
  };
  return (
    <section role="alert" aria-label="Error al actualizar notificaciones" className="fixed top-20 left-4 right-4 sm:left-auto sm:w-96 z-[110] rounded-xl border border-red-200 bg-white p-4 shadow-xl space-y-3">
      <p className="text-sm font-semibold text-red-800">{labels[failure.action.type]}</p>
      {failure.action.type === 'read' && <p className="text-sm text-gray-700">{failure.action.title}</p>}
      <p className="text-sm text-red-800">{failure.message}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        {failure.status === 401
          ? <Link to="/login" className="action-button" state={{ from: location.pathname + location.search }}>Iniciar sesión</Link>
          : <button type="button" className="action-button" onClick={retry}>Reintentar</button>}
        <button type="button" className="action-button" onClick={dismiss}>Cerrar aviso</button>
      </div>
    </section>
  );
}
