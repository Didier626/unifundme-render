import { test, expect, fixtures as f } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route =>
    route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'admin');
    localStorage.setItem('adminAccessLevel', 'admin');
  }, f.accounts.admin);
});

const pages = [
  { path: '/admin/campaigns', api: '/api/v1/admin/campaigns', empty: 'No se encontraron campañas que coincidan con los filtros seleccionados.', refresh: 'Actualizar', search: 'QA draft' },
  { path: '/admin/kyc', api: '/api/v1/admin/kyc/pending', empty: 'No hay solicitudes de verificación KYC pendientes en este momento.', refresh: 'Actualizar lista', search: f.accounts.otherOwner.email },
  { path: '/admin/expenses', api: '/api/v1/admin/financial-movements', empty: 'No se encontraron movimientos registrados con los filtros aplicados.', refresh: 'Actualizar', search: 'QA' },
];

test('campaign search, filter and refresh align without decorative header icons', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/campaigns');
  const title = page.getByRole('heading', { name: 'Gestión de campañas', exact: true });
  const total = page.getByText('Total campañas:', { exact: true }).locator('..');
  const search = page.getByRole('textbox', { name: 'Buscar campañas por título, creador o correo' });
  const filter = page.getByRole('combobox', { name: 'Filtrar campañas por estado' });
  const refresh = page.getByRole('button', { name: 'Actualizar', exact: true });
  await expect(title.locator('svg')).toHaveCount(0);
  await expect(total.locator('svg')).toHaveCount(0);
  await expect(refresh.locator('svg')).toBeVisible();
  const desktop = await Promise.all([search.boundingBox(), filter.boundingBox(), refresh.boundingBox()]);
  for (const box of desktop.slice(1)) {
    expect(box!.y).toBeCloseTo(desktop[0]!.y, 0);
    expect(box!.height).toBe(desktop[0]!.height);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await Promise.all([search.boundingBox(), filter.boundingBox(), refresh.boundingBox()]);
  expect(mobile[1]!.y).toBeGreaterThan(mobile[0]!.y);
  expect(mobile[2]!.y).toBeCloseTo(mobile[1]!.y, 0);
  expect(mobile[2]!.height).toBe(mobile[1]!.height);
});

test('campaign funding amounts use the currency of each row', async ({ page }) => {
  await page.route('**/api/v1/admin/campaigns', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.data = body.data.map((campaign: { id: string }) => campaign.id === f.campaigns.draft
      ? { ...campaign, currency: 'USD' }
      : campaign);
    await route.fulfill({ response, json: body });
  });
  await page.goto('/admin/campaigns');
  const bolivianos = page.getByRole('row', { name: /^QA published/ });
  const dollars = page.getByRole('row', { name: /^QA draft/ });
  await expect(bolivianos.getByText('Bs. 0,00', { exact: true })).toBeVisible();
  await expect(bolivianos.getByText('de Bs. 1.000,00', { exact: true })).toBeVisible();
  await expect(dollars.getByText('USD 0,00', { exact: true })).toBeVisible();
  await expect(dollars.getByText('de USD 1.000,00', { exact: true })).toBeVisible();
});

for (const { path, search, refresh } of [
  { path: '/admin/kyc', search: 'Buscar verificaciones KYC por nombre, correo o empresa', refresh: 'Actualizar lista' },
  { path: '/admin/campaigns/review', search: 'Buscar campañas en revisión por título o emprendedor', refresh: 'Actualizar' },
  { path: '/admin/users', search: 'Buscar usuarios por correo electrónico', refresh: 'Actualizar lista' },
]) {
  test(`${path}: search and refresh align at desktop and mobile widths`, async ({ page }) => {
    await page.goto(path);
    if (path === '/admin/users') {
      await expect(page.getByRole('heading', { name: 'Gestión de usuarios', exact: true }).locator('svg')).toHaveCount(0);
      await expect(page.getByText('Total usuarios:', { exact: true }).locator('..').locator('svg')).toHaveCount(0);
    }
    const input = page.getByRole('textbox', { name: search });
    const action = page.getByRole('button', { name: refresh, exact: true });
    await expect(input).toBeVisible();
    await expect(action).toBeVisible();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const [searchBox, refreshBox] = await Promise.all([input.boundingBox(), action.boundingBox()]);
      expect(refreshBox!.y).toBeCloseTo(searchBox!.y, 0);
      expect(refreshBox!.height).toBe(searchBox!.height);
      expect(refreshBox!.x).toBeGreaterThan(searchBox!.x + searchBox!.width);
    }
  });
}

for (const target of pages) {
  test(`${target.path}: initial failure is explained and retry uses the real server`, async ({ page }) => {
    let fail = true;
    await page.route('**' + target.api + '*', route => {
      if (new URL(route.request().url()).pathname !== target.api || !fail) return route.continue();
      return route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } });
    });
    await page.goto(target.path);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).not.toContainText('INTERNAL DETAILS');
    await expect(page.getByText(target.empty, { exact: true })).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (target.path === '/admin/expenses') await expect(page.getByText(target.empty, { exact: true })).toBeVisible();
    else await expect(page.getByRole('table').getByText(target.search, { exact: true })).toBeVisible();
  });

  test(`${target.path}: refresh failure labels prior data and retry preserves the active filters`, async ({ page }) => {
    let fail = false;
    const requests: string[] = [];
    await page.route('**' + target.api + '*', route => {
      if (new URL(route.request().url()).pathname !== target.api) return route.continue();
      requests.push(route.request().url());
      return fail ? route.fulfill({ status: 500, json: { message: 'Synthetic failure' } }) : route.continue();
    });
    await page.goto(target.path);
    const search = page.getByRole('textbox').first();
    await search.fill(target.search);
    if (target.path === '/admin/campaigns') await page.getByRole('combobox').selectOption('drafts');
    if (target.path === '/admin/expenses') {
      await page.getByRole('combobox').nth(1).selectOption('pending');
      await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(page.getByText(target.empty, { exact: true })).toBeVisible();
    } else await expect(page.getByRole('table').getByText(target.search, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: target.refresh, exact: true })).toBeEnabled();
    fail = true;
    await page.getByRole('button', { name: target.refresh, exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Pueden estar desactualizados');
    await expect(page.getByText(target.empty, { exact: true })).toHaveCount(0);
    if (target.path !== '/admin/expenses') await expect(page.getByRole('table').getByText(target.search, { exact: true })).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(search).toHaveValue(target.search);
    if (target.path === '/admin/campaigns') await expect(page.getByRole('combobox')).toHaveValue('drafts');
    if (target.path === '/admin/expenses') {
      await expect(page.getByRole('combobox').nth(1)).toHaveValue('pending');
      const query = new URL(requests.at(-1)!).searchParams;
      expect(query.get('status')).toBe('pending');
      expect(query.get('q')).toBe(target.search);
      await expect(page.getByText(target.empty, { exact: true })).toBeVisible();
    }
  });
}

test('audit summary has its own error and recovery while the movements query succeeds', async ({ page }) => {
  let fail = true;
  await page.route('**/api/v1/admin/financial-audit/summary', route => fail
    ? route.fulfill({ status: 500, json: { message: 'Synthetic failure' } })
    : route.continue());
  await page.goto('/admin/expenses');
  await expect(page.getByRole('heading', { name: 'Revisión administrativa de gastos', exact: true }).locator('svg')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('No se pudo cargar el resumen de auditoría');
  await expect(page.getByText(pages[2].empty, { exact: true })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Gastos reportados', { exact: true })).toBeVisible();
});
