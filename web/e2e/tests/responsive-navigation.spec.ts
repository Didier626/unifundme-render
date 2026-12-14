import type { Page } from '@playwright/test';
import { test, expect, fixtures as f } from './fixtures';

async function session(page: Page, account = 'owner', role = 'entrepreneur') {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', 'maria.fernanda.quispe.mamani@emprendimiento.example.test');
    localStorage.setItem('userRole', role);
  }, { user: f.accounts[account], role });
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const width of [320, 390, 768, 1024, 1280, 1440, 1600, 1920]) {
  test(`entrepreneur profile and navigation fit at ${width}px with long profile data`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await session(page);
    await page.route('**/api/v1/entrepreneurs/me/profile', async route => {
      const response = await route.fetch(); const body = await response.json();
      body.data = { ...body.data, firstName: 'María Fernanda', lastName: 'Quispe Mamani',
        displayName: 'MindTechBoliviaEmprendimientoDeImpactoSocial', companyName: 'MindTech Bolivia S.R.L.', city: 'La Paz', country: 'Bolivia' };
      return route.fulfill({ response, json: body });
    });
    await page.goto('/entrepreneur-profile');
    await expect(page.getByRole('heading', { name: 'María Fernanda Quispe Mamani', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar perfil', exact: true })).toBeVisible();
    const filters = page.getByRole('group', { name: 'Filtrar campañas por estado', exact: true });
    await expect(filters.getByRole('button', { name: 'Suspendidas', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const main = page.locator('main');
    expect(await main.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const bounds = await filters.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await filters.getByRole('button', { name: 'Suspendidas', exact: true }).click();
    await expect(filters.getByRole('button', { name: 'Suspendidas', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await filters.getByRole('button', { name: 'Todas', exact: true }).click();
    await expect(page.getByText('QA draft', { exact: true })).toBeVisible();
    const primary = page.getByRole('navigation', { name: 'Navegación principal', exact: true });
    if (width < 1440) {
      await primary.getByRole('button', { name: 'Abrir menú', exact: true }).click();
      const menu = page.getByRole('navigation', { name: 'Menú de navegación', exact: true });
      await expect(menu.getByRole('link', { name: 'Mis campañas', exact: true })).toBeVisible();
      await expect(menu.getByRole('link', { name: /^Mensajes/ }).locator('svg')).toHaveCount(0);
      await expect(menu.getByRole('link', { name: 'Campañas compartidas conmigo', exact: true })).toBeVisible();
      await expect(menu.getByRole('link', { name: 'Invitaciones a equipos', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(primary.getByRole('button', { name: 'Abrir menú', exact: true })).toBeFocused();
    } else {
      const activity = primary.getByRole('button', { name: 'Mi actividad', exact: true });
      await expect(primary.getByRole('link', { name: /^Mensajes/ }).locator('svg')).toHaveCount(0);
      await expect(activity.locator('svg')).toHaveCount(0);
      await activity.click();
      await expect(primary.getByRole('link', { name: 'Campañas compartidas conmigo', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(activity).toBeFocused();
      await expect(activity).toHaveAttribute('aria-expanded', 'false');
    }
    if ([390, 1280, 1920].includes(width)) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: testInfo.outputPath(`profile-${width}.png`) });
      await filters.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`filters-${width}.png`) });
    }
  });
}

for (const account of [
  { name: 'donor', role: 'investor', link: 'Mi panel', path: '/dashboard' },
]) {
  test(`${account.role}: all activity destinations remain accessible from compact and desktop menus`, async ({ page }) => {
    await session(page, account.name, account.role);
    await page.goto('/shared-campaigns');
    for (const width of [1024, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const primary = page.getByRole('navigation', { name: 'Navegación principal', exact: true });
      if (width < 1440) await primary.getByRole('button', { name: 'Abrir menú', exact: true }).click();
      else await primary.getByRole('button', { name: 'Mi actividad', exact: true }).click();
      const navigation = width < 1440 ? page.getByRole('navigation', { name: 'Menú de navegación', exact: true }) : primary;
      await expect(navigation.getByRole('link', { name: account.link, exact: true })).toHaveAttribute('href', account.path);
      await navigation.getByRole('link', { name: 'Campañas guardadas', exact: true }).click();
      await expect(page).toHaveURL(/\/saved-campaigns$/);
      await expect(page.getByRole('heading', { name: 'Campañas guardadas', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}

test('administrative navigation stays inside the panel on mobile and desktop', async ({ page }) => {
  await session(page, 'admin', 'admin');
  await page.goto('/shared-campaigns');
  await expect(page).toHaveURL(/\/admin$/);
  for (const width of [390, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    if (width < 1024) await page.getByRole('button', { name: 'Abrir menú administrativo', exact: true }).click();
    const navigation = page.getByRole('navigation', { name: 'Navegación administrativa', exact: true });
    await expect(navigation.getByRole('link', { name: 'Mi perfil administrativo', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Campañas guardadas', exact: true })).toHaveCount(0);
    await expect(navigation.getByRole('link', { name: 'Invitaciones a equipos', exact: true })).toHaveCount(0);
    await navigation.getByRole('link', { name: 'Mi perfil administrativo', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/profile$/);
    await expect(page.getByRole('heading', { name: 'Mi perfil administrativo', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
