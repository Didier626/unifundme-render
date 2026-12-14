import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { ConversationsSidebar } from '../components/chat/ConversationsSidebar';
import { ChatWindow } from '../components/chat/ChatWindow';
import { useChat } from '../hooks/useChat';
import { useChatPolling } from '../hooks/useChatPolling.ts';
import { getMyConversations, markAsRead, type Conversation, type Message } from '../api/chat.api';
import { MessageCircle } from 'lucide-react';
import { getApiErrorStatus } from '../utils/apiError.ts';
import { clearStoredSession } from '../utils/authSession.ts';

export function ChatPage({ administrative = false }: { administrative?: boolean }) {
  const navigate = useNavigate();
  const chatPath = administrative ? '/admin/chat' : '/chat';
  const { conversationId } = useParams<{ conversationId?: string }>();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const activeConversation = conversations.find(conversation => conversation.id === conversationId) ?? null;
  const [search, setSearch] = useState('');
  const [showSidebar, setShowSidebar] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [connectionVersion, setConnectionVersion] = useState(0);
  const mounted = useRef(true);
  const syncing = useRef<Promise<void> | null>(null);
  const syncRequested = useRef(false);

  // Queue live messages until ChatWindow has merged them, including batched events.
  const [incomingMessages, setIncomingMessages] = useState<Message[]>([]);

  const currentUserId = localStorage.getItem('userId') ?? '';

  // ── Cargar conversaciones via REST ────────────────────────
  const loadConversations = useCallback(() => {
    syncRequested.current = true;
    if (syncing.current) return syncing.current;
    syncing.current = (async () => {
      try {
        do {
          syncRequested.current = false;
          const convs = await getMyConversations();
          if (!mounted.current) return;
          if (syncRequested.current) continue;
          setConversations([...new Map(convs.map(conv => [conv.id, conv])).values()].sort((a, b) =>
            new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime()));
          // Apply current campaign permissions to the open window too, even
          // when its conversation ID has not changed.

          setSyncError(null);
        } while (syncRequested.current && mounted.current);
      } catch (error) {
        if (!mounted.current) return;
        if (getApiErrorStatus(error) === 401) {
          clearStoredSession();
          navigate('/login', { replace: true });
        } else {
          setSyncError('No se pudieron sincronizar las conversaciones. Intenta nuevamente.');
        }
      } finally {
        syncing.current = null;
        if (mounted.current) setLoadingConvs(false);
      }
    })();
    return syncing.current;
  }, [navigate]);

  useEffect(() => {
    mounted.current = true;
    loadConversations();
    return () => { mounted.current = false; };
  }, [loadConversations]);

  const [previousConversationId, setPreviousConversationId] = useState<string | undefined>(undefined);
  if(previousConversationId !== conversationId) {
    setPreviousConversationId(conversationId);
    setIncomingMessages([]);
    setShowSidebar(!conversationId);
  }
  // ── Callback para nuevo mensaje recibido por WS ───────────
  const handleNewMessage = useCallback((msg: Message) => {
    setIncomingMessages(current => [...current, msg]);
  }, []);
  const handleIncomingProcessed = useCallback((ids: string[]) => {
    const processed = new Set(ids);
    setIncomingMessages(current => current.filter(message => !processed.has(message.id)));
  }, []);

  // ── Callback para actualización de conversación ───────────
  // REST supplies identities and canonical counts, including previously unknown chats.
  const handleConversationUpdated = useCallback(() => { void loadConversations(); }, [loadConversations]);
  const handleConnected = useCallback(() => {
    void loadConversations();
    setConnectionVersion(version => version + 1);
  }, [loadConversations]);

  // ── WebSocket hook ────────────────────────────────────────
  const {connected, typingUsers, sendMessage, emitTyping} = useChat({
    conversationId: activeConversation?.id ?? null,
    onNewMessage: handleNewMessage,
    onConversationUpdated: handleConversationUpdated,
    onConnected: handleConnected,
  });
  useChatPolling(!connected, loadConversations);

  // ── Seleccionar conversación ──────────────────────────────
  const handleSelectConversation = useCallback(
    (conv: Conversation) => {
      navigate(`${chatPath}/${conv.id}`);
    },
    [chatPath, navigate],
  );

  const handleBack = useCallback(() => {
    navigate(chatPath);
    loadConversations(); // Refresca para sincronizar unread
  }, [chatPath, navigate, loadConversations]);

  const handleMarkAsRead = useCallback(
    async (convId: string, messageId: string) => {
      try {
        await markAsRead(convId, messageId);
        if (mounted.current) await loadConversations();
        return true;
      } catch {
        if (mounted.current) setSyncError('No se pudo confirmar la lectura. Intenta sincronizar nuevamente.');
        return false;
      }
    },
    [loadConversations],
  );

  return (
    <div className={`flex flex-col bg-white font-['Plus Jakarta Sans',sans-serif] overflow-hidden ${administrative ? 'h-[calc(100dvh-6rem)] sm:h-[calc(100dvh-7rem)] lg:h-[calc(100dvh-8rem)]' : 'h-screen'}`}>
      {!administrative && <Navbar chatUnreadCount={conversations.reduce((total, conversation) => total + (conversation.unreadCount ?? 0), 0)} />}
      {syncError && <div role="alert" className="p-3 text-sm text-red-700 bg-red-50">{syncError} <button type="button" onClick={() => { void loadConversations(); setConnectionVersion(version => version + 1); }} className="action-button ">Reintentar</button></div>}

      {/* Contenido principal - Fluido de pantalla completa */}
      <div className="flex-1 flex overflow-hidden w-full bg-[var(--neutral-50)]">
        {/* Sidebar — visible siempre en md+, toggle en móvil */}
        <div
          className={`${
            showSidebar ? 'flex' : 'hidden'
          } md:flex border-r border-gray-200 h-full w-full md:w-[350px] md:min-w-[350px]`}
        >
          <ConversationsSidebar
            conversations={conversations}
            activeId={activeConversation?.id ?? null}
            onSelect={handleSelectConversation}
            loading={loadingConvs}
            connected={connected}
            search={search}
            onSearchChange={setSearch}
            currentUserId={currentUserId}
          />
        </div>

        {/* Chat window */}
        <div
          className={`${
            !showSidebar || activeConversation ? 'flex' : 'hidden'
          } md:flex flex-1 flex-col h-full overflow-hidden`}
        >
          {activeConversation ? (
            <ChatWindow
              conversation={activeConversation}
              campaignHref={administrative && activeConversation.campaignId ? `/admin/campaigns?campaignId=${activeConversation.campaignId}` : undefined}
              currentUserId={currentUserId}
              typingUsers={typingUsers}
              onBack={handleBack}
              onSend={sendMessage}
              onTyping={emitTyping}
              onMarkAsRead={handleMarkAsRead}
              incomingMessages={incomingMessages}
              onIncomingProcessed={handleIncomingProcessed}
              connectionVersion={connectionVersion}
              polling={!connected}
            />
          ) : (
            /* Pantalla vacía cuando no hay conversación seleccionada */
            <div className="flex-1 flex flex-col items-center justify-center gap-5 bg-gray-50">
              <div className="w-20 h-20 rounded-2xl bg-white flex items-center justify-center text-green-500 shadow-sm border border-gray-100">
                <MessageCircle size={36} strokeWidth={1.5} />
              </div>
              <div className="text-center">
                <p className="text-[16px] font-bold text-gray-700 tracking-tight">
                  Selecciona una conversación
                </p>
                <p className="text-[13px] text-gray-400 font-medium mt-1">
                  Elige un chat de la lista para comenzar
                </p>
              </div>
              <div className="bg-green-50 border border-green-100 text-emerald-700 text-[12px] font-medium px-5 py-2 rounded-lg">
                {administrative ? 'Puedes iniciar un chat desde el detalle de un donador en Gestión de campañas' : 'Puedes iniciar un chat desde el detalle de cualquier campaña'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
