import { test, expect, fixtures as f, headers, data } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
});

for (const status of [0, 500]) {
  test(`older history ${status}: retains messages, blocks duplicates and recovers persisted history`, async ({ page, request }) => {
    const chat = await data(await request.post('/api/v1/chat/conversations', {
      headers: headers('owner'), data: { otherUserId: f.accounts.donor.id },
    }), 201);
    const path = `/api/v1/chat/conversations/${chat.id}/messages`;
    for (let index = 1; index <= 60; index++) {
      await data(await request.post(path, { headers: headers(), data: { content: `Historial guardado ${String(index).padStart(3, '0')}` } }), 201);
    }
    const stored = await data(await request.get(path, { headers: headers('owner'), params: { limit: 100 } }));
    const expected = stored.map((message: { content: string }) => message.content);
    let fail = true;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const cursors: string[] = [];
    await page.route('**' + path + '*', async route => {
      const cursor = new URL(route.request().url()).searchParams.get('beforeId');
      if (route.request().method() !== 'GET' || !cursor) return route.continue();
      cursors.push(cursor);
      if (fail) return status ? route.fulfill({ status, json: { message: 'INTERNAL DETAILS' } }) : route.abort('connectionrefused');
      await gate;
      return route.continue();
    });
    await page.goto('/chat/' + chat.id);
    const log = page.getByRole('log', { name: 'Historial de la conversación' });
    await expect(log.getByText(expected.at(-1), { exact: true })).toBeVisible();
    await expect(log.locator('.whitespace-pre-wrap')).toHaveCount(50);
    await log.getByRole('button', { name: 'Ver mensajes anteriores', exact: true }).click();
    const error = log.getByRole('alert');
    await expect(error).toContainText('No se pudieron cargar los mensajes anteriores');
    await expect(error).not.toContainText('INTERNAL DETAILS');
    await expect(log.locator('.whitespace-pre-wrap')).toHaveCount(50);
    await log.evaluate(node => { node.scrollTop = 25; node.dispatchEvent(new Event('scroll')); });
    expect(cursors).toHaveLength(1);
    fail = false;
    await error.getByRole('button', { name: 'Reintentar mensajes anteriores', exact: true })
      .evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    try {
      await expect(log.getByRole('button', { name: 'Cargando...', exact: true })).toBeDisabled();
      await expect.poll(() => cursors.length).toBe(2);
      expect(cursors[1]).toBe(cursors[0]);
    } finally { release(); }
    await expect(log.locator('.whitespace-pre-wrap')).toHaveCount(60);
    await expect(log.getByRole('alert')).toHaveCount(0);
    await expect(log.getByRole('button', { name: 'Ver mensajes anteriores', exact: true })).toHaveCount(0);
    expect(await log.locator('.whitespace-pre-wrap').allTextContents()).toEqual(expected);
    await expect.poll(() => log.evaluate(node => node.scrollTop)).toBeGreaterThan(25);
  });
}
