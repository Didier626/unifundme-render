import axios from 'axios';

export type AiErrorCode = 'ai_not_configured' | 'ai_unavailable' | 'invalid_response' | 'invalid_request' | 'rate_limited' | 'daily_limit';

export interface AiFailure {
  code: AiErrorCode;
  message: string;
  retryAt?: number;
}

export function aiFailure(error: unknown): AiFailure {
  const response = axios.isAxiosError(error) ? error.response : undefined;
  if (response?.status === 429) {
    const raw = String(response.headers?.['retry-after'] ?? '').trim();
    const now = Date.now();
    const deadline = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw);
    const retryAt = Number.isFinite(deadline) ? Math.max(now + 1000, Math.min(now + 86_400_000, deadline)) : now + 60_000;
    const daily = response.data?.code === 'ai_daily_limit';
    return {
      code: daily ? 'daily_limit' : 'rate_limited', retryAt,
      message: daily ? 'Se alcanzó la cuota diaria disponible. Espera a que se renueve para continuar.'
        : 'Alcanzaste el límite temporal de consultas. Espera antes de reintentar.',
    };
  }
  if (response?.status === 422) return {
    code: 'invalid_request',
    message: 'Revisa la consulta y los datos del borrador. Acorta los textos largos y envía una nueva pregunta.',
  };
  if (response?.data?.code === 'ai_not_configured') return {
    code: 'ai_not_configured', message: 'El asistente no está habilitado en este entorno.',
  };
  // Provider responses, validation internals and credentials never become UI text.
  return { code: 'ai_unavailable', message: 'No se pudo obtener una respuesta del asistente. Revisa tu conexión e intenta nuevamente.' };
}

export function aiRetryLabel(retryAt: number | null): string {
  return retryAt === null ? 'Ya puedes reintentar.'
    : 'Puedes reintentar a partir de las ' + new Date(retryAt).toLocaleTimeString('es-BO') + '.';
}
