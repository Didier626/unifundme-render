import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { RequestErrorNotice } from '../components/RequestErrorNotice';
import { useNotificationActions } from '../hooks/useNotificationActions.ts';
import {
  getMyNotifications,
  subscribeToNotificationsRead,
  subscribeToNotificationsChanged,
  getNotificationPreferences,
  updateNotificationPreferences,
  type AppNotification,
  type NotificationCategory,
  type NotificationPreferences,
} from '../api/notifications.api';
import {
  Bell,
  BellRing,
  CheckCheck,
  Trash2,
  Filter,
  Search,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Rocket,
  TrendingUp,
  MessageCircle,
  Star,
  FileText,
  Info,
  Sliders,
  RefreshCw,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
} from 'lucide-react';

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

function formatDate(dateStr: string): string {
  try {
    return new Intl.DateTimeFormat('es-BO', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
}

function getCategoryBadge(category: NotificationCategory): { label: string; color: string } {
  switch (category) {
    case 'investment':
      return { label: 'Inversión', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'campaign':
      return { label: 'Campaña', color: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'kyc':
      return { label: 'Identidad KYC', color: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'chat':
      return { label: 'Mensajería', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'financial':
      return { label: 'Auditoría', color: 'bg-amber-50 text-amber-700 border-amber-200' };
    default:
      return { label: 'Sistema', color: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

function NotifIcon({ typeCode }: { typeCode?: string | null }) {
  const base = 'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0';

  if (!typeCode) return <div className={`${base} bg-slate-100`}><Info size={18} className="text-slate-500" /></div>;

  if (typeCode === 'investment_received' || typeCode === 'investment_confirmed') {
    return <div className={`${base} bg-emerald-100`}><TrendingUp size={18} className="text-emerald-600" /></div>;
  }
  if (typeCode === 'investment_refunded') {
    return <div className={`${base} bg-amber-100`}><TrendingUp size={18} className="text-amber-600" /></div>;
  }
  if (typeCode === 'new_message' || typeCode === 'new_comment') {
    return <div className={`${base} bg-blue-100`}><MessageCircle size={18} className="text-blue-600" /></div>;
  }
  if (typeCode === 'campaign_approved' || typeCode === 'financial_movement_verified' || typeCode === 'kyc_approved') {
    return <div className={`${base} bg-green-100`}><CheckCircle2 size={18} className="text-green-600" /></div>;
  }
  if (typeCode === 'campaign_rejected' || typeCode === 'financial_movement_rejected' || typeCode === 'kyc_rejected') {
    return <div className={`${base} bg-red-100`}><XCircle size={18} className="text-red-500" /></div>;
  }
  if (typeCode === 'financial_movement_flagged') {
    return <div className={`${base} bg-amber-100`}><FileText size={18} className="text-amber-600" /></div>;
  }
  if (typeCode === 'campaign_funded') {
    return <div className={`${base} bg-amber-100`}><Star size={18} className="text-amber-500" /></div>;
  }
  if (typeCode.startsWith('campaign_')) {
    return <div className={`${base} bg-indigo-100`}><Rocket size={18} className="text-indigo-500" /></div>;
  }
  return <div className={`${base} bg-slate-100`}><Info size={18} className="text-slate-500" /></div>;
}

export function NotificationsPage({ administrative = false }: { administrative?: boolean } = {}) {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters state
  const [filterStatus, setFilterStatus] = useState<'all' | 'unread' | 'read'>('all');
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategory | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const latestRequest = useRef(0);
  const reloadNotifications = useRef<(() => Promise<void>) | null>(null);
  const { pending, run } = useNotificationActions();
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const queryKey = JSON.stringify([page, filterStatus, searchTerm, categoryFilter]);
  const hasCurrentData = loadedQuery === queryKey;

  // Preferences modal state
  const [showPreferences, setShowPreferences] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    inAppEnabled: true,
    emailEnabled: true,
    campaignStatusUpdates: true,
    investmentAlerts: true,
    commentAlerts: true,
    milestoneUpdates: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSuccess, setPrefsSuccess] = useState(false);
  const [loadingPrefs, setLoadingPrefs] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefsLoadError, setPrefsLoadError] = useState<unknown>(null);
  const [prefsSaveError, setPrefsSaveError] = useState<unknown>(null);
  const prefsRequest = useRef(0);
  const prefsCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestNotifications = useCallback(() => {
    const requestId = ++latestRequest.current;

      const isUnread = filterStatus === 'unread' ? true : filterStatus === 'read' ? false : undefined;
    return getMyNotifications({
        page,
        limit: 12,
        unread: isUnread,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        q: searchTerm || undefined,
      }).then(res => {
      if (requestId !== latestRequest.current) return;
      const pages = res.totalPages || Math.max(1, Math.ceil((res.total ?? res.notifications.length) / (res.perPage || 12)));
      if (page > pages) {
        // The deletion may have removed this page. Fetch the last valid one
        // with the same filters instead of showing an out-of-range empty page.
        setPage(pages);
        return;
      }
      setNotifications(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
      setTotalPages(pages);
      setTotalCount(current => res.totalCount ?? (filterStatus === 'all' && categoryFilter === 'all' && !searchTerm
        ? res.total ?? res.notifications.length : current));
      setLoadedQuery(JSON.stringify([page, filterStatus, searchTerm, categoryFilter]));
    }).catch((err: unknown) => {
      if (requestId === latestRequest.current) setLoadError(err);
    }).finally(() => {
      if (requestId === latestRequest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    });
  }, [page, filterStatus, searchTerm, categoryFilter]);

  const fetchNotifications = useCallback(() => {setLoadError(null); setLoading(true); return requestNotifications();}, [requestNotifications]);
  const invalidateRequests = useCallback(() => {latestRequest.current++;}, []);
  const [requestedQuery, setRequestedQuery] = useState(queryKey);
  if(requestedQuery !== queryKey) {setRequestedQuery(queryKey); setLoading(true); setLoadError(null);}
  useEffect(() => {
    reloadNotifications.current = fetchNotifications;
    void requestNotifications();
    // Ignore responses from an older filter selection or an unmounted view.
    return () => { reloadNotifications.current = null; invalidateRequests(); };
  }, [fetchNotifications, requestNotifications, invalidateRequests]);

  useEffect(() => subscribeToNotificationsChanged(() => { void reloadNotifications.current?.(); }), []);

  useEffect(() => subscribeToNotificationsRead(({ typeCode, unreadCount }) => {
    setNotifications(current => current.map(notification => !typeCode || notification.typeCode === typeCode ? { ...notification, isRead: true } : notification));
    setUnreadCount(unreadCount);
    void reloadNotifications.current?.();
  }), []);

  const closePreferences = () => {
    prefsRequest.current++;
    if (prefsCloseTimer.current) clearTimeout(prefsCloseTimer.current);
    setShowPreferences(false);
  };

  useEffect(() => () => {
    prefsRequest.current++;
    if (prefsCloseTimer.current) clearTimeout(prefsCloseTimer.current);
  }, []);

  const loadPreferences = async () => {
    const requestId = ++prefsRequest.current;
    setLoadingPrefs(true);
    setPrefsLoadError(null);
    try {
      const prefs = await getNotificationPreferences();
      if (requestId !== prefsRequest.current) return;
      setPreferences(prefs);
      setPrefsLoaded(true);
    } catch (e) {
      if (requestId === prefsRequest.current) setPrefsLoadError(e);
    } finally {
      if (requestId === prefsRequest.current) setLoadingPrefs(false);
    }
  };

  const handleOpenPreferences = () => {
    if (prefsCloseTimer.current) clearTimeout(prefsCloseTimer.current);
    setShowPreferences(true);
    setPrefsSuccess(false);
    setSavingPrefs(false);
    setPrefsLoaded(false);
    setPrefsSaveError(null);
    void loadPreferences();
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefsLoaded || loadingPrefs || savingPrefs || prefsSuccess) return;
    const requestId = prefsRequest.current;
    setSavingPrefs(true);
    setPrefsSaveError(null);
    setPrefsSuccess(false);
    try {
      await updateNotificationPreferences(preferences);
      if (requestId !== prefsRequest.current) return;
      setPrefsSuccess(true);
      prefsCloseTimer.current = setTimeout(() => {
        if (requestId === prefsRequest.current) closePreferences();
      }, 1200);
    } catch (err) {
      if (requestId === prefsRequest.current) setPrefsSaveError(err);
    } finally {
      if (requestId === prefsRequest.current) setSavingPrefs(false);
    }
  };

  const handleMarkOne = (notif: AppNotification) => {
    if (!notif.isRead) {
      void run({ type: 'read', id: notif.id, title: notif.title });
    }
    if (notif.actionUrl) {
      navigate(notif.actionUrl);
    }
  };

  const handleMarkAll = () => {
    void run({ type: 'read-all' });
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    void run({ type: 'delete', id });
  };

  const handleClearRead = () => {
    void run({ type: 'clear-read' });
  };

  return (
    <div role="region" aria-label="Centro de notificaciones" className="min-h-screen bg-[var(--neutral-50)] text-gray-800" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      {!administrative && <Navbar />}

      <main className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-gray-200">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[var(--brand-green-50)] flex items-center justify-center text-[var(--brand-green)]">
                <Bell size={22} strokeWidth={2.5} />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Centro de notificaciones</h1>
                <p className="text-sm text-gray-500">
                  Consulta tus avisos, alertas de proyectos e historial de actividad.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start md:self-auto">
            <button
              onClick={() => {
                setRefreshing(true);
                fetchNotifications();
              }}
              disabled={refreshing}
              className="p-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 transition-colors cursor-pointer"
              title="Actualizar notificaciones"
            >
              <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            </button>

            <button
              onClick={handleOpenPreferences}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 transition-colors cursor-pointer"
            >
              <Sliders size={15} />
              <span>Preferencias</span>
            </button>

            {unreadCount > 0 && loadedQuery !== null && (
              <button
                onClick={handleMarkAll}
                disabled={pending || loading || loadError !== null}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-xs font-bold text-white transition-colors cursor-pointer shadow-sm border-none"
              >
                <CheckCheck size={15} strokeWidth={2.5} />
                <span>Marcar todas leídas</span>
              </button>
            )}
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="my-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-gray-200 shadow-sm">
            {/* Status tabs */}
            <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
              <button
                onClick={() => {
                  setFilterStatus('all');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border-none ${
                  filterStatus === 'all'
                    ? 'bg-white text-gray-900 shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 bg-transparent'
                }`}
              >
                Todas ({hasCurrentData ? totalCount : '—'})
              </button>
              <button
                onClick={() => {
                  setFilterStatus('unread');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border-none flex items-center gap-1.5 ${
                  filterStatus === 'unread'
                    ? 'bg-white text-[var(--brand-green-700)] shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 bg-transparent'
                }`}
              >
                <span>No leídas</span>
                {unreadCount > 0 && (
                  <span className="bg-[var(--brand-green)] text-white text-[10px] px-1.5 py-0.2 rounded-full">
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  setFilterStatus('read');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border-none ${
                  filterStatus === 'read'
                    ? 'bg-white text-gray-900 shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 bg-transparent'
                }`}
              >
                Historial leídas
              </button>
            </div>

            {/* Actions for read notifications */}
            {hasCurrentData && notifications.some((n) => n.isRead) && (
              <button
                onClick={handleClearRead}
                disabled={pending || loading || loadError !== null}
                className="text-xs font-semibold text-gray-400 hover:text-rose-600 transition-colors flex items-center gap-1 self-end sm:self-auto cursor-pointer bg-transparent border-none"
              >
                <Trash2 size={14} />
                Limpiar leídas
              </button>
            )}
          </div>

          {/* Search & Category selectors */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar en notificaciones por texto o título..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:border-[var(--brand-green)] transition-colors shadow-xs"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Filter size={15} className="text-gray-400 shrink-0 hidden sm:block" />
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value as NotificationCategory | 'all');
                  setPage(1);
                }}
                aria-label="Filtrar por categoría"
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 focus:outline-none focus:border-[var(--brand-green)] transition-colors shadow-xs cursor-pointer"
              >
                <option value="all">Todas las categorías</option>
                <option value="campaign">Campañas y proyectos</option>
                <option value="investment">Inversiones y aportes</option>
                <option value="kyc">Identidad y KYC</option>
                <option value="chat">Mensajes y comentarios</option>
                <option value="financial">Auditoría financiera</option>
                <option value="system">Sistema y general</option>
              </select>
            </div>
          </div>
        </div>

        {/* Notifications Feed */}
        {loadError !== null && <RequestErrorNotice error={loadError} fallback="No se pudieron cargar las notificaciones. Intenta nuevamente." onRetry={() => void fetchNotifications()} stale={loadedQuery !== null} retrying={loading} />}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center space-y-3 bg-white rounded-2xl border border-gray-200">
            <div className="w-10 h-10 border-4 border-gray-200 border-t-[var(--brand-green)] rounded-full animate-spin"></div>
            <p className="text-gray-400 font-bold tracking-wider text-xs">Cargando notificaciones...</p>
          </div>
        ) : loadError !== null && (!hasCurrentData || notifications.length === 0) ? null : notifications.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-[var(--brand-green-50)] text-[var(--brand-green)] flex items-center justify-center mx-auto mb-3.5">
              <BellRing size={26} strokeWidth={2} />
            </div>
            <h3 className="text-base font-bold text-gray-900">No se encontraron notificaciones</h3>
            <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1">
              {filterStatus === 'unread'
                ? '¡Excelente! Estás al día con todos tus acontecimientos y actividades.'
                : 'Aún no tienes actividad registrada con los filtros seleccionados.'}
            </p>
            {(searchTerm || categoryFilter !== 'all' || filterStatus !== 'all') && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setCategoryFilter('all');
                  setFilterStatus('all');
                  setPage(1);
                }}
                className="mt-4 px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 transition-colors cursor-pointer border-none"
              >
                Restablecer filtros
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {notifications.map((notif) => {
              const badge = getCategoryBadge(notif.category);
              return (
                <div
                  key={notif.id}
                  onClick={() => { if (loadError === null) void handleMarkOne(notif); }}
                  className={`p-4 sm:p-5 rounded-2xl border transition-all duration-200 cursor-pointer group flex items-start gap-4 ${
                    notif.isRead
                      ? 'bg-white border-gray-200 hover:border-gray-300 hover:shadow-xs'
                      : 'bg-[var(--neutral-50)] border-[var(--brand-green)]/30 shadow-xs hover:border-[var(--brand-green)]'
                  }`}
                >
                  <NotifIcon typeCode={notif.typeCode} />

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border  tracking-wider ${badge.color}`}>
                          {badge.label}
                        </span>
                        {!notif.isRead && (
                          <span className="w-2 h-2 rounded-full bg-[var(--brand-green)] shrink-0" title="No leída" />
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-gray-400 text-xs" title={formatDate(notif.createdAt)}>
                        <Clock size={13} />
                        <span className="font-medium text-[11px]">{timeAgo(notif.createdAt)}</span>
                      </div>
                    </div>

                    <h4 className={`text-sm mt-1.5 leading-snug ${notif.isRead ? 'font-semibold text-gray-800' : 'font-bold text-gray-950'}`}>
                      {notif.title}
                    </h4>

                    <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                      {notif.body}
                    </p>

                    <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-100">
                      <div className="flex items-center gap-2">
                        {notif.actionUrl && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-green)] group-hover:underline">
                            Ver detalles <ExternalLink size={12} />
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, notif.id)}
                          disabled={pending || loadError !== null}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer border-none bg-transparent"
                          title="Eliminar notificación"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination controls */}
        {hasCurrentData && !loading && totalPages > 1 && (
          <div className="mt-8 flex items-center justify-between bg-white px-4 py-3 rounded-2xl border border-gray-200">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer bg-white"
            >
              <ChevronLeft size={15} /> Anterior
            </button>

            <span className="text-xs font-bold text-gray-500">
              Página {page} de {totalPages}
            </span>

            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer bg-white"
            >
              Siguiente <ChevronRight size={15} />
            </button>
          </div>
        )}
      </main>

      {/* Preferences Modal */}
      {showPreferences && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-gray-200 shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 animate-in fade-in duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[var(--brand-green-50)] text-[var(--brand-green)] flex items-center justify-center">
                  <Sliders size={18} />
                </div>
                <h3 className="text-base font-bold text-gray-900">Preferencias de notificación</h3>
              </div>
              <button
                onClick={closePreferences}
                aria-label="Cerrar preferencias"
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer border-none bg-transparent"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSavePreferences} className="py-4 space-y-4">
              {loadingPrefs && <p role="status">Cargando preferencias...</p>}
              {prefsLoadError !== null && <RequestErrorNotice error={prefsLoadError} fallback="No se pudieron cargar las preferencias. Intenta nuevamente." onRetry={() => void loadPreferences()} retrying={loadingPrefs} />}
              {prefsSaveError !== null && <RequestErrorNotice error={prefsSaveError} fallback="No se pudieron guardar las preferencias. Conservamos tus cambios para que puedas volver a intentarlo." />}
              <fieldset disabled={!prefsLoaded || loadingPrefs || savingPrefs || prefsSuccess} className="space-y-4 disabled:opacity-60">
              <div className="space-y-3">
                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-gray-900 block">Notificaciones en la aplicación</span>
                    <span className="text-[11px] text-gray-500">Recibir alertas en la campana y panel web</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.inAppEnabled}
                    onChange={(e) => setPreferences({ ...preferences, inAppEnabled: e.target.checked })}
                    className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-gray-900 block">Notificaciones por correo</span>
                    <span className="text-[11px] text-gray-500">Recibir avisos de aportes, campañas, avances, mensajes, identidad y recompensas según tus preferencias</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.emailEnabled}
                    onChange={(e) => setPreferences({ ...preferences, emailEnabled: e.target.checked })}
                    className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                  />
                </label>

                {preferences.emailChannel?.available === false && <div role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                  {preferences.emailChannel.reason === 'unverified'
                    ? <>Verifica tu correo en <a href="/account-settings" className="underline font-semibold">Configuración de cuenta</a> para recibir estos avisos.</>
                    : 'El canal de correo no está disponible para esta cuenta. Tu preferencia se conserva, pero los avisos no se enviarán hasta que el servicio esté habilitado y configurado.'}
                </div>}
                <p className="text-[11px] text-gray-500">El correo y los avisos dentro de la app son independientes. La recuperación de contraseña y la verificación de correo siguen disponibles aunque desactives estos avisos.</p>
                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-gray-900 block">Estados de campañas</span>
                    <span className="text-[11px] text-gray-500">Aprobación, revisión, publicación y metas alcanzadas</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.campaignStatusUpdates}
                    onChange={(e) => setPreferences({ ...preferences, campaignStatusUpdates: e.target.checked })}
                    className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-gray-900 block">Inversiones y aportes</span>
                    <span className="text-[11px] text-gray-500">Alertas de pagos recibidos, confirmaciones y reembolsos</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.investmentAlerts}
                    onChange={(e) => setPreferences({ ...preferences, investmentAlerts: e.target.checked })}
                    className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-gray-900 block">Mensajes y comentarios</span>
                    <span className="text-[11px] text-gray-500">Avisos de nuevos chats o consultas en tus proyectos</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.commentAlerts}
                    onChange={(e) => setPreferences({ ...preferences, commentAlerts: e.target.checked })}
                    className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                  />
                </label>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-gray-900 block">Hitos y avances</span>
                  <span className="text-[11px] text-gray-500">Hitos completados y nuevos avances de las campañas que apoyas</span>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.milestoneUpdates}
                  onChange={(e) => setPreferences({ ...preferences, milestoneUpdates: e.target.checked })}
                  className="w-4 h-4 text-[var(--brand-green)] rounded focus:ring-0 cursor-pointer"
                />
              </label>

              </fieldset>
              {prefsSuccess && (
                <div className="p-3 bg-green-50 border border-green-200 text-green-700 text-xs font-bold rounded-xl flex items-center gap-2">
                  <Check size={16} /> Preferencias guardadas correctamente.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={closePreferences}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer border-none bg-transparent"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!prefsLoaded || loadingPrefs || savingPrefs || prefsSuccess}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] cursor-pointer shadow-sm border-none disabled:opacity-50"
                >
                  {savingPrefs ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

