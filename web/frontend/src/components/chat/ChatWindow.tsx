import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { Send, ArrowLeft, Loader2 } from 'lucide-react';
import type { Conversation, Message } from '../../api/chat.api';
import { getMessages } from '../../api/chat.api';
import { getImageUrl } from '../../utils/image.utils';
import { Link } from 'react-router-dom';
import { ConversationAvatar } from './ConversationsSidebar';
import { mergeChatMessages } from '../../utils/chatMessages';
import { useChatDraft } from '../../hooks/useChatDraft.ts';
import { useChatPolling } from '../../hooks/useChatPolling.ts';

interface ChatWindowProps {
  conversation: Conversation;
  campaignHref?: string;
  currentUserId: string;
  typingUsers: Set<string>;
  onBack: () => void;
  onSend: (conversationId: string, content: string) => Promise<void>;
  onTyping: (conversationId: string) => void;
  onMarkAsRead: (conversationId: string, messageId: string) => Promise<boolean>;
  incomingMessages: Message[];
  onIncomingProcessed: (ids: string[]) => void;
  connectionVersion?: number;
  polling?: boolean;
}

// Avatar fallback is handled by ConversationAvatar imported above

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

function formatDateSeparator(dateStr: string) {
  const d = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return 'Hoy';
  if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
  return d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Grupo mensajes por día para mostrar separadores de fecha
function groupByDate(messages: Message[]) {
  const groups: { date: string; messages: Message[] }[] = [];
  for (const msg of messages) {
    const dateKey = new Date(msg.createdAt).toDateString();
    const last = groups[groups.length - 1];
    if (last && last.date === dateKey) {
      last.messages.push(msg);
    } else {
      groups.push({ date: dateKey, messages: [msg] });
    }
  }
  return groups;
}

export function ChatWindow({
  conversation,
  campaignHref,
  currentUserId,
  typingUsers,
  onBack,
  onSend,
  onTyping,
  onMarkAsRead,
  incomingMessages,
  onIncomingProcessed,
  connectionVersion = 0,
  polling = false,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const { text, sending, sendFailed, editDraft, sendDraft } = useChatDraft(currentUserId, conversation.id);
  const [loadingMore, setLoadingMore] = useState(false);
  const [olderMessagesError, setOlderMessagesError] = useState<{ beforeId: string } | null>(null);
  const historyContext = useRef<object | null>(null);
  const olderRequest = useRef<object | null>(null);
  const pendingScrollRestoration = useRef<{
    context: object;
    requestKey: string;
    top: number;
    height: number;
  } | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const recoveredThrough = useRef<{ conversationId: string; messageId?: string } | null>(null);
  const readConfirmation = useRef<{ conversationId: string; messageId: string } | null>(null);
  const refreshHistory = useRef<(() => Promise<void>) | null>(null);
  const pollHistory = useCallback(() => refreshHistory.current?.(), []);
  useChatPolling(polling, pollHistory);
  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const isTypingIndicatorVisible = typingUsers.size > 0;

  const otherUser = conversation.otherUser;
  const avatarUrl = getImageUrl(otherUser.avatar);

  const requestKey = JSON.stringify([conversation.id, connectionVersion, retryVersion, onMarkAsRead]);
  const [previousRequest, setPreviousRequest] = useState(requestKey);
  if(previousRequest !== requestKey) {
    setPreviousRequest(requestKey);
    setMessages(previous => previous.filter(message => message.conversationId === conversation.id));
    setLoading(true); setHistoryError(false); setHasMore(true);
    setLoadingMore(false); setOlderMessagesError(null);
  }
  const [processedBatch, setProcessedBatch] = useState<Message[]>([]);
  if(processedBatch !== incomingMessages) {
    setProcessedBatch(incomingMessages);
    if(incomingMessages.length) setMessages(previous => mergeChatMessages(previous, incomingMessages.filter(message => message.conversationId === conversation.id)));
  }
  // Measure after React commits the prepended messages, before the browser paints.
  useLayoutEffect(() => {
    const pending = pendingScrollRestoration.current;
    pendingScrollRestoration.current = null;
    const container = containerRef.current;
    if (pending && container && pending.context === historyContext.current && pending.requestKey === requestKey) {
      container.scrollTop = pending.top + container.scrollHeight - pending.height;
    }
  }, [messages, requestKey]);

  const confirmRead = useCallback((message: Message | undefined) => {
    if (!message) return;
    const { conversationId, id: messageId } = message;
    if (readConfirmation.current?.conversationId === conversationId && readConfirmation.current.messageId === messageId) return;
    const confirmation = { conversationId, messageId };
    readConfirmation.current = confirmation;
    void Promise.resolve(onMarkAsRead(conversationId, messageId)).then(success => {
      if (success === false && readConfirmation.current === confirmation) readConfirmation.current = null;
    });
  }, [onMarkAsRead]);

  // Initial history, reconnect and fallback polling share one recovery request.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const context = {};
    historyContext.current = context;
    olderRequest.current = null;
    const id = conversation.id;
    if (recoveredThrough.current?.conversationId !== id) recoveredThrough.current = null;
    if (readConfirmation.current?.conversationId !== id) readConfirmation.current = null;
    let pending: Promise<void> | null = null;

    const recoverMessages = async () => {
      const previous = recoveredThrough.current;
      let batch = await getMessages(id, 50, undefined, signal);
      let recovered = batch;
      // An HTTP confirmation can arrive before missed socket messages. Only a
      // complete history fetch can establish the point through which we recovered.
      while (!signal.aborted && previous && batch.length === 50 && !batch.some(message => message.id === previous.messageId)) {
        batch = await getMessages(id, 50, batch[0].id, signal);
        recovered = mergeChatMessages(batch, recovered);
      }
      if (signal.aborted) return;

      const latest = recovered.at(-1);
      recoveredThrough.current = { conversationId: id, messageId: latest?.id };
      const existing = messagesRef.current.filter(message => message.conversationId === id);
      const existingIds = new Set(existing.map(message => message.id));
      if (recovered.some(message => !existingIds.has(message.id))) {
        const container = containerRef.current;
        const nearBottom = !container || container.scrollHeight - container.clientHeight - container.scrollTop < 80;
        setMessages(current => mergeChatMessages(current.filter(message => message.conversationId === id), recovered));
        if (!previous || nearBottom) {
          setTimeout(() => { if (!signal.aborted) bottomRef.current?.scrollIntoView({ behavior: 'instant' }); }, 50);
        }
      }
      setLoading(false);
      setHistoryError(false);
      confirmRead(latest);
    };

    const refresh = () => {
      pending ??= recoverMessages().catch(() => {
        if (!signal.aborted) { setLoading(false); setHistoryError(true); }
      }).finally(() => { pending = null; });
      return pending;
    };
    refreshHistory.current = refresh;
    void refresh();

    return () => {
      controller.abort();
      refreshHistory.current = null;
      if (historyContext.current === context) {
        historyContext.current = null;
        olderRequest.current = null;
      }
    };
  }, [conversation.id, connectionVersion, retryVersion, confirmRead]);

  // ── Nuevo mensaje por WebSocket ────────────────────────────
  useEffect(() => {
    if (!incomingMessages.length) return;
    const matching = incomingMessages.filter(message => message.conversationId === conversation.id);

    onIncomingProcessed(incomingMessages.map(message => message.id));
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);

    // Marcar como leído si el mensaje es del otro usuario
    confirmRead(mergeChatMessages([], matching.filter(message => message.senderId !== currentUserId)).at(-1));
  }, [incomingMessages, conversation.id, currentUserId, onIncomingProcessed, confirmRead]);

  // ── Scroll automático al escribir ─────────────────────────
  useEffect(() => {
    if (isTypingIndicatorVisible) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isTypingIndicatorVisible]);

  // ── Cargar más mensajes (scroll hacia arriba) ──────────────
  const loadMore = useCallback(async (retry = false) => {
    if (loading || historyError || olderRequest.current || !hasMore || messages.length === 0 || (olderMessagesError && !retry)) return;
    const firstId = olderMessagesError?.beforeId ?? messages[0]?.id;
    const context = historyContext.current;
    if (!firstId || !context) return;
    const request = {};
    olderRequest.current = request;

    setLoadingMore(true);
    setOlderMessagesError(null);
    const prev = containerRef.current?.scrollTop ?? 0;
    const prevHeight = containerRef.current?.scrollHeight ?? 0;

    try {
      const older = await getMessages(conversation.id, 30, firstId);
      if (historyContext.current !== context || olderRequest.current !== request) return;
      if (older.length < 30) setHasMore(false);
      pendingScrollRestoration.current = { context, requestKey, top: prev, height: prevHeight };
      setMessages((cur) => mergeChatMessages(older, cur));
    } catch {
      if (historyContext.current === context && olderRequest.current === request)
        setOlderMessagesError({ beforeId: firstId });
    } finally {
      if (historyContext.current === context && olderRequest.current === request) {
        olderRequest.current = null;
        setLoadingMore(false);
      }
    }
  }, [loading, historyError, hasMore, messages, conversation.id, olderMessagesError, requestKey]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (el.scrollTop < 80) loadMore();
  }, [loadMore]);

  // ── Enviar mensaje ─────────────────────────────────────────
  const handleSend = async () => {
    if (await sendDraft(content => onSend(conversation.id, content))) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    editDraft(e.target.value);
    onTyping(conversation.id);
  };

  const groups = groupByDate(messages);

  return (
    <div className="flex flex-col h-full bg-[var(--neutral-100)]">
      {historyError && <p role="alert" className="px-5 py-2 text-sm text-red-700 bg-red-50">No se pudieron recuperar los mensajes. <button type="button" className="action-button " onClick={() => setRetryVersion(version => version + 1)}>Reintentar</button></p>}
      {sendFailed && <p role="alert" className="px-5 py-2 text-sm text-red-700 bg-red-50">No se pudo enviar el mensaje. Intenta nuevamente.</p>}
      {/* ── Header ───────────────────────────────────────── */}
      <header className="flex items-center gap-3 px-5 py-4 bg-white border-b border-slate-100 shadow-sm shrink-0">
        <button
          onClick={onBack}
          className="md:hidden p-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-500 cursor-pointer border-none bg-transparent"
        >
          <ArrowLeft size={20} />
        </button>

        <ConversationAvatar
          name={otherUser.fullName}
          url={avatarUrl}
          className="w-10 h-10"
        />

        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold text-gray-900 truncate leading-tight">
            {otherUser.fullName}
          </p>
          {isTypingIndicatorVisible ? (
            <p className="text-[11px] text-emerald-600 font-semibold animate-pulse mt-0.5">
              Escribiendo...
            </p>
          ) : (
            <p className="text-[11px] text-gray-500 font-medium mt-0.5">
              {otherUser.email}
            </p>
          )}
        </div>

        {conversation.campaignId && (
          <Link
            to={campaignHref ?? `/campaign/${conversation.campaignId}`}
            className="hidden sm:flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-green-50 hover:bg-green-100 px-3 py-1.5 rounded-lg no-underline transition-colors max-w-[160px] truncate"
          >
            <span className="truncate">{conversation.campaignTitle ?? 'Ver campaña'}</span>
          </Link>
        )}
      </header>

      {/* ── Área de mensajes ─────────────────────────────── */}
      <div
        ref={containerRef}
        role="log"
        aria-label="Historial de la conversación"
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-6 space-y-1"
        style={{ scrollbarWidth: 'thin', scrollbarColor: 'var(--brand-green-100) transparent' }}
      >
        {/* Botón cargar más */}
        {olderMessagesError && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p>No se pudieron cargar los mensajes anteriores. Conservamos los mensajes que ya estabas leyendo.</p>
          <button type="button" onClick={() => void loadMore(true)} className="action-button font-semibold">Reintentar mensajes anteriores</button>
        </div>}
        {hasMore && !loading && !olderMessagesError && messages.length >= 10 && (
          <div className="flex justify-center mb-4">
            <button
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="text-[12px] font-bold text-slate-400 hover:text-emerald-600 bg-white border border-slate-200 rounded-full px-4 py-1.5 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
            >
              {loadingMore ? 'Cargando...' : 'Ver mensajes anteriores'}
            </button>
          </div>
        )}

        {/* Estado de carga */}
        {loading ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 py-20">
            <Loader2 size={32} className="animate-spin text-emerald-400" />
            <p className="text-[13px] text-slate-400 font-medium">Cargando mensajes...</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 py-20">
            <div className="w-16 h-16 rounded-3xl bg-green-50 flex items-center justify-center text-emerald-300">
              <Send size={28} strokeWidth={1.5} />
            </div>
            <p className="text-[14px] font-bold text-slate-400">¡Sé el primero en escribir!</p>
            <p className="text-[12px] text-slate-300">
              Inicia la conversación con {otherUser.firstName ?? otherUser.email}
            </p>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.date}>
              {/* Separador de fecha */}
              <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-[11px] font-bold text-slate-400 bg-white px-3 py-1 rounded-full border border-slate-200 shrink-0">
                  {formatDateSeparator(group.messages[0].createdAt)}
                </span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              {group.messages.map((msg, idx) => {
                const isMe = msg.senderId === currentUserId;
                const prevMsg = group.messages[idx - 1];
                const isSameSender = prevMsg?.senderId === msg.senderId;
                const showAvatar = !isMe && !isSameSender;

                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2 ${isMe ? 'flex-row-reverse' : 'flex-row'} ${isSameSender ? 'mt-0.5' : 'mt-3'}`}
                  >
                    {/* Avatar del otro */}
                    {!isMe && (
                      <div className="shrink-0 w-8">
                        {showAvatar ? (
                          <ConversationAvatar
                            name={otherUser.fullName}
                            url={avatarUrl}
                            className="w-8 h-8"
                          />
                        ) : null}
                      </div>
                    )}

                    {/* Burbuja */}
                    <div
                      className={`max-w-[70%] flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`px-3 py-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words shadow-sm
                          ${isMe
                            ? 'bg-[var(--brand-lime-50)] text-[var(--brand-green-700)] rounded-lg rounded-tr-none border border-green-100/50'
                            : 'bg-white text-gray-800 rounded-lg rounded-tl-none border border-gray-100'
                          }`}
                      >
                        {msg.content}
                      </div>
                      <span className="text-[9px] text-gray-400 mt-0.5 px-1 font-medium">
                        {formatTime(msg.createdAt)}
                        {msg.isEdited && ' · editado'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}

        {/* Indicador de escritura */}
        {isTypingIndicatorVisible && (
          <div className="flex items-end gap-2 mt-3">
            <div className="shrink-0 w-8">
              <ConversationAvatar
                name={otherUser.fullName}
                url={avatarUrl}
                className="w-8 h-8"
              />
            </div>
            <div className="bg-white rounded-lg rounded-tl-none px-3 py-2 shadow-sm border border-gray-100 flex items-center gap-1">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="w-1.5 h-1.5 rounded-full bg-gray-400 inline-block animate-bounce"
                  style={{ animationDelay: `${i * 150}ms` }}
                />
              ))}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* ── Input ────────────────────────────────────────── */}
      <div className="shrink-0 bg-white border-t border-gray-200 px-4 py-3">
        <div className="flex items-end gap-3 bg-gray-50 rounded-lg px-3 py-1.5 border border-gray-200 focus-within:bg-white focus-within:border-indigo-500 transition-colors">
          <textarea
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder={`Escríbele a ${otherUser.firstName ?? 'este contacto'}...`}
            rows={1}
            className="flex-1 bg-transparent resize-none outline-none text-[13.5px] text-gray-800 placeholder:text-gray-400 font-medium max-h-[120px] py-1 leading-relaxed"
            style={{ scrollbarWidth: 'none' }}
          />
          <button
            onClick={handleSend}
            aria-label="Enviar mensaje"
            disabled={!text.trim() || sending}
            className="shrink-0 w-8 h-8 rounded bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer border-none shadow-sm"
          >
            <Send size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
