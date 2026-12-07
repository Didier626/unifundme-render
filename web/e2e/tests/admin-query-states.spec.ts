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
  await expect(page.getByRole('alert')).toContainText('No se pudo cargar el resumen de auditoría');
  await expect(page.getByText(pages[2].empty, { exact: true })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Gastos reportados', { exact: true })).toBeVisible();
});
