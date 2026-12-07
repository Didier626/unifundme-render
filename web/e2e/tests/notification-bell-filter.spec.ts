import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

test.beforeEach(async ({ page, request, baseURL }) => {
  for (let amount = 10; amount <= 30; amount++) await data(await invest(request, amount), 201);
  const stored = await data(await request.get('/api/v1/notifications/me', {
    headers: headers('owner'), params: { limit: 100 },
  }));
  expect(stored.notifications).toHaveLength(21);
  for (const notice of stored.notifications.slice(0, 20)) {
    await data(await request.patch(`/api/v1/notifications/${notice.id}/read`, { headers: headers('owner') }));
  }
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
});

test('bell retrieves a pending notice beyond the twenty recent read notices and reading it updates the server and count', async ({ page, request }) => {
  const pending = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner'), params: { unread: true } }));
  expect(pending.notifications).toHaveLength(1);
  const notice = pending.notifications[0];
  await page.goto('/entrepreneur-profile');
  const bell = page.locator('#notification-bell-btn');
  await expect(bell).toHaveText('1');
  await bell.click();
  const panel = page.getByRole('region', { name: 'Notificaciones recientes', exact: true });
  await expect(panel.getByText(notice.body, { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'No leídas (1)', exact: true }).click();
  await expect(panel.getByText(notice.body, { exact: true })).toBeVisible();
  await expect(panel.getByText('No tienes notificaciones pendientes', { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Todas', exact: true }).click();
  await expect(panel.getByText(notice.body, { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'No leídas (1)', exact: true }).click();
  await panel.getByText(notice.body, { exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/campaign/${f.campaigns.published}$`));
  await expect(bell).toHaveText('');
  const saved = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner'), params: { unread: true } }));
  expect(saved.unreadCount).toBe(0);
  expect(saved.notifications).toHaveLength(0);
});

test('a delayed unread response cannot replace the all filter', async ({ page, request }) => {
  const all = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
  const pending = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner'), params: { unread: true } }));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let intercepted!: () => void;
  const started = new Promise<void>(resolve => { intercepted = resolve; });
  await page.route('**/api/v1/notifications/me?*', async route => {
    if (new URL(route.request().url()).searchParams.get('unread') !== 'true') return route.continue();
    const response = await route.fetch();
    intercepted();
    await gate;
    await route.fulfill({ response });
  });
  await page.goto('/entrepreneur-profile');
  await expect(page.locator('#notification-bell-btn')).toHaveText('1');
  await page.locator('#notification-bell-btn').click();
  const panel = page.getByRole('region', { name: 'Notificaciones recientes', exact: true });
  const lateResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/v1/notifications/me' && url.searchParams.get('unread') === 'true';
  });
  try {
    await panel.getByRole('button', { name: 'No leídas (1)', exact: true }).click();
    await started;
    await expect(panel.getByRole('status')).toHaveText('Cargando notificaciones...');
    await panel.getByRole('button', { name: 'Todas', exact: true }).click();
    await expect(panel.getByText(all.notifications[0].body, { exact: true })).toBeVisible();
  } finally { release(); }
  await (await lateResponse).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(panel.getByText(pending.notifications[0].body, { exact: true })).toHaveCount(0);
  await expect(panel.getByText(all.notifications[0].body, { exact: true })).toBeVisible();
});
