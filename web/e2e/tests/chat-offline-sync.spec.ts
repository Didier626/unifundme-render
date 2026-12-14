import { test, expect, fixtures, data, headers } from './fixtures';

test('an open chat receives persisted messages and updates unread counts without WebSockets', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.addInitScript(owner => {
    localStorage.setItem('accessToken', owner.token);
    localStorage.setItem('userId', owner.id);
    localStorage.setItem('userEmail', owner.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, fixtures.accounts.owner);

  const openChat = async (from: 'donor' | 'otherDonor') => data(await request.post('/api/v1/chat/conversations', {
    headers: headers(from), data: { otherUserId: fixtures.accounts.owner.id },
  }), 201);
  const send = async (id: string, from: 'donor' | 'otherDonor', content: string) => data(await request.post(`/api/v1/chat/conversations/${id}/messages`, {
    headers: headers(from), data: { content },
  }), 201);

  const active = await openChat('donor');
  await send(active.id, 'donor', 'Mensaje anterior');
  await page.goto(`/chat/${active.id}`);
  const log = page.getByRole('log', { name: 'Historial de la conversación' });
  await expect(log.getByText('Mensaje anterior', { exact: true })).toBeVisible();
  await page.getByPlaceholder(/Escríbele/).fill('Borrador mientras llegan mensajes');

  const other = await openChat('otherDonor');
  await send(other.id, 'otherDonor', 'Pendiente en otra conversación');
  await send(active.id, 'donor', 'Primero sin WebSocket');
  await send(active.id, 'donor', 'Segundo sin WebSocket');

  await expect(log.locator('.whitespace-pre-wrap')).toHaveText([
    'Mensaje anterior', 'Primero sin WebSocket', 'Segundo sin WebSocket',
  ], { timeout: 10000 });
  await expect(page.getByPlaceholder(/Escríbele/)).toHaveValue('Borrador mientras llegan mensajes');
  await expect(page.getByRole('button', { name: /Pendiente en otra conversación/ })).toBeVisible();
  await expect.poll(async () => {
    const conversations = await data(await request.get('/api/v1/chat/conversations', { headers: headers('owner') }));
    return Object.fromEntries(conversations.map(({ id, unreadCount }) => [id, unreadCount]));
  }).toEqual({ [active.id]: 0, [other.id]: 1 });
  await expect(page.getByRole('link', { name: /^Mensajes\s*1$/ })).toBeVisible();
});
