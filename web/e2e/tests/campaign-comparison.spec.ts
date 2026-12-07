import { test, expect, fixtures as f, data } from './fixtures';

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
  await expect(dialog.getByRole('article')).toHaveCount(3);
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
  await expect(dialog.getByRole('article')).toHaveCount(2);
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
  const funded = dialog.getByRole('article', { name: 'QA funded', exact: true });
  const published = dialog.getByRole('article', { name: 'QA published', exact: true });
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
    await page.goto('/explore');
    await page.getByRole('checkbox', { name: 'Comparar QA published', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Comparar QA funded', exact: true }).check();
    await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Comparar campañas', exact: true });
    const published = dialog.getByRole('article', { name: 'QA published', exact: true });
    await expect(published.getByText('1.000 BOB', { exact: true })).toBeVisible();
    await expect(published.getByText('0 BOB', { exact: true })).toBeVisible();
    await expect(published.getByText('0%', { exact: true })).toBeVisible();
    await expect(published.getByText('Verificada', { exact: true })).toBeVisible();
    await expect(published.getByText('Recompensa QA', { exact: true })).toHaveCount(1);
    await expect(published.getByText('Vencida QA', { exact: true })).toHaveCount(0);
    await expect(published.getByText('Agotada QA', { exact: true })).toHaveCount(0);
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('comparison.png') });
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
  await expect(dialog.getByRole('article', { name: 'QA published', exact: true }).getByRole('status')).toBeVisible();
  await expect.poll(() => read).toBe(1);
  await dialog.getByRole('button', { name: 'Cerrar comparación' }).click();
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  const current = dialog.getByRole('article', { name: 'Datos vigentes', exact: true });
  await expect(current.getByText('Sin objetivo informado')).toBeVisible();
  await expect(current.getByText('Sin categoría informada')).toBeVisible();
  await expect(current.getByText('Sin fecha de cierre')).toBeVisible();
  await expect(current.getByText('Sin información de verificación')).toBeVisible();
  release();
  await expect(dialog.getByText('Respuesta anterior', { exact: true })).toHaveCount(0);
  await expect(current.getByRole('link', { name: 'Ver campaña' })).toHaveCount(1);
});
