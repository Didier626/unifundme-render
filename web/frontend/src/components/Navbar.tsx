import { useLogoutConfirmation } from '../hooks/useLogoutConfirmation.ts';
import { LogoutConfirmation } from './LogoutConfirmation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, LogOut, User, MessageCircle, Settings, Bookmark, Mail, Users, ChevronDown, Layers } from 'lucide-react';
import { NotificationBell } from './NotificationBell';
import { getMyConversations } from '../api/chat.api';
import { logout } from '../api/auth.api';
import { getApiErrorStatus } from '../utils/apiError';
import { administrativeRole } from '../utils/administrativeAccount.ts';

interface NavbarProps {
  socket?: {on: (event: string, listener: () => void) => void; off: (event: string, listener: () => void) => void};
}

const activityLinks = [
  { to: '/saved-campaigns', label: 'Campañas guardadas', icon: Bookmark },
  { to: '/shared-campaigns', label: 'Campañas compartidas conmigo', icon: Users },
  { to: '/campaign-invitations', label: 'Invitaciones a equipos', icon: Mail },
];

export function Navbar({ socket }: NavbarProps) {
  const navigate = useNavigate();
  const logoutConfirmation = useLogoutConfirmation();
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isActivityOpen, setIsActivityOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const activityRef = useRef<HTMLDivElement>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const activityButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const userRole = localStorage.getItem('userRole');
  const userEmail = localStorage.getItem('userEmail');
  const isAdmin = Boolean(administrativeRole());

  const handleLogout = useCallback(async () => {
    try { await logout(); } catch { /* La sesión local se limpia aunque el servidor no responda. */ }
    navigate('/login');
  }, [navigate]);

  useEffect(() => {
    if (!userEmail || isAdmin) return;

    const fetchUnread = async () => {
      try {
        const conversations = await getMyConversations();
        const count = conversations.reduce((sum, c) => sum + (c.unreadCount ?? 0), 0);
        setUnreadCount(count);
      } catch (err: unknown) {
        console.error('Error fetching unread count', err);
        if (getApiErrorStatus(err) === 401) {
          handleLogout();
        }
      }
    };
    fetchUnread();
    const interval = setInterval(fetchUnread, 10000);
    return () => clearInterval(interval);
  }, [userEmail, isAdmin, handleLogout]);

  useEffect(() => {
    if (!socket) return;
    const handleNewMessage = () => {
      getMyConversations()
        .then(convs => setUnreadCount(convs.reduce((sum, c) => sum + (c.unreadCount ?? 0), 0)))
        .catch(() => {});
    };
    socket.on('chat_message_received', handleNewMessage);
    return () => {
      socket.off('chat_message_received', handleNewMessage);
    };
  }, [socket]);

  useEffect(() => {
    if (!isActivityOpen && !isMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !activityRef.current?.contains(event.target)) setIsActivityOpen(false);
      if (event.target instanceof Node && !compactRef.current?.contains(event.target) && !menuButton.current?.contains(event.target)) setIsMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isActivityOpen) activityButton.current?.focus();
      else menuButton.current?.focus();
      setIsActivityOpen(false); setIsMenuOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [isActivityOpen, isMenuOpen]);

  useEffect(() => {
    const breakpoint = matchMedia('(min-width: 1440px)');
    const close = () => { setIsMenuOpen(false); setIsActivityOpen(false); };
    breakpoint.addEventListener('change', close);
    return () => breakpoint.removeEventListener('change', close);
  }, []);

  const isActive = (path: string) => location.pathname === path;
  const closeMenus = () => { setIsMenuOpen(false); setIsActivityOpen(false); };
  const profilePath = isAdmin ? '/admin/profile' : userRole === 'entrepreneur' ? '/entrepreneur-profile' : '/profile';
  const primaryLinks = isAdmin ? [{ to: '/admin', label: 'Administración' }, { to: '/admin/profile', label: 'Mi perfil' }] : [
    { to: '/explore', label: 'Explorar' },
    { to: '/donatok', label: 'DonaTok' },
    ...(userRole === 'entrepreneur' ? [{ to: '/entrepreneur-campaigns', label: 'Mis campañas' }, { to: '/entrepreneur-profile', label: 'Mi perfil' }]
        : userRole ? [{ to: '/dashboard', label: 'Mi panel' }, { to: '/profile', label: 'Mi perfil' }] : []),
    ...(userRole ? [{ to: '/chat', label: 'Mensajes' }] : []),
  ];
  const linkClass = (path: string) => `flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${isActive(path)
    ? 'bg-green-50 text-green-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`;
  const messageBadge = unreadCount > 0 && <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand-green)] px-1 text-[10px] font-bold text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>;

  return <><LogoutConfirmation {...logoutConfirmation} /><header className="sticky top-0 z-50 border-b border-gray-200 bg-white" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
    <nav aria-label="Navegación principal" className="mx-auto flex h-[72px] w-full max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
      <Link to="/" aria-label="UniFundMe, inicio" onClick={closeMenus} className="shrink-0">
        <img src="/logocrowd.jpg" alt="UniFundMe" className="h-12 w-40 object-contain" />
      </Link>
      <div className="hidden min-w-0 items-center gap-1 whitespace-nowrap min-[1440px]:flex">
        {primaryLinks.map(link => <Link key={link.to} to={link.to} onClick={closeMenus} aria-current={isActive(link.to) ? 'page' : undefined} className={linkClass(link.to)}>
          {link.to === '/chat' && <MessageCircle size={17} className="shrink-0" />}{link.label}{link.to === '/chat' && messageBadge}
        </Link>)}
        {userEmail && !isAdmin && <div ref={activityRef} className="relative">
          <button ref={activityButton} type="button" aria-expanded={isActivityOpen} aria-controls="desktop-activity" onClick={() => setIsActivityOpen(!isActivityOpen)}
            className={`${linkClass(activityLinks.some(link => isActive(link.to)) ? location.pathname : '')} whitespace-nowrap`}>
            <Layers size={17} />Mi actividad<ChevronDown size={15} className={`transition-transform ${isActivityOpen ? 'rotate-180' : ''}`} />
          </button>
          {isActivityOpen && <div id="desktop-activity" className="absolute right-0 top-full mt-2 w-80 space-y-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
            {activityLinks.map(link => <Link key={link.to} to={link.to} onClick={closeMenus} aria-current={isActive(link.to) ? 'page' : undefined} className={linkClass(link.to)}>
              <link.icon size={18} className="shrink-0 text-green-700" /><span className="whitespace-normal">{link.label}</span>
            </Link>)}
          </div>}
        </div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {userEmail && <>
          <Link to={profilePath} title={userEmail} className="hidden max-w-[180px] items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-2 min-[1600px]:flex">
            <User size={16} className="shrink-0 text-green-700" /><span className="truncate text-xs text-slate-600">{userEmail}</span>
          </Link>
          <NotificationBell />
          <Link to={isAdmin ? '/admin/account-settings' : '/account-settings'} className={`hidden whitespace-nowrap min-[1440px]:flex ${linkClass('/account-settings')}`}><Settings size={17} />Configuración</Link>
          <button type="button" onClick={event => logoutConfirmation.request(event.currentTarget)} className="hidden min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 min-[1440px]:flex"><LogOut size={17} />Salir</button>
        </>}
        {!userEmail && <Link to="/login" className="hidden rounded-xl bg-[var(--brand-green)] px-4 py-2 text-sm font-semibold text-white min-[1440px]:inline-flex">Iniciar sesión</Link>}
        <button ref={menuButton} type="button" aria-label={isMenuOpen ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={isMenuOpen} aria-controls="compact-navigation"
          onClick={() => setIsMenuOpen(!isMenuOpen)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 min-[1440px]:hidden">
          {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
    </nav>
    {isMenuOpen && <div ref={compactRef} id="compact-navigation" className="absolute inset-x-0 top-full max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain border-b border-slate-200 bg-white px-4 py-4 shadow-lg min-[1440px]:hidden">
      <nav aria-label="Menú de navegación" className="mx-auto max-w-3xl space-y-4">
        <div className="grid gap-1 sm:grid-cols-2">
          {primaryLinks.map(link => <Link key={link.to} to={link.to} onClick={closeMenus} aria-current={isActive(link.to) ? 'page' : undefined} className={linkClass(link.to)}>
            {link.to === '/chat' && <MessageCircle size={17} className="shrink-0" />}{link.label}{link.to === '/chat' && messageBadge}
          </Link>)}
        </div>
        {userEmail && <>
          {!isAdmin && <section aria-label="Mi actividad" className="space-y-2 border-t border-slate-100 pt-4">
            <h2 className="px-3 text-xs font-semibold text-slate-400">Mi actividad</h2>
            <div className="grid gap-1 sm:grid-cols-2">{activityLinks.map(link => <Link key={link.to} to={link.to} onClick={closeMenus} aria-current={isActive(link.to) ? 'page' : undefined} className={linkClass(link.to)}>
              <link.icon size={18} className="shrink-0 text-green-700" />{link.label}
            </Link>)}</div>
          </section>}
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <p className="break-all px-3 text-xs text-slate-500">{userEmail}</p>
            <Link to={isAdmin ? '/admin/account-settings' : '/account-settings'} onClick={closeMenus} className={linkClass('/account-settings')}><Settings size={17} />Configuración</Link>
            <button type="button" onClick={() => { logoutConfirmation.request(menuButton.current); closeMenus(); }} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"><LogOut size={17} />Cerrar sesión</button>
          </div>
        </>}
        {!userEmail && <Link to="/login" onClick={closeMenus} className="block rounded-xl bg-[var(--brand-green)] px-4 py-3 text-center text-sm font-semibold text-white">Iniciar sesión</Link>}
      </nav>
    </div>}
  </header></>;
}
