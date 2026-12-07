import { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send, Bot, User, Loader2 } from 'lucide-react';
import axios from 'axios';

import { buildSupportContext, type SupportMessage as Message } from '../utils/supportChat.ts';
import { getApiErrorMessage } from '../utils/apiError.ts';

const WELCOME_MSG: Message = {
  role: 'assistant',
  content: '¡Hola! Soy el asistente de Unifundme 👋 ¿En qué puedo ayudarte hoy? Puedo responder preguntas sobre campañas, DonaTok, donaciones y más.',
};

export function AISupportChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([WELCOME_MSG]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<{index: number; message: string} | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 150);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => () => {
    generation.current++;
    requestRef.current?.abort();
  }, []);

  const requestReply = async (next: Message[], index: number) => {
    if (requestRef.current) return;
    const controller = new AbortController();
    const request = ++generation.current;
    requestRef.current = controller;
    setFailure(null);
    setLoading(true);
    setMessages(next);
    try {
      const { data } = await axios.post<{ reply: string }>(
        '/api/v1/ai-support/chat',
        { messages: buildSupportContext(next) },
        { signal: controller.signal, timeout: 100000 },
      );
      if (request !== generation.current) return;
      if (typeof data?.reply !== 'string' || !data.reply.trim()) throw new Error('Invalid support response');
      setMessages(prev => [...prev, { role: 'assistant', content: data.reply }]);
    } catch (error: unknown) {
      if (request !== generation.current) return;
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const message = status === 429
        ? 'Alcanzaste el límite temporal de consultas. Espera un minuto y vuelve a intentar.'
        : status && status >= 500
          ? 'No se pudo obtener una respuesta del asistente. Intenta nuevamente.'
          : axios.isAxiosError(error)
            ? getApiErrorMessage(error, 'No se pudo obtener una respuesta del asistente. Intenta nuevamente.')
            : 'No se pudo obtener una respuesta del asistente. Intenta nuevamente.';
      setFailure({index, message});
      setMessages(prev => prev.map((message, position) => position === index ? {...message, failed: true} : message));
    } finally {
      if (request === generation.current) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  };

  const sendMessage = () => {
    const text = input.trim();
    if (!text || text.length > 8000 || requestRef.current) return;
    const next = [...messages, { role: 'user' as const, content: text }];
    setInput('');
    return requestReply(next, next.length - 1);
  };

  const retry = () => {
    if (!failure || requestRef.current) return;
    const next = messages.map((message, index) => index === failure.index ? {...message, failed: false} : message);
    return requestReply(next, failure.index);
  };

  const startNewConversation = () => {
    generation.current++;
    requestRef.current?.abort();
    requestRef.current = null;
    setLoading(false);
    setFailure(null);
    setMessages([WELCOME_MSG]);
    setInput('');
    inputRef.current?.focus();
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
      {/* Chat window */}
      {open && (
        <div
          role="dialog" aria-label="Asistente de soporte"
          className="w-[360px] max-w-[calc(100vw-48px)] rounded-2xl shadow-lg overflow-hidden flex flex-col"
          style={{
            background: 'white',
            border: '1px solid color-mix(in srgb,var(--brand-green) 15%,transparent)',
            boxShadow: '0 8px 30px color-mix(in srgb,var(--neutral-black) 10%,transparent)',
            height: '500px',
            maxHeight: 'calc(100vh - 120px)',
          }}
        >
          {/* Header */}
          <div
            className="px-5 py-4 flex items-center justify-between flex-shrink-0"
            style={{ background: 'var(--neutral-900)' }}
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                <Bot size={18} className="text-white" strokeWidth={2.5} />
              </div>
              <div>
                <p className="text-white text-[13px] font-black leading-tight">Asistente IA</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-[var(--brand-green-200)] animate-pulse" />
                  <p className="text-white/70 text-[10px] font-semibold">En línea</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
            <button type="button" onClick={startNewConversation} className="rounded-lg bg-white/10 px-2 py-1 text-xs text-white hover:bg-white/20">Nueva conversación</button>
            <button
              aria-label="Cerrar soporte"
              onClick={() => setOpen(false)}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer border-none"
            >
              <X size={15} className="text-white" strokeWidth={2.5} />
            </button>
            </div>
          </div>

          {/* Messages */}
          <div role="log" aria-label="Historial de soporte" className="flex-1 overflow-y-auto px-4 py-4 space-y-4" style={{ scrollbarWidth: 'thin' }}>
            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {/* Avatar */}
                <div
                  className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center mt-0.5"
                  style={{
                    background: msg.role === 'assistant'
                      ? 'var(--neutral-900)'
                      : 'var(--neutral-200)',
                  }}
                >
                  {msg.role === 'assistant'
                    ? <Bot size={13} className="text-white" strokeWidth={2.5} />
                    : <User size={13} className="text-indigo-600" strokeWidth={2.5} />
                  }
                </div>

                {/* Bubble */}
                <div
                  className="max-w-[75%] px-4 py-2.5 rounded-[18px] text-[13px] leading-relaxed"
                  style={msg.role === 'assistant' ? {
                    background: 'var(--neutral-100)',
                    color: 'var(--neutral-900)',
                    borderBottomLeftRadius: 4,
                  } : {
                    background: 'var(--brand-green)',
                    color: 'white',
                    borderBottomRightRadius: 4,
                  }}
                >
                  <span>{msg.content}</span>
                  {msg.failed && <span className="block text-xs mt-1">Sin respuesta</span>}
                </div>
              </div>
            ))}

            {loading && (
              <div role="status" aria-label="Esperando respuesta" className="flex gap-2.5">
                <div
                  className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center"
                  style={{ background: 'var(--neutral-900)' }}
                >
                  <Bot size={13} className="text-white" strokeWidth={2.5} />
                </div>
                <div className="bg-[var(--neutral-100)] px-4 py-3 rounded-[18px] rounded-bl-[4px] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {failure && <div role="alert" className="mx-4 mb-2 rounded-lg bg-red-50 p-3 text-xs text-red-800">
            <p>{failure.message}</p>
            <button type="button" onClick={retry} className="action-button mt-1 font-semibold">Reintentar pregunta</button>
          </div>}

          {/* Input */}
          <div className="px-4 pb-4 pt-2 flex-shrink-0 border-t border-slate-100">
            <div className="flex items-center gap-2 bg-[var(--neutral-100)] rounded-2xl px-4 py-2.5">
              <input
                ref={inputRef}
                type="text"
                aria-label="Tu pregunta"
                maxLength={8000}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                placeholder="Escribe tu pregunta..."
                disabled={loading}
                className="flex-1 bg-transparent text-[13px] font-medium text-[var(--neutral-900)] placeholder:text-slate-400 outline-none border-none"
              />
              <button
                aria-label="Enviar pregunta"
                onClick={sendMessage}
                disabled={!input.trim() || loading}
                className="w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-90 border-none cursor-pointer flex-shrink-0"
                style={{
                  background: input.trim() && !loading
                    ? 'var(--brand-green)'
                    : 'var(--neutral-200)',
                }}
              >
                {loading
                  ? <Loader2 size={14} className="text-slate-400 animate-spin" strokeWidth={2.5} />
                  : <Send size={14} className={input.trim() ? 'text-white' : 'text-slate-400'} strokeWidth={2.5} />
                }
              </button>
            </div>
            <p className="text-[10px] text-slate-300 text-center mt-2 font-medium">
              Impulsado por DeepSeek AI · Unifundme
            </p>
          </div>
        </div>
      )}

      {/* Toggle button */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all hover:scale-105 active:scale-95 border-none cursor-pointer relative"
        style={{ background: 'var(--brand-green)' }}
        title="Soporte IA"
      >
        {open
          ? <X size={22} className="text-white" strokeWidth={2.5} />
          : <MessageCircle size={22} className="text-white" strokeWidth={2.5} />
        }
        {!open && (
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--brand-green-200)] border-2 border-white animate-pulse" />
        )}
      </button>
    </div>
  );
}
