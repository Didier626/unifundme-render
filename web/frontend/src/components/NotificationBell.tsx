import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ExternalLink,
  Loader2,
  TrendingUp,
  MessageCircle,
  CheckCircle2,
  XCircle,
  Rocket,
  Star,
  Info,
  Trash2,
  FileText,
  ChevronRight,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNotificationActions } from '../hooks/useNotificationActions.ts';
import { RequestErrorNotice } from './RequestErrorNotice';
import {
  getMyNotifications,
  subscribeToNotificationsRead,
  subscribeToNotificationsChanged,
  type AppNotification,
} from '../api/notifications.api';

const POLL_INTERVAL_MS = 15_000; // 15 segundos

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Justo ahora';
  if (mins < 60) return `Hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Hace ${hours}h`;
  const days = Math.floor(hours / 24);
  return `Hace ${days}d`;
}

/* ── Ícono + color según tipo de notificación ── */
function NotifIcon({ typeCode }: { typeCode?: string }) {
  const base = 'w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0';

  if (!typeCode) return (
    <div className={`${base} bg-slate-100`}><Info size={16} className="text-slate-500" /></div>
  );

  if (typeCode === 'investment_received' || typeCode === 'investment_confirmed') return (
    <div className={`${base} bg-[var(--brand-green-50)]`}><TrendingUp size={16} className="text-[var(--brand-green)]" /></div>
  );
  if (typeCode === 'new_message' || typeCode === 'new_comment') return (
    <div className={`${base} bg-blue-100`}><MessageCircle size={16} className="text-blue-600" /></div>
  );
  if (typeCode === 'campaign_approved' || typeCode === 'milestone_completed' || typeCode === 'financial_movement_verified') return (
    <div className={`${base} bg-green-100`}><CheckCircle2 size={16} className="text-green-600" /></div>
  );
  if (typeCode === 'campaign_rejected' || typeCode === 'financial_movement_rejected' || typeCode === 'document_rejected') return (
    <div className={`${base} bg-red-100`}><XCircle size={16} className="text-red-500" /></div>
  );
  if (typeCode === 'financial_movement_flagged') return (
    <div className={`${base} bg-amber-100`}><FileText size={16} className="text-amber-600" /></div>
  );
  if (typeCode === 'campaign_funded') return (
    <div className={`${base} bg-amber-100`}><Star size={16} className="text-amber-500" /></div>
  );
  if (typeCode?.startsWith('campaign_')) return (
    <div className={`${base} bg-indigo-100`}><Rocket size={16} className="text-indigo-500" /></div>
  );
  return (
    <div className={`${base} bg-slate-100`}><Info size={16} className="text-slate-500" /></div>
  );
}

export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const { pending, run } = useNotificationActions();
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [hasCount, setHasCount] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const prevUnreadRef = useRef(0);
  const [shake, setShake] = useState(false);
  const latestRequest = useRef(0);
  const activeRequest = useRef<number | null>(null);
  const mounted = useRef(false);

  const fetchNotifications = useCallback(() => {
    const requestId = ++latestRequest.current;
    activeRequest.current = requestId;
    return getMyNotifications(filterUnreadOnly ? { unread: true } : undefined).then(res => {
      if (requestId !== latestRequest.current || !mounted.current) return;
      setNotifications(res.notifications);
      setHasLoaded(true);
      setHasCount(true);
      setLoadError(null);
      if(res.unreadCount > prevUnreadRef.current) {setShake(true); setTimeout(() => setShake(false), 800);}
      prevUnreadRef.current = res.unreadCount;
      setUnreadCount(res.unreadCount);
    }).catch((error: unknown) => {
      if (requestId === latestRequest.current && mounted.current) setLoadError(error);
    })
      .finally(() => {
        if (requestId === latestRequest.current && mounted.current) {
          activeRequest.current = null;
          setLoading(false);
        }
      });
  }, [filterUnreadOnly]);
  const refreshNotifications = useCallback(() => {
    setLoading(true);
    void fetchNotifications();
  }, [fetchNotifications]);
  // Initial fetch + polling
  useEffect(() => {
    mounted.current = true;
    fetchNotifications();
    const interval = setInterval(() => {
      if (activeRequest.current === null) refreshNotifications();
    }, POLL_INTERVAL_MS);
    return () => { mounted.current = false; clearInterval(interval); };
  }, [fetchNotifications, refreshNotifications]);

  useEffect(() => subscribeToNotificationsChanged(refreshNotifications), [refreshNotifications]);

  useEffect(() => subscribeToNotificationsRead(({ typeCode, unreadCount }) => {
    setNotifications(current => current.map(notification => !typeCode || notification.typeCode === typeCode ? { ...notification, isRead: true } : notification));
    setUnreadCount(unreadCount);
    prevUnreadRef.current = unreadCount;
    refreshNotifications();
  }), [refreshNotifications]);

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function handleMarkOne(notif: AppNotification) {
    if (!notif.isRead) {
      void run({ type: 'read', id: notif.id, title: notif.title });
    }
    if (notif.actionUrl) {
      setOpen(false);
      navigate(notif.actionUrl);
    }
  }

  function handleMarkAll() {
    void run({ type: 'read-all' });
  }

  function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    void run({ type: 'delete', id });
  }

  function handleClearRead() {
    void run({ type: 'clear-read' });
  }

  function changeFilter(unreadOnly: boolean) {
    if (unreadOnly === filterUnreadOnly) return;
    latestRequest.current++;
    setNotifications([]);
    setHasLoaded(false);
    setLoadError(null);
    setLoading(true);
    setFilterUnreadOnly(unreadOnly);
  }

  const hasUnread = unreadCount > 0;
  const displayedNotifications = filterUnreadOnly
    ? notifications.filter((n) => !n.isRead)
    : notifications;

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        id="notification-bell-btn"
        onClick={() => setOpen((v) => !v)}
        className="relative flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-[var(--brand-green-50)] hover:border-gray-100 transition-all duration-200 active:scale-95 cursor-pointer"
        aria-label="Notificaciones"
        style={{ animation: shake ? 'bellShake 0.6s ease' : undefined }}
      >
        {hasUnread
          ? <BellRing size={18} className="text-[var(--brand-green)]" strokeWidth={2.5} />
          : <Bell size={18} className="text-slate-500" strokeWidth={2.5} />
        }
        {hasUnread && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] flex items-center justify-center bg-red-500 text-white text-[10px] font-black rounded-full px-1 shadow-sm border-2 border-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div
          role="region"
          aria-label="Notificaciones recientes"
          className="fixed sm:absolute top-[72px] sm:top-[calc(100%+8px)] left-4 right-4 sm:left-auto sm:right-0 sm:w-[400px] max-h-[70vh] sm:max-h-[520px] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 overflow-hidden"
          style={{ animation: 'slideDownFade 0.18s ease-out' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <Bell size={15} className="text-[var(--brand-green)]" strokeWidth={2.5} />
              <span className="text-[14px] font-black text-slate-800">Notificaciones</span>
              {hasUnread && (
                <span className="bg-[var(--brand-green-50)] text-[var(--brand-green-700)] text-[10px] font-black px-2 py-0.5 rounded-full">
                  {unreadCount} nuevas
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasUnread && (
                <button
                  onClick={handleMarkAll}
                  disabled={pending}
                  className="flex items-center gap-1 text-[11px] font-bold text-[var(--brand-green)] hover:text-[var(--brand-green-700)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {pending
                    ? <Loader2 size={11} className="animate-spin" />
                    : <CheckCheck size={12} strokeWidth={2.5} />
                  }
                  Marcar todas
                </button>
              )}
            </div>
          </div>

          {/* Filter tabs */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100 bg-white text-xs">
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => changeFilter(false)}
                className={`px-2.5 py-1 rounded-md font-semibold text-[11px] transition-all ${
                  !filterUnreadOnly ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Todas
              </button>
              <button
                type="button"
                onClick={() => changeFilter(true)}
                className={`px-2.5 py-1 rounded-md font-semibold text-[11px] transition-all ${
                  filterUnreadOnly ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                No leídas{hasCount ? ` (${unreadCount})` : ''}
              </button>
            </div>

            {notifications.some((n) => n.isRead) && (
              <button
                type="button"
                onClick={handleClearRead}
                disabled={pending}
                className="text-[11px] text-slate-400 hover:text-rose-600 transition-colors"
                title="Limpiar leídas"
              >
                Limpiar leídas
              </button>
            )}
          </div>

          {/* List */}
          <div className="overflow-y-auto flex-1">
            {loadError !== null && (
              <RequestErrorNotice
                error={loadError}
                fallback="No se pudieron cargar las notificaciones. Intenta nuevamente."
                stale={hasLoaded}
                retrying={loading}
                onRetry={() => {
                  if (activeRequest.current === null) refreshNotifications();
                }}
              />
            )}
            {loading && displayedNotifications.length === 0 ? (
              <p role="status" className="p-6 text-center text-sm text-slate-500">Cargando notificaciones...</p>
            ) : displayedNotifications.length === 0 && loadError === null ? (
              <div className="flex flex-col items-center justify-center py-14 gap-3 text-slate-400">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center">
                  <Bell size={22} strokeWidth={1.5} />
                </div>
                <span className="text-[13px] font-semibold">
                  {filterUnreadOnly ? 'No tienes notificaciones pendientes' : 'Sin notificaciones'}
                </span>
                <span className="text-[11px] text-slate-300">
                  {filterUnreadOnly ? '¡Estás al día con tus actividades!' : 'Cuando recibas actividad aparecerá aquí'}
                </span>
              </div>
            ) : (
              displayedNotifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleMarkOne(notif)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 border-b border-slate-50 last:border-0 transition-colors cursor-pointer group ${
                    notif.isRead
                      ? 'bg-white hover:bg-slate-50'
                      : 'bg-[var(--brand-green-50)]/40 hover:bg-[var(--brand-green-50)]/80'
                  }`}
                >
                  {/* Ícono por tipo */}
                  <NotifIcon typeCode={notif.typeCode ?? undefined} />

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-[13px] leading-snug ${notif.isRead ? 'font-medium text-slate-600' : 'font-bold text-slate-900'}`}>
                        {notif.title}
                      </p>
                      {/* Dot no leído */}
                      {!notif.isRead && (
                        <div className="w-2 h-2 rounded-full bg-[var(--brand-green)] flex-shrink-0 mt-1" />
                      )}
                    </div>
                    <p className="text-[12px] text-slate-500 leading-relaxed line-clamp-2 mt-0.5">
                      {notif.body}
                    </p>
                    <div className="flex items-center justify-between mt-1.5">
                      <span className="text-[10px] text-slate-400 font-medium">
                        {timeAgo(notif.createdAt)}
                      </span>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, notif.id)}
                          disabled={pending}
                          className="text-slate-400 hover:text-rose-600 p-0.5"
                          title="Eliminar notificación"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Action icon */}
                  {notif.actionUrl && (
                    <ExternalLink size={13} className="flex-shrink-0 text-slate-300 group-hover:text-[var(--brand-green)] transition-colors mt-1" strokeWidth={2.5} />
                  )}
                  {notif.isRead && !notif.actionUrl && (
                    <Check size={13} className="flex-shrink-0 text-slate-300 mt-1" strokeWidth={2.5} />
                  )}
                </div>
              ))
            )}
          </div>

          {/* Footer with link to full notification center */}
          <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-400">
              {!hasCount ? loading ? 'Consultando notificaciones...' : 'Conteo no disponible'
                : unreadCount > 0 ? `${unreadCount} pendientes de lectura`
                : loadError !== null ? 'Conteo sin actualizar' : 'Al día'}
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/notifications');
              }}
              className="font-bold text-[var(--brand-green)] hover:text-[var(--brand-green-700)] transition-colors inline-flex items-center gap-1 cursor-pointer bg-transparent border-none text-[12px]"
            >
              Ver todo el historial <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes slideDownFade {
          from { opacity: 0; transform: translateY(-6px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes bellShake {
          0%, 100% { transform: rotate(0deg); }
          15%  { transform: rotate(15deg); }
          30%  { transform: rotate(-12deg); }
          45%  { transform: rotate(10deg); }
          60%  { transform: rotate(-8deg); }
          75%  { transform: rotate(5deg); }
        }
      `}</style>
    </div>
  );
}
