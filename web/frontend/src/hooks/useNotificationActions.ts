import { useSyncExternalStore } from 'react';
import type { AxiosError } from 'axios';

type NotificationAction =
  | { type: 'read'; id: string; title: string }
  | { type: 'read-all' }
  | { type: 'delete'; id: string }
  | { type: 'clear-read' };

interface ActionState {
  pending: boolean;
  failure: { action: NotificationAction; message: string; status?: number } | null;
}

const emptyState: ActionState = { pending: false, failure: null };
let state = emptyState;
let sessionToken: string | null;
const listeners = new Set<() => void>();
const currentToken = () => localStorage.getItem('accessToken');
const getSnapshot = () => sessionToken === currentToken() ? state : emptyState;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const publish = (next: ActionState) => {
  state = next;
  listeners.forEach(listener => listener());
};

// Shared across both views and route changes. A response belongs to its original session.
async function run(action: NotificationAction): Promise<boolean> {
  const token = currentToken();
  if (getSnapshot().pending) return false;
  sessionToken = token;
  publish({ pending: true, failure: null });
  try {
    const { markNotificationAsRead, markAllNotificationsAsRead, deleteNotification, clearReadNotifications } = await import('../api/notifications.api.ts');
    switch (action.type) {
      case 'read': await markNotificationAsRead(action.id); break;
      case 'read-all': await markAllNotificationsAsRead(); break;
      case 'delete': await deleteNotification(action.id); break;
      case 'clear-read': await clearReadNotifications(); break;
    }
    if (sessionToken === token && currentToken() === token) publish(emptyState);
    return true;
  } catch (error: unknown) {
    const requestError = error as AxiosError | undefined;
    const status = requestError?.response?.status;
    const message = status === 401 ? 'Tu sesión venció o ya no está disponible. Inicia sesión nuevamente.'
      : status === 403 ? 'No tienes permisos para realizar esta operación.'
      : status === 404 ? 'La notificación ya no está disponible. Actualiza el historial para consultar su estado.'
      : requestError?.code === 'ECONNABORTED' ? 'El servidor tardó demasiado en responder. Intenta nuevamente.'
      : requestError?.code === 'ERR_NETWORK' ? 'No se pudo conectar con el servidor. Comprueba tu conexión e intenta nuevamente.'
      : 'No se pudo completar la operación. Intenta nuevamente.';
    if (sessionToken === token && currentToken() === token) publish({ pending: false, failure: { action, message, status } });
    return false;
  } finally {
    if (currentToken() !== token) listeners.forEach(listener => listener());
  }
}

function retry() {
  const failure = getSnapshot().failure;
  if (failure) void run(failure.action);
}

function dismiss() {
  if (!getSnapshot().pending) publish(emptyState);
}

export function useNotificationActions() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => emptyState);
  return { ...snapshot, run, retry, dismiss };
}
