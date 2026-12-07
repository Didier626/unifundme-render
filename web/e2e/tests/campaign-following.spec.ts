import { test, expect, fixtures as f, headers, data } from './fixtures';

const path = '/api/v1/users/me/campaign-follows/' + f.campaigns.published;

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

async function signIn(page: import('@playwright/test').Page) {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
}

test('follow choices persist from detail to saved campaigns and stopping retains the saved entry', async ({ page, request }) => {
  await signIn(page);
  await page.goto('/campaign/' + f.campaigns.published);
  const control = page.getByRole('region', { name: 'Seguimiento de campaña' });
  await control.getByRole('button', { name: 'Seguir campaña', exact: true }).click();
  expect((await data(await request.get(path, { headers: headers() }))).following).toBe(false);
  await control.getByRole('checkbox', { name: 'Novedades públicas', exact: true }).uncheck();
  await control.getByRole('button', { name: 'Activar seguimiento', exact: true }).click();
  await expect(control.getByRole('status')).toHaveText('Preferencias de seguimiento guardadas.');
  const preferences = await data(await request.get(path, { headers: headers() }));
  expect(preferences).toMatchObject({ following: true, updates: false, closingReminder: true });
  expect((await data(await request.get('/api/v1/users/me/saved-campaigns', { headers: headers() }))).meta.totalItems).toBe(0);
  await data(await request.put('/api/v1/users/me/saved-campaigns/' + f.campaigns.published, { headers: headers() }));
  await page.goto('/saved-campaigns');
  await control.getByRole('button', { name: 'Configurar seguimiento', exact: true }).click();
  await expect(control.getByRole('checkbox', { name: 'Novedades públicas', exact: true })).not.toBeChecked();
  await expect(control.getByRole('checkbox', { name: 'Recordatorio de cierre', exact: true })).toBeChecked();
  await control.getByRole('button', { name: 'Dejar de seguir', exact: true }).click();
  await expect(control.getByRole('status')).toHaveText('Dejaste de seguir esta campaña.');
  await expect(page.locator('main article')).toHaveCount(1);
  await page.reload();
  await expect(control.getByRole('button', { name: 'Seguir campaña', exact: true })).toBeEnabled();
});

test('a followed public update reaches the existing notification feed once for a donor who also follows', async ({ page, request }) => {
  await data(await request.put(path, { headers: headers(), data: { following: true, updates: true, closingReminder: false } }));
  await data(await request.post('/api/v1/investments', { headers: headers(), data: { campaignId: f.campaigns.published, amount: 20 } }), 201);
  await data(await request.post('/api/v1/entrepreneurs/me/campaigns/' + f.campaigns.published + '/updates', {
    headers: headers('owner'), data: { title: 'Avance seguido desde la web', content: 'Avance público para todas las personas que siguen la campaña.', isPublic: true },
  }), 201);
  const feed = await data(await request.get('/api/v1/notifications?type=campaign_update', { headers: headers() }));
  expect(feed.notifications).toHaveLength(1);
  await signIn(page);
  await page.goto('/notifications');
  await expect(page.getByText(/QA published: Avance seguido desde la web/).first()).toBeVisible();
});

test('query retry and a lost save response preserve choices and prevent duplicate pending requests', async ({ page, request }) => {
  await signIn(page);
  let readFailure = true;
  let writes = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/users/me/campaign-follows/' + f.campaigns.published, async route => {
    if (route.request().method() === 'GET') {
      if (readFailure) return route.fulfill({ status: 500, json: { message: 'Failure' } });
      return route.continue();
    }
    writes++;
    if (writes === 1) {
      await gate;
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });
  await page.goto('/campaign/' + f.campaigns.published);
  const control = page.getByRole('region', { name: 'Seguimiento de campaña' });
  await expect(control.getByRole('alert')).toContainText('No se pudo consultar');
  readFailure = false;
  await control.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await control.getByRole('button', { name: 'Seguir campaña', exact: true }).click();
  await control.getByRole('checkbox', { name: 'Recordatorio de cierre', exact: true }).uncheck();
  await control.getByRole('button', { name: 'Activar seguimiento', exact: true }).click();
  await expect(control.getByRole('button', { name: 'Guardando seguimiento...', exact: true })).toBeDisabled();
  await expect(control.getByRole('button', { name: 'Cerrar preferencias', exact: true })).toBeDisabled();
  expect(writes).toBe(1);
  release();
  await expect(control.getByRole('alert')).toBeVisible();
  await expect(control.getByRole('checkbox', { name: 'Recordatorio de cierre', exact: true })).not.toBeChecked();
  await control.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(control.getByRole('status')).toHaveText('Preferencias de seguimiento guardadas.');
  expect(writes).toBe(2);
  expect(await data(await request.get(path, { headers: headers() }))).toMatchObject({ following: true, updates: true, closingReminder: false });
});

test('signed-out follow returns to the campaign after login and a closed campaign cannot be followed', async ({ page }) => {
  await page.goto('/campaign/' + f.campaigns.published);
  await page.getByRole('button', { name: 'Seguir campaña', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => history.state.usr.from)).toBe('/campaign/' + f.campaigns.published);
  await signIn(page);
  await page.goto('/campaign/' + f.campaigns.completed);
  await expect(page.getByRole('button', { name: 'Seguir campaña', exact: true })).toBeDisabled();
  await expect(page.getByText('El seguimiento está disponible para campañas activas.')).toBeVisible();
});
