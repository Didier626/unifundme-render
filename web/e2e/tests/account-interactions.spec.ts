import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';

const roles = { owner: 'entrepreneur', donor: 'investor', admin: 'admin', superadmin: 'super_admin' };
type Account = keyof typeof roles;
async function signIn(page: Page, account: Account, path: string) {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', role);
    if (role === 'admin' || role === 'super_admin') localStorage.setItem('adminAccessLevel', role);
  }, { user: f.accounts[account], role: roles[account] });
  await page.goto(path);
}
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const width of [390, 1440]) for (const account of Object.keys(roles) as Account[]) {
  test(`${account} ${width}px: logout requires confirmation, cancellation preserves the session and confirmation revokes it`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const administrative = account === 'admin' || account === 'superadmin';
    await signIn(page, account, administrative ? '/admin/account-settings' : '/account-settings');
    await expect(page.getByRole('heading', { name: 'Configuración de cuenta', exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: /Cerrar sesión/ })).toHaveCount(0);
    let logoutRequests = 0;
    page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/auth/logout') logoutRequests++; });
    const openMenu = async () => {
      if (administrative && width < 1024) await page.getByRole('button', { name: 'Abrir menú administrativo', exact: true }).click();
      if (!administrative && width < 1440) await page.getByRole('button', { name: 'Abrir menú', exact: true }).click();
    };
    await openMenu();
    const trigger = page.getByRole('button', { name: !administrative && width >= 1440 ? 'Salir' : 'Cerrar sesión', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '¿Cerrar sesión?', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Sí, cerrar sesión', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(logoutRequests).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBe(f.accounts[account].token);
    if (!administrative && width < 1440) {
      await expect(page.getByRole('button', { name: 'Abrir menú', exact: true })).toBeFocused();
      await openMenu();
    } else await expect(trigger).toBeFocused();
    await trigger.click();
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(logoutRequests).toBe(0);
    if (!administrative && width < 1440) await openMenu();
    await trigger.click();
    await page.screenshot({ path: testInfo.outputPath('logout-confirmation.png') });
    await dialog.getByRole('button', { name: 'Sí, cerrar sesión', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(logoutRequests).toBe(1);
    expect(await page.evaluate(() => ['accessToken', 'userId', 'userEmail', 'userRole', 'adminAccessLevel'].map(key => localStorage.getItem(key)))).toEqual([null, null, null, null, null]);
    expect((await request.get('/api/v1/auth/me', { headers: headers(account) })).status()).toBe(401);
    expect(await page.evaluate(() => document.getElementById('root')!.inert)).toBe(false);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  });
}

test('logout blocks duplicate confirmation while pending and clears local credentials on connection failure', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'donor', '/account-settings');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  await page.route('**/api/v1/auth/logout', async route => { calls++; await held; await route.abort('connectionfailed'); });
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '¿Cerrar sesión?', exact: true });
  await dialog.getByRole('button', { name: 'Sí, cerrar sesión', exact: true }).dblclick();
  await expect(dialog.getByRole('button', { name: 'Cerrando sesión...', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(calls).toBe(1);
  release();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeNull();
});

for (const width of [390, 1440]) {
  test(`${width}px: status history separates actions, reasons and pagination`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const identity = await data(await request.get(`/api/v1/admin/users`, { headers: headers('superadmin') }));
    const user = identity.find((user: { id: string }) => user.id === f.accounts.donor.id);
    await data(await request.patch(`/api/v1/admin/users/${user.id}/status`, { headers: headers('superadmin'), data: { isActive: false, reason: 'Suspensión de prueba para revisar el historial', expectedVersion: user.status_version } }));
    await data(await request.patch(`/api/v1/admin/users/${user.id}/status`, { headers: headers('superadmin'), data: { isActive: true, reason: 'Revisión completada: cuenta reactivada', expectedVersion: user.status_version + 1 } }));
    await signIn(page, 'superadmin', '/admin/users');
    const row = page.getByRole('row').filter({ has: page.getByText(f.accounts.donor.email, { exact: true }) });
    await row.locator('button[title="Ver historial de estado"]').click();
    const dialog = page.getByRole('dialog', { name: 'Historial de estado', exact: true });
    await expect(dialog.getByText('Reactivación', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Suspensión', { exact: true })).toBeVisible();
    await expect(dialog.locator('dt').filter({ hasText: 'Responsable' })).toHaveCount(2);
    await expect(dialog.locator('dd').filter({ hasText: 'Revisión completada' })).toBeVisible();
    const navigation = dialog.getByRole('navigation', { name: 'Páginas del historial de estado', exact: true });
    await expect(navigation).toContainText('Página 1 de 1');
    for (const label of ['Anterior', 'Siguiente']) await expect(navigation.getByRole('button', { name: label, exact: true })).toBeDisabled();
    expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(width - 32);
    await expect(dialog.getByRole('button', { name: 'Cerrar historial', exact: true })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('status-history.png') });
    await dialog.getByRole('button', { name: 'Cerrar historial', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });

  test(`${width}px: verification controls have spacing and administrative guidance; refresh cannot verify an unopened link`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
    try { database.prepare('UPDATE users SET email_verified = 0 WHERE id = ?').run(f.accounts.superadmin.id); } finally { database.close(); }
    await signIn(page, 'superadmin', '/admin/account-settings');
    await expect(page.getByRole('heading', { name: 'Configuración de cuenta', exact: true }).locator('..').locator('svg')).toHaveCount(0);
    const send = page.getByRole('button', { name: 'Enviar verificación', exact: true });
    const refresh = page.getByRole('button', { name: 'Ya confirmé mi correo: actualizar estado', exact: true });
    await expect(send).toBeVisible();
    await expect(page.getByText('Verifica el correo asociado a tu cuenta administrativa.', { exact: false })).toBeVisible();
    await expect(page.getByText('Verifica tu correo para realizar aportes', { exact: false })).toHaveCount(0);
    const a = (await send.boundingBox())!, b = (await refresh.boundingBox())!;
    expect(b.x >= a.x + a.width + 11 || b.y >= a.y + a.height + 11).toBe(true);
    await refresh.click();
    await expect(refresh).toBeEnabled();
    await expect(page.getByText('Sin verificar', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('verification-controls.png') });
  });
}
