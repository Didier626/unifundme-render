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

test('grid actions show labels and the compact list keeps the same actions in a disclosure', async ({ page }) => {
  await page.goto('/entrepreneur-campaigns');
  const title = 'QA published';
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const actions = ['Vista previa', 'Publicar novedad', 'Compartir campaña', 'Finalizar campaña'];
  const announcement = card.getByRole('button', { name: 'Publicar novedad', exact: true });
  const tooltip = card.getByText('Publicar novedad', { exact: true });
  const menu = card.getByRole('button', { name: `Acciones de ${title}` });
  const listView = page.getByRole('button', { name: 'Vista de lista' });

  await expect(menu).toHaveCount(0);
  await expect(announcement).toBeVisible();
  await expect(announcement.locator('svg')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanzar campaña', exact: true }).locator('svg')).toHaveCount(0);
  await expect(tooltip).toBeHidden();
  await announcement.hover();
  await expect(tooltip).toBeVisible();
  await listView.hover();
  await announcement.focus();
  await expect(tooltip).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await listView.click();
  await expect(listView).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByText('Donantes', { exact: true })).toHaveCount(0);
  await expect(announcement).toBeHidden();
  await menu.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  for (const label of actions) {
    const action = card.getByRole('button', { name: label, exact: true });
    await expect(action).toBeVisible();
    await expect(action.locator('svg')).toHaveCount(0);
  }
  await menu.press('Tab');
  await expect(card.getByRole('button', { name: 'Vista previa', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(announcement).toBeHidden();

  await menu.click();
  await card.getByRole('button', { name: 'Finalizar campaña', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Sí, finalizar', exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await menu.click();
  await announcement.click();
  await expect(page.getByRole('dialog', { name: 'Publicar novedad', exact: true })).toBeVisible();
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
