import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect, fixtures as f, headers, data } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
  try {
    database.exec('PRAGMA busy_timeout = 10000');
    const insert = database.prepare(`INSERT INTO notifications
      (id, user_id, type_code, title, body, channel, is_read, action_url, reference_type, reference_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'Detalle del aviso', 'in_app', 1, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
    insert.run(randomUUID(), f.accounts.owner.id, 'investment_received', 'Aporte antiguo',
      '/entrepreneur/campaigns/' + f.campaigns.published, 'investment', randomUUID());
    insert.run(randomUUID(), f.accounts.owner.id, 'campaign_funded', 'Meta antigua',
      '/entrepreneur/campaigns/', 'campaign', f.campaigns.funded);
    insert.run(randomUUID(), f.accounts.owner.id, 'system', 'Aviso sin destino vigente',
      '/ruta-eliminada', null, null);
    insert.run(randomUUID(), f.accounts.owner.id, 'campaign_approved', 'Campaña aprobada pendiente de publicar',
      '/campaign/' + f.campaigns.approved, 'campaign', f.campaigns.approved);
    insert.run(randomUUID(), f.accounts.donor.id, 'investment_confirmed', 'Confirmación antigua',
      '/investor/investments', 'investment', randomUUID());
  } finally { database.close(); }
});

for (const view of ['bell', 'history']) {
  test(`${view}: an unpublished campaign opens its owner's management preview`, async ({ page }) => {
    await page.addInitScript(user => {
      localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'entrepreneur');
    }, f.accounts.owner);
    await page.goto('/notifications');
    if (view === 'bell') await page.locator('#notification-bell-btn').click();
    const region = page.getByRole('region', { name: view === 'bell' ? 'Notificaciones recientes' : 'Centro de notificaciones', exact: true });
    await region.getByText('Campaña aprobada pendiente de publicar', { exact: true }).click();
    await expect(page).toHaveURL(/\/entrepreneur-campaigns$/);
    await expect(page.getByRole('dialog').getByText('QA approved', { exact: true }).first()).toBeVisible();
  });
  for (const [title, campaign] of [['Aporte antiguo', 'published'], ['Meta antigua', 'funded']]) {
    test(`${view}: historical ${campaign} notice opens the referenced campaign`, async ({ page }) => {
      await page.addInitScript(user => {
        localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
        localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'entrepreneur');
      }, f.accounts.owner);
      await page.goto(view === 'bell' ? '/entrepreneur-profile' : '/notifications');
      if (view === 'bell') await page.locator('#notification-bell-btn').click();
      await page.getByText(title, { exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/campaign/${f.campaigns[campaign]}$`));
      await expect(page.getByRole('heading', { name: `QA ${campaign}`, exact: true }).first()).toBeVisible();
    });
  }
  test(`${view}: historical donor confirmation opens contributions`, async ({ page }) => {
    await page.addInitScript(user => {
      localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'investor');
    }, f.accounts.donor);
    await page.goto('/notifications');
    if (view === 'bell') await page.locator('#notification-bell-btn').click();
    const region = page.getByRole('region', { name: view === 'bell' ? 'Notificaciones recientes' : 'Centro de notificaciones', exact: true });
    await region.getByText('Confirmación antigua', { exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\?tab=contributions$/);
    await expect(page.getByRole('heading', { name: 'Seguimiento privado del donador', exact: true })).toBeVisible();
  });
}

test('global count survives empty unread, category and search results and updates after deletion', async ({ page, request }) => {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
  await page.goto('/notifications');
  const all = page.getByRole('button', { name: 'Todas (4)', exact: true });
  await expect(all).toBeVisible();
  await page.getByRole('button', { name: 'No leídas', exact: true }).click();
  await expect(page.getByText('No se encontraron notificaciones', { exact: true })).toBeVisible();
  await expect(all).toBeVisible();
  await page.getByRole('combobox', { name: 'Filtrar por categoría' }).selectOption('kyc');
  await expect(all).toBeVisible();
  await page.getByPlaceholder('Buscar en notificaciones por texto o título...').fill('inexistente');
  await expect(all).toBeVisible();
  await page.getByRole('button', { name: 'Restablecer filtros', exact: true }).click();
  await expect(all).toBeVisible();
  const invalid = page.getByText('Aviso sin destino vigente', { exact: true }).locator('..').locator('..');
  await expect(invalid.getByText('Ver detalles', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Limpiar leídas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Todas (0)', exact: true })).toBeVisible();
  const saved = await data(await request.get('/api/v1/notifications/me?unread=true', { headers: headers('owner') }));
  expect(saved.totalCount).toBe(0);
  expect(saved.total).toBe(0);
});

test('campaign deep links report a failed load and retry without publishing changes', async ({ page, request }) => {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
  let fail = true;
  await page.route(`**/api/v1/entrepreneurs/me/campaigns/${f.campaigns.approved}`, route => fail
    ? route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } }) : route.continue());
  await page.goto('/entrepreneur-campaigns?campaignId=' + f.campaigns.approved);
  const alert = page.getByRole('alert').filter({ hasText: 'campaña del aviso' });
  await expect(alert).toBeVisible();
  await expect(alert).not.toContainText('INTERNAL DETAILS');
  fail = false;
  await alert.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('QA approved', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar vista previa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const campaign = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.approved}`, { headers: headers('owner') }));
  expect(campaign.status).toBe('approved');
});
