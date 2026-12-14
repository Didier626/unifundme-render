import { useEffect, useId, useRef, useState } from 'react';
import {
  BarChart2, Gift, Lightbulb, Loader2, Megaphone, Send, Sparkles, Target, Video,
} from 'lucide-react';
import {
  aiCampaignChat,
  AiCampaignRequestError,
  type CampaignContext,
  type ChatMessage,
} from '../api/ai-campaign.api';
import { aiRetryLabel } from '../utils/aiError';
import { campaignTypeLabel } from '../utils/campaignType';

interface Props {
  campaignContext: CampaignContext;
}

interface AssistantError {
  code: AiCampaignRequestError['code'];
  message: string;
}

interface RetryRequest {
  messages: ChatMessage[];
  context: CampaignContext;
}

const QUICK_PROMPTS = [
  { icon: <Lightbulb size={14} />, label: 'Mejorar mi propuesta', text: 'Revisa el borrador de campaña que te comparto y sugiere mejoras concretas para que la propuesta sea clara y convincente.' },
  { icon: <Target size={14} />, label: 'Justificar la meta', text: 'Ayúdame a explicar y validar la meta de financiamiento de este borrador. Indica qué datos debería comprobar antes de publicarla.' },
  { icon: <Gift size={14} />, label: 'Ideas de recompensas', text: 'Propón recompensas opcionales, concretas y sostenibles para esta campaña. Aclara que debo verificar sus costos antes de ofrecerlas.' },
  { icon: <Megaphone size={14} />, label: 'Preparar difusión', text: 'Sugiere un plan inicial para difundir esta campaña en redes y comunidades de Bolivia.' },
  { icon: <Video size={14} />, label: 'Guion para DonaTok', text: 'Escribe un guion breve para un video DonaTok que presente esta campaña con claridad y sin prometer resultados garantizados.' },
  { icon: <BarChart2 size={14} />, label: 'Revisar el contexto', text: 'Con la información actual del borrador, dime qué datos faltan para que posibles aportantes entiendan bien el proyecto.' },
];

function contextSnapshot(context: CampaignContext): CampaignContext {
  return { ...context, categoryNames: context.categoryNames ? [...context.categoryNames] : undefined };
}

export function AICampaignAssistant({ campaignContext }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<AssistantError | null>(null);
  const [retryRequest, setRetryRequest] = useState<RetryRequest | null>(null);
  const [showQuickPrompts, setShowQuickPrompts] = useState(true);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const blocked = loading || retryAt !== null;
  useEffect(() => {
    if (retryAt === null) return;
    const timer = window.setTimeout(() => setRetryAt(null), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryAt]);
  const requestPending = useRef(false);
  const conversation = useRef<ChatMessage[]>([]);
  const messageListId = useId();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages, open, error, loading]);

  const requestSuggestion = async (request: RetryRequest) => {
    if (requestPending.current || retryAt !== null) return;
    requestPending.current = true;
    setLoading(true);
    setError(null);
    setRetryRequest(null);
    try {
      const reply = await aiCampaignChat(request.messages, request.context);
      const assistantMessage: ChatMessage = { role: 'assistant', content: reply };
      conversation.current = [...request.messages, assistantMessage];
      setMessages(previous => [...previous, assistantMessage]);
    } catch (failure) {
      const assistantError = failure instanceof AiCampaignRequestError
        ? { code: failure.code, message: failure.message }
        : { code: 'ai_unavailable' as const, message: 'No se pudo conectar con el asistente. Revisa tu conexión e intenta nuevamente.' };
      if (failure instanceof AiCampaignRequestError && failure.retryAt !== undefined) {
        setRetryAt(failure.retryAt);
      }
      setError(assistantError);
      setRetryRequest(request);
    } finally {
      requestPending.current = false;
      setLoading(false);
    }
  };

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || Array.from(trimmed).length > 8000 || requestPending.current || retryAt !== null) return;
    const userMessage: ChatMessage = { role: 'user', content: trimmed };
    const request: RetryRequest = {
      messages: [...conversation.current.slice(-29), userMessage],
      context: contextSnapshot(campaignContext),
    };
    setMessages(previous => [...previous, userMessage]);
    setInput('');
    setShowQuickPrompts(false);
    void requestSuggestion(request);
  };

  const retry = () => {
    if (retryRequest) void requestSuggestion(retryRequest);
  };

  const reset = () => {
    if (requestPending.current || retryAt !== null) return;
    conversation.current = [];
    setMessages([]);
    setInput('');
    setError(null);
    setRetryRequest(null);
    setShowQuickPrompts(true);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send(input);
    }
  };

  const contextLabel = campaignContext.title?.trim() || 'Borrador de campaña';
  const hasGoal = typeof campaignContext.goalAmount === 'number';

  return (
    <section className="mb-8 rounded-2xl border border-green-100 bg-[var(--neutral-50)] p-4 md:p-5" aria-label="Asistente para preparar la campaña">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-black text-[var(--neutral-900)]">
            <Sparkles size={17} className="text-[var(--brand-green)]" />
            Asistente para tu campaña
          </h3>
          <p className="mt-1 text-xs text-slate-600">Consulta sugerencias con el borrador actual como contexto. Tú decides si las incorporas.</p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={messageListId}
          onClick={() => setOpen(value => !value)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-green-200 bg-white px-4 py-2.5 text-sm font-bold text-[var(--brand-green-700)] transition-colors hover:bg-green-50"
        >
          {open ? 'Cerrar asistente' : 'Abrir asistente'}
        </button>
      </div>

      {open && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <header className="flex flex-wrap items-center justify-between gap-3 bg-gray-900 px-4 py-3 md:px-5">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-black text-white"><Sparkles size={16} className="text-[var(--brand-lime-300)]" />CampaignAI</h4>
              <p className="mt-0.5 text-[11px] text-white/65">Sugerencias para preparar una campaña</p>
            </div>
            {messages.length > 0 && (
              <button type="button" disabled={blocked} onClick={reset} className="rounded-lg px-2 py-1 text-xs font-bold text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50">
                Nueva consulta
              </button>
            )}
          </header>

          <div className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-700 md:px-5">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
              <span className="text-[var(--brand-green-700)]">Contexto:</span>
              <span>{contextLabel}</span>
              {hasGoal && <span>· Meta Bs. {campaignContext.goalAmount!.toLocaleString('es-BO')}</span>}
              {campaignContext.campaignType && <span>· {campaignTypeLabel(campaignContext.campaignType)}</span>}
              {campaignContext.categoryNames?.length ? <span>· {campaignContext.categoryNames.join(', ')}</span> : null}
            </p>
            {campaignContext.shortDescription && <p className="mt-1 line-clamp-2 text-slate-500">{campaignContext.shortDescription}</p>}
            {campaignContext.description && <p className="mt-1 line-clamp-2 text-slate-500">{campaignContext.description}</p>}
          </div>

          <div id={messageListId} role="log" aria-live="polite" aria-label="Conversación con el asistente" className="flex max-h-[360px] min-h-32 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-5">
            {showQuickPrompts && messages.length === 0 && (
              <div className="space-y-3">
                <div className="rounded-xl bg-[var(--neutral-50)] p-3">
                  <p className="text-sm font-bold text-[var(--neutral-900)]">¿En qué puedo ayudarte?</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">Puedo sugerir mejoras de redacción y preparación. Revisa cada sugerencia antes de usarla.</p>
                </div>
                <p className="text-[10px] font-black tracking-wider text-slate-400">Ideas para empezar</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK_PROMPTS.map(prompt => (
                    <button key={prompt.label} type="button" disabled={blocked} onClick={() => send(prompt.text)} className="flex items-center gap-2 rounded-xl border border-green-100 bg-[var(--neutral-50)] px-3 py-2.5 text-left text-xs font-bold text-[var(--brand-green-700)] transition-colors hover:bg-green-50 disabled:opacity-50">
                      <span className="shrink-0 text-[var(--brand-green)]">{prompt.icon}</span>
                      {prompt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message, index) => (
              <div key={`${index}-${message.role}`} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <p className={`max-w-[90%] whitespace-pre-wrap break-words rounded-xl px-3 py-2.5 text-sm leading-relaxed ${message.role === 'user' ? 'bg-gray-900 text-white' : 'border border-slate-100 bg-[var(--neutral-50)] text-[var(--neutral-900)]'}`}>
                  {message.content}
                </p>
              </div>
            ))}

            {loading && (
              <p role="status" className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Loader2 size={14} className="animate-spin text-[var(--brand-green)]" />Consultando sugerencias…
              </p>
            )}

            <div ref={bottomRef} />
          </div>

          {error && (
            <div role="alert" className={`mx-4 mb-3 rounded-xl border p-3 text-sm md:mx-5 ${error.code === 'ai_not_configured' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-800'}`}>
              <p className="font-bold">{error.code === 'ai_not_configured' ? 'Servicio sin configurar' : 'No se pudo obtener la sugerencia'}</p>
              <p className="mt-1">{error.message} {(error.code === 'rate_limited' || error.code === 'daily_limit') && aiRetryLabel(retryAt)}</p>
              {retryRequest && <button type="button" disabled={blocked} onClick={retry} className="action-button mt-2 font-bold disabled:opacity-50">Reintentar consulta</button>}
            </div>
          )}

          <div className="border-t border-slate-100 px-4 pb-3 pt-3 md:px-5">
            <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 focus-within:border-[var(--brand-green)] focus-within:ring-2 focus-within:ring-[var(--brand-green)]/10">
              <textarea
                aria-label="Pregunta para el asistente"
                value={input}
                onChange={event => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Pregunta sobre tu campaña…"
                rows={2}
                maxLength={8000}
                disabled={loading}
                className="max-h-28 min-h-10 flex-1 resize-y bg-transparent px-2 py-1 text-sm text-[var(--neutral-900)] outline-none placeholder:text-slate-400 disabled:opacity-60"
              />
              <button type="button" aria-label="Enviar consulta" disabled={!input.trim() || blocked} onClick={() => send(input)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-green)] text-white transition-opacity hover:opacity-90 disabled:opacity-40">
                <Send size={15} />
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-500">Las sugerencias no modifican ni guardan tu campaña. Copia manualmente lo que decidas usar. El borrador se procesa en Cloudflare Workers AI; evita datos personales o privados.</p>
          </div>
        </div>
      )}
    </section>
  );
}
