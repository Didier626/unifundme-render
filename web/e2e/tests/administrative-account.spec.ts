import { test, expect, fixtures as f, headers, data } from './fixtures';

for (const account of ['admin', 'superadmin'] as const) {
  test(`${account}: password login preserves the administrative role and opens its own panel`, async ({ page, baseURL }) => {
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(f.accounts[account].email);
    await page.locator('input[type="password"]').fill('Password123');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(new RegExp(account === 'admin' ? '/admin$' : '/superadmin$'));
    expect(await page.evaluate(() => localStorage.getItem('userRole'))).toBe(account === 'admin' ? 'admin' : 'super_admin');
    await page.getByRole('link', { name: 'Ver mi perfil administrativo', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mi perfil administrativo', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Admin Prueba', exact: true })).toBeVisible();
    await expect(page.getByRole('form', { name: 'Editar perfil administrativo', exact: true })).toHaveCount(0);
  });

  for (const width of [390, 1440]) {
    test(`${account} at ${width}px: profile, save recovery, settings and sidebar stay administrative`, async ({ page, request, baseURL }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
      await page.addInitScript(({ user, role }) => {
        localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
        localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', role);
        localStorage.setItem('adminAccessLevel', role);
      }, { user: f.accounts[account], role: account === 'admin' ? 'admin' : 'super_admin' });
      await page.goto(account === 'admin' ? '/admin' : '/superadmin');
      if (width < 1024) {
        const opener = page.getByRole('button', { name: 'Abrir menú administrativo', exact: true });
        await opener.click();
        const close = page.getByRole('button', { name: 'Cerrar menú administrativo', exact: true });
        await expect(close).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('mobile-administration-menu.png') });
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(opener).toBeFocused();
      } else {
        await expect(page.getByRole('button', { name: 'Abrir menú administrativo', exact: true })).toHaveCount(0);
        await page.getByRole('button', { name: 'Minimizar menú administrativo', exact: true }).click();
        const nav = page.getByRole('navigation', { name: 'Navegación administrativa', exact: true });
        for (const icon of await nav.locator('svg').all()) expect((await icon.boundingBox())!.width).toBeGreaterThanOrEqual(18);
        await page.screenshot({ path: testInfo.outputPath('compact-administration.png') });
        await nav.getByRole('link', { name: 'Mi perfil administrativo', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Ampliar menú administrativo', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Ampliar menú administrativo', exact: true }).click();
      }
      await page.getByRole('link', { name: 'Ver mi perfil administrativo', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Admin Prueba', exact: true })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Navegación principal', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Editar perfil administrativo', exact: true }).click();
      const form = page.getByRole('form', { name: 'Editar perfil administrativo', exact: true });
      await expect(form.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue('Admin');
      await page.screenshot({ path: testInfo.outputPath('administrative-profile-edit.png') });
      await form.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Nombre actualizado');
      let fail = true;
      await page.route('**/api/v1/admin/me/profile', route => route.request().method() === 'PUT' && fail
        ? route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } }) : route.continue());
      await form.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(form.getByRole('alert')).toBeVisible();
      await expect(form.getByRole('alert')).not.toContainText('INTERNAL DETAILS');
      await expect(form.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue('Nombre actualizado');
      fail = false;
      await form.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Nombre actualizado Prueba', exact: true })).toBeVisible();
      const saved = await data(await request.get('/api/v1/admin/me/profile', { headers: headers(account) }));
      expect(saved.firstName).toBe('Nombre actualizado');
      expect(saved.accessLevel).toBe(account === 'admin' ? 'admin' : 'super_admin');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Nombre actualizado Prueba', exact: true })).toBeVisible();
      await expect(page.getByRole('form')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('administrative-profile.png') });
      await page.getByRole('main').getByRole('link', { name: 'Configuración de cuenta', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/account-settings$/);
      await expect(page.getByRole('link', { name: 'Perfil administrativo', exact: true })).toBeVisible();
      await expect(page.getByText('Perfil de donador', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('navigation', { name: 'Navegación principal', exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Explorar', exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'DonaTok', exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }

  test(`${account}: old participant URLs redirect without requesting donor data or creating profiles`, async ({ page, request, baseURL }) => {
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    // Reproduce older sessions whose generic role was incorrectly left as investor.
    await page.addInitScript(({ user, level }) => {
      localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'investor'); localStorage.setItem('adminAccessLevel', level);
    }, { user: f.accounts[account], level: account === 'admin' ? 'admin' : 'super_admin' });
    const consumerRequests: string[] = [];
    page.on('request', request => { if (/\/api\/v1\/(?:investors\/me|users\/me\/(?:campaign-invitations|shared-campaigns|saved-campaigns))/.test(request.url())) consumerRequests.push(request.url()); });
    for (const path of ['/profile', '/account-settings', '/dashboard', '/campaign-invitations', '/shared-campaigns', '/explore', '/donatok']) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path === '/profile' ? '/admin/profile$' : path === '/account-settings' ? '/admin/account-settings$' : account === 'admin' ? '/admin$' : '/superadmin$'));
    }
    expect(consumerRequests).toEqual([]);
    expect((await request.get('/api/v1/investors/me/profile', { headers: headers(account) })).status()).toBe(403);
    const invite = await request.post(`/api/v1/campaigns/${f.campaigns.draft}/team/invitations`, {
      headers: headers('owner'), data: { email: f.accounts[account].email, requestId: crypto.randomUUID() },
    });
    expect(invite.status()).toBe(422);
  });
}
