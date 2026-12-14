import axios from 'axios';

/**
 * Mensaje legible para fallos de Axios (incl. 502 del proxy de Vite cuando no hay backend).
 */
export function getApiErrorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (!axios.isAxiosError(err)) {
    return err instanceof Error ? err.message : fallback;
  }

  const status = err.response?.status;
  if (status === 502 || status === 503) {
    return 'El servicio no está disponible temporalmente. Intenta nuevamente en unos momentos.';
  }

  if (!err.response) {
    return 'No se pudo conectar con el servidor. Comprueba tu conexión e intenta nuevamente.';
  }

  const data = err.response.data as { message?: unknown; errors?: unknown } | null;
  if (status === 422 && data?.errors && typeof data.errors === 'object') {
    const fieldMessages = Object.values(data.errors).flatMap(readMessages);
    if (fieldMessages.length > 0) return [...new Set(fieldMessages)].join(' ');
  }

  const messages = readMessages(data?.message);
  return messages.length > 0 ? messages.join(status === 422 ? ' ' : ', ') : fallback;
}

function readMessages(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter((item): item is string =>
    typeof item === 'string' && Boolean(item.trim()) && !/^validation\.[\w.]+$/.test(item.trim()),
  );
}
