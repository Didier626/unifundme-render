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

for (const state of ['published', 'partially_funded', 'funded']) {
  test(`${state}: closure persists and a failed list refresh can recover without another closure`, async ({ page, request }) => {
    const id = f.campaigns.published;
    if (state !== 'published') {
      await data(await request.post('/api/v1/investors/me/capital/add', { headers: headers(), data: { amount: 1000 } }));
      const payments = state === 'funded' ? [250, 250, 250, 250] : [100];
      for (const amount of payments) {
        await data(await request.post('/api/v1/investments', { headers: headers(), data: { campaignId: id, amount } }), 201);
      }
    }
    if (state === 'partially_funded') {
      await data(await request.patch(`/api/v1/admin/campaigns/${id}/status`, {
        headers: headers('admin'), data: { status: 'suspended' },
      }));
      await data(await request.patch(`/api/v1/admin/campaigns/${id}/status`, {
        headers: headers('admin'), data: { status: 'published' },
      }));
    }
    let closes = 0;
    await page.route(`**/campaigns/${id}/finalize`, route => { closes++; return route.continue(); });
    await page.goto('/entrepreneur-campaigns');
    const title = 'QA published';
    const card = page.locator('article').filter({ has: page.getByText(title, { exact: true }) });
    if (state === 'partially_funded') {
      await card.getByRole('button', { name: 'Vista previa', exact: true }).click();
      const preview = page.getByRole('dialog', { name: title, exact: true });
      await expect(preview.getByRole('button', { name: 'Progreso económico' })).toBeVisible();
      await expect(preview.getByRole('button', { name: /Donadores activos/ })).toBeVisible();
      await preview.getByRole('button', { name: 'Cerrar vista previa', exact: true }).click();
    }
    await card.getByRole('button', { name: 'Finalizar campaña', exact: true }).click();
    let fail = true;
    await page.route('**/entrepreneurs/me/campaigns?**', route => fail
      ? route.fulfill({ status: 500, json: { message: 'Temporary list failure' } }) : route.continue());
    await card.getByRole('button', { name: 'Sí, finalizar', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Los cambios confirmados se conservaron');
    await expect(card.getByRole('button', { name: 'Finalizar campaña', exact: true })).toHaveCount(0);
    const stored = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${id}`, { headers: headers('owner') }));
    expect(stored.status).toBe(state === 'funded' ? 'completed' : 'failed');
    fail = false;
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(closes).toBe(1);
  });
}

test('expired approval can be discarded and returned to draft from both owner screens', async ({ page, request }) => {
  for (const entry of ['/entrepreneur-campaigns', '/entrepreneur-profile']) {
    await page.goto(entry);
    if (entry.endsWith('profile')) await page.getByText('QA expiredApproved', { exact: true }).click();
    const button = page.getByRole('button', { name: 'Devolver a borrador para corregir fecha', exact: true });
    page.once('dialog', dialog => dialog.dismiss());
    await button.click();
    await expect(button).toBeVisible();
  }
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Devolver a borrador para corregir fecha', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'QA expiredApproved', exact: true })).toHaveCount(0);
  const stored = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.expiredApproved}`, { headers: headers('owner') }));
  expect(stored.status).toBe('draft');
});
