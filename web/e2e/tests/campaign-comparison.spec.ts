import type { Locator } from '@playwright/test';
import { test, expect, fixtures as f, data } from './fixtures';

function campaignColumn(dialog: Locator, name: string) {
  return dialog.getByRole('heading', { name, exact: true, level: 3 }).locator('xpath=ancestor::th[1]');
}

function metric(dialog: Locator, label: string, column = 0) {
  return dialog.getByRole('row').filter({ has: dialog.page().getByRole('rowheader', { name: label, exact: true }) })
    .getByRole('cell').nth(column);
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

test('selection survives pagination, search and filters and can be cleared', async ({ page, request }) => {
  const categories = await data(await request.get('/api/v1/categories'));
  await page.goto('/explore?limit=1&sortBy=title&sortOrder=ASC');
  const selection = page.getByRole('region', { name: 'Campañas seleccionadas para comparar' });
  await expect(selection.getByRole('button', { name: 'Comparar seleccionadas' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Comparar QA expired', exact: true }).check();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Comparar QA funded', exact: true }).check();
  await page.getByRole('button', { name: '3', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Comparar QA published', exact: true }).check();
  await expect(selection).toContainText('3 de 3 campañas seleccionadas');
  await page.getByRole('combobox', { name: 'Buscar campañas', exact: true }).fill('QA published');
  await page.getByRole('combobox', { name: 'Buscar campañas', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Filtrar por sector', exact: true }).click();
  await page.getByRole('region', { name: 'Sectores de campañas', exact: true })
    .getByRole('button', { name: categories[0].displayName, exact: true }).click();
  await expect(selection).toContainText('3 de 3 campañas seleccionadas');
  await selection.getByRole('button', { name: 'Comparar seleccionadas' }).click();
  const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
  await expect(dialog.getByRole('columnheader')).toHaveCount(4);
  await expect(dialog.getByRole('link', { name: 'Ver campaña', exact: true })).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(selection.getByRole('button', { name: 'Comparar seleccionadas' })).toBeFocused();
  await selection.getByRole('button', { name: 'Limpiar selección' }).click();
  await expect(selection.getByRole('button', { name: 'Comparar seleccionadas' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Comparar QA published', exact: true })).not.toBeChecked();
});

test('a fourth campaign is blocked and selected campaigns can be removed', async ({ page, request }) => {
  const campaigns = await Promise.all(['published', 'funded', 'expired', 'completed'].map(name =>
    request.get('/api/v1/campaigns/public/' + f.campaigns[name]).then(response => data(response))));
  await page.route('**/api/v1/campaigns/public?*', route => route.fulfill({ json: { data: {
    data: campaigns, meta: { totalItems: 4, totalPages: 1, currentPage: 1, itemsPerPage: 12, itemCount: 4 },
  } } }));
  await page.goto('/explore');
  for (const name of ['published', 'funded', 'expired']) {
    await page.getByRole('checkbox', { name: 'Comparar QA ' + name, exact: true }).check();
  }
  const fourth = page.getByRole('checkbox', { name: 'Comparar QA completed', exact: true });
  await expect(fourth).toBeDisabled();
  const selection = page.getByRole('region', { name: 'Campañas seleccionadas para comparar' });
  await selection.getByRole('button', { name: 'Quitar QA expired de la comparación' }).click();
  await expect(fourth).toBeEnabled();
  await fourth.check();
  await selection.getByRole('button', { name: 'Comparar seleccionadas' }).click();
  const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
  await dialog.getByRole('button', { name: 'Quitar QA completed de la comparación' }).click();
  await expect(dialog.getByRole('columnheader')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Quitar QA funded de la comparación' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(selection).toContainText('1 de 3 campañas seleccionadas');
});

test('comparison refreshes data on opening and isolates errors, unavailable campaigns and retry', async ({ page }) => {
  let failed = true;
  await page.route('**/api/v1/campaigns/public/' + f.campaigns.funded, route => failed
    ? route.fulfill({ status: 500, json: { message: 'Internal failure' } }) : route.continue());
  await page.goto('/explore');
  await page.getByRole('checkbox', { name: 'Comparar QA published', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Comparar QA funded', exact: true }).check();
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
  const funded = campaignColumn(dialog, 'QA funded');
  const published = campaignColumn(dialog, 'QA published');
  await expect(funded.getByRole('alert')).toContainText('No se pudo cargar');
  await expect(published.getByRole('link', { name: 'Ver campaña' })).toBeVisible();
  failed = false;
  await funded.getByRole('button', { name: 'Reintentar' }).click();
  await expect(funded.getByRole('link', { name: 'Ver campaña' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar comparación' }).click();
  await page.route('**/api/v1/campaigns/public/' + f.campaigns.funded, route => route.fulfill({ status: 404, json: { message: 'Not found' } }));
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  await expect(funded.getByRole('alert')).toContainText('ya no está disponible');
  await expect(funded.getByRole('link', { name: 'Ver campaña' })).toHaveCount(0);
  await published.getByRole('link', { name: 'Ver campaña' }).click();
  await expect(page).toHaveURL(new RegExp('/campaign/' + f.campaigns.published + '$'));
});

for (const width of [390, 1280]) {
  test('comparison presents current figures and available rewards at ' + width + 'px', async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/v1/campaigns/public/' + f.campaigns.published, async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.data = { ...body.data, shortDescription: 'Un proyecto para la comunidad.',
        description: '## Impacto esperado\nContenido completo de la propuesta.' };
      await route.fulfill({ response, json: body });
    });
    await page.route('**/api/v1/campaigns/public/' + f.campaigns.funded, async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.data.currentAmount = 1200;
      await route.fulfill({ response, json: body });
    });
    await page.goto('/explore');
    await page.getByRole('checkbox', { name: 'Comparar QA published', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Comparar QA funded', exact: true }).check();
    await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
    await expect(metric(dialog, 'Meta de recaudación')).toHaveText('1.000 BOB');
    const progress = metric(dialog, 'Recaudación y progreso');
    await expect(progress.getByText('0 BOB', { exact: true })).toBeVisible();
    await expect(progress.getByText('0%', { exact: true })).toBeVisible();
    await expect(progress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    const fundedProgress = metric(dialog, 'Recaudación y progreso', 1).getByRole('progressbar');
    await expect(fundedProgress).toHaveAttribute('aria-valuenow', '100');
    await expect(fundedProgress).toHaveAttribute('aria-valuetext', '120%');
    await expect(metric(dialog, 'Falta para la meta')).toHaveText('1.000 BOB');
    await expect(metric(dialog, 'Falta para la meta', 1)).toHaveText('Meta alcanzada');
    await expect(metric(dialog, 'Donantes')).toHaveText('0');
    await expect(metric(dialog, 'Identidad del emprendedor')).toHaveText('Verificada');
    const rewards = metric(dialog, 'Recompensas disponibles');
    await expect(rewards.getByText('Recompensa QA', { exact: true })).toHaveCount(1);
    await expect(rewards.getByText('Vencida QA', { exact: true })).toHaveCount(0);
    await expect(rewards.getByText('Agotada QA', { exact: true })).toHaveCount(0);
    if (width === 390) {
      const scroll = dialog.getByRole('region', { name: 'Tabla desplazable de comparación' });
      const shift = await scroll.evaluate(node => {
        const label = node.querySelector('tbody th')!;
        const campaign = node.querySelector('tbody td')!;
        const initial = [label.getBoundingClientRect().left, campaign.getBoundingClientRect().left];
        node.scrollLeft = node.scrollWidth;
        return {
          distance: node.scrollLeft,
          label: Math.abs(label.getBoundingClientRect().left - initial[0]),
          campaign: Math.abs(campaign.getBoundingClientRect().left - initial[1]),
        };
      });
      expect(shift.distance).toBeGreaterThan(0);
      expect(shift.label).toBeLessThan(1);
      expect(shift.campaign).toBeGreaterThan(0);
    }
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('comparison.png') });
    const summary = dialog.getByRole('article', { name: 'QA published', exact: true });
    await expect(summary.getByText('Un proyecto para la comunidad.')).toBeVisible();
    await expect(summary.getByText('Contenido completo de la propuesta.')).toBeHidden();
    await summary.getByText('Leer más', { exact: true }).click();
    await expect(summary.getByText('Contenido completo de la propuesta.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cerrar comparación' })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Cerrar comparación' }).click();
  });
}

test('missing data remains explicit and late responses cannot replace a new comparison', async ({ page }) => {
  let release!: () => void;
  let read = 0;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/campaigns/public/' + f.campaigns.published, async route => {
    const response = await route.fetch();
    const body = await response.json();
    read++;
    const late = read === 1;
    if (late) await pending;
    body.data = { ...body.data, title: late ? 'Respuesta anterior' : 'Datos vigentes',
      shortDescription: null, description: '', categoryName: null, endDate: null,
      entrepreneurIdentityVerified: null, rewardTiers: [] };
    await route.fulfill({ response, json: body });
  });
  await page.goto('/explore');
  await page.getByRole('checkbox', { name: 'Comparar QA published', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Comparar QA funded', exact: true }).check();
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
  await expect(campaignColumn(dialog, 'QA published').getByRole('status')).toBeVisible();
  await expect.poll(() => read).toBe(1);
  await dialog.getByRole('button', { name: 'Cerrar comparación' }).click();
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  const current = dialog.getByRole('article', { name: 'Datos vigentes', exact: true });
  await expect(current.getByText('Sin objetivo informado')).toBeVisible();
  await expect(metric(dialog, 'Categoría')).toHaveText('Sin categoría informada');
  await expect(metric(dialog, 'Fecha de cierre')).toHaveText('Sin fecha de cierre');
  await expect(metric(dialog, 'Identidad del emprendedor')).toHaveText('Sin información de verificación');
  release();
  await expect(dialog.getByText('Respuesta anterior', { exact: true })).toHaveCount(0);
  await expect(campaignColumn(dialog, 'Datos vigentes').getByRole('link', { name: 'Ver campaña' })).toHaveCount(1);
});
