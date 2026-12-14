export function administrativeRole(): 'admin' | 'super_admin' | null {
  if (!localStorage.getItem('accessToken')) return null;
  const role = localStorage.getItem('userRole');
  const level = localStorage.getItem('adminAccessLevel');
  return role === 'super_admin' || level === 'super_admin' ? 'super_admin'
    : role === 'admin' || level === 'admin' ? 'admin' : null;
}

export function administrativeDestination(path: string): string | null {
  const role = administrativeRole();
  if (!role) return null;
  if (path === '/profile') return '/admin/profile';
  if (path === '/account-settings') return '/admin/account-settings';
  if (path === '/notifications') return '/admin/notifications';
  if (/^\/chat(?:\/[^/]+)?\/?$/i.test(path)) return `/admin${path}`;
  if (path === '/superadmin') return role === 'super_admin' ? null : '/admin';
  if (path === '/admin' || path.startsWith('/admin/') || ['/login', '/auth/callback', '/forgot-password', '/reset-password', '/verify-email'].includes(path)) return null;
  return role === 'super_admin' ? '/superadmin' : '/admin';
}
