import axios from 'axios';

const api = axios.create({ baseURL: '/api/v1' });

export interface CampaignContext {
  title?: string;
  shortDescription?: string;
  description?: string;
  goalAmount?: number;
  campaignType?: string;
  categoryNames?: string[];
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export class AiCampaignRequestError extends Error {
  readonly retryAt?: number;
  readonly code: 'ai_not_configured' | 'ai_unavailable' | 'invalid_response' | 'rate_limited';

  constructor(
    message: string,
    code: 'ai_not_configured' | 'ai_unavailable' | 'invalid_response' | 'rate_limited',
    retryAt?: number,
  ) {
    super(message);
    this.retryAt = retryAt;
    this.name = 'AiCampaignRequestError';
    this.code = code;
  }
}

export async function aiCampaignChat(
  messages: ChatMessage[],
  campaignContext?: CampaignContext,
): Promise<string> {
  const token = localStorage.getItem('accessToken');
  let data: { reply?: unknown };
  try {
    ({ data } = await api.post<{ reply?: unknown }>(
      '/ai-campaign/chat',
      { messages, campaignContext },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 100_000 },
    ));
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 429) {
      const header = String(error.response.headers?.['retry-after'] ?? '').trim();
      const now = Date.now();
      const deadline = /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header);
      // The campaign route limits requests per minute when no retry time is supplied.
      const retryAt = Number.isFinite(deadline) ? deadline : now + 60_000;
      throw new AiCampaignRequestError('Alcanzaste el límite temporal de consultas.', 'rate_limited', retryAt);
    }
    const response = axios.isAxiosError(error) ? error.response?.data as { code?: unknown; message?: unknown } | undefined : undefined;
    if (response?.code === 'ai_not_configured' || response?.code === 'ai_unavailable') {
      throw new AiCampaignRequestError(
        typeof response.message === 'string' ? response.message : 'El asistente de campañas no está disponible ahora.',
        response.code,
      );
    }
    throw new AiCampaignRequestError('No se pudo conectar con el asistente. Revisa tu conexión e intenta nuevamente.', 'ai_unavailable');
  }

  if (typeof data.reply !== 'string' || data.reply.trim() === '') {
    throw new AiCampaignRequestError('El asistente no devolvió una sugerencia válida. Intenta nuevamente.', 'invalid_response');
  }
  return data.reply;
}
