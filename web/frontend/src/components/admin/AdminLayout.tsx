import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode, KeyboardEvent } from 'react';
import { useLogoutConfirmation } from '../../hooks/useLogoutConfirmation.ts';
import { LogoutConfirmation } from '../LogoutConfirmation';
import { lockBodyScroll } from '../../utils/lockBodyScroll.ts';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Users, LogOut, User, Rocket, Menu, X, PanelLeftClose, PanelLeftOpen, UserCheck, FileCheck, Shield, Receipt, Settings, Bell, MessageCircle } from 'lucide-react';
import { administrativeRole } from '../../utils/administrativeAccount.ts';

const desktopSnapshot = () => typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)').matches : true;
function subscribeDesktop(listener: () => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const media = matchMedia('(min-width: 1024px)');
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

export function AdminLayout({ children }: { children: ReactNode }) {
  const logoutConfirmation = useLogoutConfirmation();
  const role = administrativeRole();
  const userEmail = localStorage.getItem('userEmail');
  const desktop = useSyncExternalStore(subscribeDesktop, desktopSnapshot, desktopSnapshot);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('adminSidebarCollapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const compact = desktop && collapsed;
  const closeMobile = useCallback(() => {
    setMobileOpen(false);
    requestAnimationFrame(() => { if (opener.current?.isConnected) opener.current.focus(); });
  }, []);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const media = matchMedia('(min-width: 1024px)');
    const resize = () => { setMobileOpen(false); };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (!mobileOpen || desktop) return;
    const unlockScroll = lockBodyScroll();
    sidebar.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') closeMobile(); };
    document.addEventListener('keydown', escape);
    return () => { unlockScroll(); document.removeEventListener('keydown', escape); };
  }, [mobileOpen, desktop, closeMobile]);
  function trapFocus(event: KeyboardEvent<HTMLElement>) {
    if (desktop || !mobileOpen || event.key !== 'Tab') return;
    const nodes = sidebar.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
    if (!nodes?.length) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  const links = [
    { to: '/admin', label: 'Estadísticas', icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'Gestión de usuarios', icon: Users },
    { to: '/admin/campaigns', label: 'Gestión de campañas', icon: Rocket, end: true },
    { to: '/admin/kyc', label: 'Verificaciones KYC', icon: UserCheck },
    { to: '/admin/campaigns/review', label: 'Revisión de campañas', icon: FileCheck },
    { to: '/admin/expenses', label: 'Auditoría de gastos', icon: Receipt },
    ...(role === 'super_admin' ? [{ to: '/superadmin', label: 'Gestión de admins', icon: Shield }] : []),
    { to: '/admin/profile', label: 'Mi perfil administrativo', icon: User },
    { to: '/admin/account-settings', label: 'Configuración de cuenta', icon: Settings },
    { to: '/admin/chat', label: 'Mensajes', icon: MessageCircle },
    { to: '/admin/notifications', label: 'Notificaciones', icon: Bell },
  ];
  return <><LogoutConfirmation {...logoutConfirmation} /><div className="flex min-h-screen bg-[var(--neutral-50)] text-gray-800 font-sans">
    {!desktop && mobileOpen && <div aria-hidden="true" onClick={closeMobile} className="fixed inset-0 z-40 bg-black/50" />}
    <aside ref={sidebar} id="administrative-sidebar" aria-label="Menú administrativo" role={desktop ? undefined : 'dialog'}
      aria-modal={!desktop && mobileOpen ? true : undefined} inert={!desktop && !mobileOpen} onKeyDown={trapFocus}
      className={`fixed left-0 top-0 z-50 flex h-dvh shrink-0 flex-col bg-[var(--brand-green)] text-white transition-[width,transform] duration-200 lg:sticky ${desktop ? compact ? 'w-20' : 'w-64' : `w-72 max-w-[85vw] ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`} `}>
      <div className={`flex min-h-16 shrink-0 items-center border-b border-white/20 p-2 ${compact ? 'flex-col gap-1' : 'justify-between gap-2'}`}>
        <NavLink to={role === 'super_admin' ? '/superadmin' : '/admin'} aria-label="Inicio de administración" onClick={() => setMobileOpen(false)} className="flex min-w-0 items-center gap-2 rounded-lg p-1 text-white no-underline">
          <img src="/logo-icon.png" alt="Unifundme" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-1" />
          {!compact && <span className="text-sm font-bold text-white">Unifundme <span className="block text-xs font-normal text-white/80">Administración</span></span>}
        </NavLink>
        <button type="button" aria-label={desktop ? compact ? 'Ampliar menú administrativo' : 'Minimizar menú administrativo' : 'Cerrar menú administrativo'}
          aria-expanded={desktop ? !collapsed : mobileOpen} aria-controls="administrative-navigation"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          onClick={() => { if (!desktop) closeMobile(); else { setCollapsed(!collapsed); localStorage.setItem('adminSidebarCollapsed', String(!collapsed)); } }}>
          {desktop ? compact ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} /> : <X size={20} />}
        </button>
      </div>
      <nav id="administrative-navigation" aria-label="Navegación administrativa" className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {links.map(link => <NavLink key={link.to} to={link.to} end={link.end} aria-label={link.label} title={compact ? link.label : undefined} onClick={() => setMobileOpen(false)}
          className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl text-sm no-underline ${compact ? 'justify-center px-2' : 'px-3'} ${isActive ? 'bg-white font-semibold text-[var(--brand-green)] shadow-sm' : 'text-white hover:bg-white/10'} `}>
          {compact && <link.icon size={20} aria-hidden="true" className="h-5 w-5 shrink-0" />}<span className={compact ? 'sr-only' : ''}>{link.label}</span>
        </NavLink>)}
      </nav>
      <div className="shrink-0 border-t border-white/20 p-2">
        <button type="button" aria-label="Cerrar sesión" title={compact ? 'Cerrar sesión' : undefined} onClick={event => logoutConfirmation.request(event.currentTarget)}
          className={`flex min-h-11 w-full items-center gap-3 rounded-xl text-sm text-white hover:bg-[var(--brand-wine)] ${compact ? 'justify-center px-2' : 'px-3'}`}>
          {compact && <LogOut size={20} className="shrink-0" />}<span className={compact ? 'sr-only' : ''}>Cerrar sesión</span>
        </button>
      </div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col" inert={!desktop && mobileOpen}>
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
        {!desktop && !mobileOpen ? <button ref={opener} type="button" aria-label="Abrir menú administrativo" aria-controls="administrative-sidebar" aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700"><Menu size={20} /></button>
          : <span className="text-sm font-semibold text-slate-600">Administración</span>}
        <NavLink to="/admin/profile" aria-label="Ver mi perfil administrativo" className="flex min-w-0 items-center gap-3 rounded-xl p-1 text-slate-800 no-underline">
          <div className="min-w-0 text-right"><span className="block max-w-[180px] truncate text-xs sm:max-w-xs sm:text-sm font-semibold">{userEmail || 'Cuenta administrativa'}</span>
            <span className="block text-xs text-slate-500">{role === 'super_admin' ? 'Super administrador' : 'Administrador'}</span></div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100"><User size={18} /></span>
        </NavLink>
      </header>
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  </div></>;
}
