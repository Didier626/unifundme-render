import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

test.beforeEach(async ({ page, request, baseURL }) => {
  await data(await invest(request, 10), 201);
  await data(await invest(request, 20), 201);
  const notices = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
  await data(await request.patch(`/api/v1/notifications/${notices.notifications[0].id}/read`, { headers: headers('owner') }));
  await page.route('**/*', route =>
    route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
});

for (const view of ['bell', 'page']) for (const operation of ['read', 'read-all', 'delete', 'clear-read']) {
  test(`${view} ${operation}: error, retained server state and successful retry`, async ({ page, request }) => {
    const initial = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
    const unread = initial.notifications.find((notice: { isRead: boolean }) => !notice.isRead);
    const path = operation === 'read' ? `/api/v1/notifications/${unread.id}/read`
      : operation === 'delete' ? `/api/v1/notifications/${unread.id}`
      : `/api/v1/notifications/${operation}`;
    let fail = true, calls = 0;
    await page.route('**' + path, route => {
      if (route.request().method() === 'GET') return route.continue();
      calls++;
      return fail ? route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } }) : route.continue();
    });
    await page.goto('/notifications');
    // The page and dropdown each show the same server-confirmed notices.
    const bell = page.locator('#notification-bell-btn');
    await expect(bell).toHaveText('1');
    if (view === 'bell') await bell.click();
    const panel = page.getByRole('region', { name: view === 'bell' ? 'Notificaciones recientes' : 'Centro de notificaciones', exact: true });
    if (operation === 'read') {
      await panel.getByText(unread.body, { exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/campaign/${f.campaigns.published}$`));
    } else if (operation === 'delete') {
      const body = panel.getByText(unread.body, { exact: true });
      const row = body.locator('..').locator('..');
      await row.getByTitle('Eliminar notificación', { exact: true }).click();
    } else {
      await panel.getByRole('button', { name: operation === 'read-all'
        ? view === 'bell' ? 'Marcar todas' : 'Marcar todas leídas' : 'Limpiar leídas', exact: true }).click();
    }
    const alert = page.getByRole('alert', { name: 'Error al actualizar notificaciones' });
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText('INTERNAL DETAILS');
    const unchanged = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
    expect(unchanged.unreadCount).toBe(1);
    expect(unchanged.notifications).toHaveLength(2);
    fail = false;
    // The notice clears when retry starts. Wait for the mutation response before checking its result.
    const retried = page.waitForResponse(response =>
      new URL(response.url()).pathname === path && response.request().method() !== 'GET');
    await alert.getByRole('button', { name: 'Reintentar', exact: true }).click();
    expect((await retried).status()).toBe(200);
    await expect(alert).toHaveCount(0);
    expect(calls).toBe(2);
    const saved = await data(await request.get('/api/v1/notifications/me', { headers: headers('owner') }));
    expect(saved.unreadCount).toBe(operation === 'clear-read' ? 1 : 0);
    expect(saved.notifications).toHaveLength(operation === 'delete' || operation === 'clear-read' ? 1 : 2);
    await expect(bell).toHaveText(operation === 'clear-read' ? '1' : '');
  });
}
