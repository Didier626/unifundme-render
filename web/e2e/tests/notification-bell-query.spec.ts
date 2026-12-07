import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

test.beforeEach(async ({ page, request, baseURL }) => {
  await data(await invest(request, 10), 201);
  await data(await invest(request, 20), 201);
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
});

for (const status of [0, 500]) test(`initial query ${status}: visible error and retry recover stored notifications without claiming an empty list`, async ({ page, request }) => {
  let fail = true;
  await page.route('**/api/v1/notifications/me*', route => fail
    ? status ? route.fulfill({ status, json: { message: 'INTERNAL DETAILS' } }) : route.abort('connectionrefused')
    : route.continue());
  const stored = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
  await page.goto('/entrepreneur-profile');
  await page.locator('#notification-bell-btn').click();
  const panel = page.getByRole('region', { name: 'Notificaciones recientes', exact: true });
  const alert = panel.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).not.toContainText('INTERNAL DETAILS');
  await expect(panel.getByText('Sin notificaciones', { exact: true })).toHaveCount(0);
  await expect(panel.getByText('Al día', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'No leídas', exact: true })).toBeVisible();
  await alert.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(alert.getByRole('button', { name: 'Reintentar', exact: true })).toBeEnabled();
  fail = false;
  await alert.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(alert).toHaveCount(0);
  for (const notice of stored.notifications) await expect(panel.getByText(notice.body, { exact: true })).toBeVisible();
  await expect(page.locator('#notification-bell-btn')).toHaveText(String(stored.unreadCount));
});

test('failed periodic refresh keeps confirmed notices and count, and a pending retry blocks duplicates before recovery', async ({ page, request }) => {
  await page.clock.install();
  let fail = false;
  let hold = false;
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/notifications/me*', async route => {
    calls++;
    if (fail) return route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } });
    if (hold) await gate;
    return route.continue();
  });
  const stored = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
  await page.goto('/entrepreneur-profile');
  const bell = page.locator('#notification-bell-btn');
  await expect(bell).toHaveText(String(stored.unreadCount));
  await bell.click();
  const panel = page.getByRole('region', { name: 'Notificaciones recientes', exact: true });
  fail = true;
  await page.clock.fastForward(15000);
  const alert = panel.getByRole('alert');
  await expect(alert).toContainText('Pueden estar desactualizados');
  for (const notice of stored.notifications) await expect(panel.getByText(notice.body, { exact: true })).toBeVisible();
  await expect(bell).toHaveText(String(stored.unreadCount));
  await data(await invest(request, 30), 201);
  fail = false; hold = true;
  const before = calls;
  try {
    await alert.getByRole('button', { name: 'Reintentar', exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect.poll(() => calls).toBe(before + 1);
    await expect(alert.getByRole('button', { name: 'Reintentar', exact: true })).toBeDisabled();
  } finally { release(); }
  await expect(alert).toHaveCount(0);
  const updated = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
  await expect(bell).toHaveText(String(updated.unreadCount));
  for (const notice of updated.notifications) await expect(panel.getByText(notice.body, { exact: true })).toBeVisible();
});
