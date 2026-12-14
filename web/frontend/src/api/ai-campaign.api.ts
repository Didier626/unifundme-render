import axios from 'axios';
import { aiFailure, type AiErrorCode } from '../utils/aiError';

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
  readonly code: AiErrorCode;

  constructor(
    message: string,
    code: AiErrorCode,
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
    const problem = aiFailure(error);
    throw new AiCampaignRequestError(problem.message, problem.code, problem.retryAt);
  }

  if (typeof data.reply !== 'string' || data.reply.trim() === '') {
    throw new AiCampaignRequestError('El asistente no devolvió una sugerencia válida. Intenta nuevamente.', 'invalid_response');
  }
  return data.reply;
}
