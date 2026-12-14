import { test, expect, fixtures, headers, data } from './fixtures';

for (const role of ['owner', 'admin'] as const) {
  test(`${role} keeps a separate draft per conversation and clears it after a successful retry`, async ({ page, request, baseURL }) => {
    const account = fixtures.accounts[role];
    const chatPath = role === 'admin' ? '/admin/chat' : '/chat';
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    await page.addInitScript(({ account, userRole }) => {
      localStorage.setItem('accessToken', account.token);
      localStorage.setItem('userId', account.id);
      localStorage.setItem('userEmail', account.email);
      localStorage.setItem('userRole', userRole);
    }, { account, userRole: role === 'admin' ? 'admin' : 'entrepreneur' });

    const createChat = async (recipient: 'donor' | 'otherDonor', message: string) => {
      const chat = await data(await request.post('/api/v1/chat/conversations', {
        headers: headers(role), data: { otherUserId: fixtures.accounts[recipient].id },
      }), 201);
      await data(await request.post(`/api/v1/chat/conversations/${chat.id}/messages`, {
        headers: headers(recipient), data: { content: message },
      }), 201);
      return chat.id;
    };
    const firstId = await createChat('donor', 'Primera conversación');
    const secondId = await createChat('otherDonor', 'Segunda conversación');
    const composer = page.getByPlaceholder(/Escríbele/);
    const send = page.getByRole('button', { name: 'Enviar mensaje', exact: true });
    const firstDraft = 'Borrador para la primera conversación';
    const secondDraft = 'Borrador para la segunda conversación';
    const messagesPath = `/api/v1/chat/conversations/${firstId}/messages`;
    let rejectSend = true;
    let releaseSend!: () => void;
    const sendGate = new Promise<void>(resolve => { releaseSend = resolve; });
    await page.route(`**${messagesPath}*`, async route => {
      if (route.request().method() === 'POST') {
        if (rejectSend) return route.fulfill({ status: 500 });
        await sendGate;
      }
      return route.continue();
    });

    await page.goto(`${chatPath}/${firstId}`);
    await composer.fill(firstDraft);
    await page.getByRole('button', { name: /Segunda conversación/ }).click();
    await expect(page).toHaveURL(new RegExp(`${chatPath}/${secondId}$`));
    await expect(composer).toHaveValue('');
    await composer.fill(secondDraft);

    await page.getByRole('button', { name: /Primera conversación/ }).click();
    await expect(composer).toHaveValue(firstDraft);
    await page.reload();
    await expect(composer).toHaveValue(firstDraft);
    await send.click();
    await expect(page.getByRole('alert')).toContainText('No se pudo enviar el mensaje');
    await expect(composer).toHaveValue(firstDraft);

    rejectSend = false;
    const sent = page.waitForResponse(response => response.url().endsWith(messagesPath) && response.request().method() === 'POST');
    try {
      await send.click();
      await expect(send).toBeDisabled();
      await page.getByRole('button', { name: /Segunda conversación/ }).click();
      await expect(composer).toHaveValue(secondDraft);
    } finally {
      releaseSend();
    }
    expect((await sent).status()).toBe(201);
    await page.getByRole('button', { name: /Primera conversación|Borrador para la primera conversación/ }).click();
    await expect(page.getByRole('log').getByText(firstDraft, { exact: true })).toBeVisible();
    await expect(composer).toHaveValue('');
  });
}
