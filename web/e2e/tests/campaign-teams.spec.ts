import type { Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';
import { randomUUID } from 'node:crypto';

const base = '/api/v1/campaigns/' + f.campaigns.draft + '/team';
const inbox = '/api/v1/users/me/campaign-invitations';

async function login(page: Page, account: 'owner' | 'donor') {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', role);
  }, { user: f.accounts[account], role: account === 'owner' ? 'entrepreneur' : 'investor' });
}

async function openTeam(page: Page, entry: string) {
  await page.goto(entry);
  if (entry === '/entrepreneur-profile') await page.getByText('QA draft', { exact: true }).click();
  else await page.locator('article').filter({ has: page.getByText('QA draft', { exact: true }) })
    .getByRole('button', { name: 'Vista previa', exact: true }).click();
  await page.getByRole('dialog', { name: 'QA draft', exact: true }).getByRole('button', { name: 'Equipo', exact: true }).click();
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const entry of ['/entrepreneur-campaigns', '/entrepreneur-profile']) {
  test(entry + ': invite, accept, consult and revoke through real team screens', async ({ page, browser, request, baseURL }) => {
    await login(page, 'owner');
    await openTeam(page, entry);
    const team = page.getByRole('region', { name: 'Equipo de campaña', exact: true });
    await team.getByRole('textbox', { name: 'Correo de la cuenta registrada' }).fill(f.accounts.donor.email);
    await team.getByRole('button', { name: 'Enviar invitación', exact: true }).click();
    await expect(team.getByRole('status')).toContainText('Invitación enviada.');
    await expect(team.getByRole('region', { name: 'Invitaciones del equipo', exact: true }).getByText('Pendiente', { exact: true })).toBeVisible();
    await team.getByRole('button', { name: 'Reenviar invitación', exact: true }).click();
    await expect(team.getByRole('region', { name: 'Invitaciones del equipo', exact: true }).getByText('Cancelada', { exact: true })).toBeVisible();
    await expect(team.getByRole('region', { name: 'Invitaciones del equipo', exact: true }).getByText('Pendiente', { exact: true })).toHaveCount(1);
    const context = await browser.newContext();
    try {
      const recipient = await context.newPage();
      await recipient.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
      await login(recipient, 'donor');
      await recipient.goto(baseURL! + '/campaign-invitations');
      await recipient.getByRole('button', { name: 'Aceptar invitación', exact: true }).click();
      await recipient.getByRole('link', { name: 'Abrir área de colaboración', exact: true }).click();
      await expect(recipient.getByRole('heading', { name: 'Área de colaboración', exact: true })).toBeVisible();
      await expect(recipient.getByRole('heading', { name: 'QA draft', exact: true })).toBeVisible();
      await expect(recipient.getByRole('button', { name: 'Guardar borrador', exact: true })).toHaveCount(0);
      await expect(recipient.getByText(/Descripción de prueba de UniFundMe/)).toBeVisible();
      await openTeam(page, entry);
      await team.getByRole('region', { name: 'Integrantes del equipo', exact: true }).getByRole('button', { name: 'Retirar integrante' }).click();
      await team.getByRole('group', { name: 'Confirmar cambio de equipo' }).getByRole('button', { name: 'Confirmar', exact: true }).click();
      await expect(team.getByRole('status')).toContainText('Integrante retirado.');
      await recipient.getByRole('button', { name: 'Actualizar campaña', exact: true }).click();
      await expect(recipient.getByRole('alert')).toBeVisible();
      await expect(recipient.getByRole('heading', { name: 'QA draft', exact: true })).toHaveCount(0);
      const info = await data(await request.get(base, { headers: headers('owner') }));
      expect(info.members).toHaveLength(0);
      expect(info.recentEvents.map((event: { action: string }) => event.action)).toEqual(expect.arrayContaining(['invited', 'resent', 'accepted', 'removed']));
    } finally { await context.close(); }
  });
}

test('owner query recovery retains email and a lost invite response retries with the same request identity', async ({ page, request }) => {
  await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }));
  await login(page, 'owner');
  let reads = 0;
  let writes = 0;
  await page.route('**/campaigns/' + f.campaigns.draft + '/team?*', route => ++reads === 1
    ? route.fulfill({ status: 500, json: { message: 'Failure' } }) : route.continue());
  await page.route('**/campaigns/' + f.campaigns.draft + '/team/invitations', async route => {
    writes++;
    if (writes === 1) {
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });
  await openTeam(page, '/entrepreneur-campaigns');
  const team = page.getByRole('region', { name: 'Equipo de campaña', exact: true });
  const email = team.getByRole('textbox', { name: 'Correo de la cuenta registrada' });
  await email.fill(f.accounts.donor.email);
  await team.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(email).toHaveValue(f.accounts.donor.email);
  await team.getByRole('button', { name: 'Enviar invitación', exact: true }).click();
  await expect(team.getByRole('alert')).toBeVisible();
  await expect(email).toHaveValue(f.accounts.donor.email);
  await team.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(team.getByRole('status')).toContainText('Invitación enviada.');
  expect(writes).toBe(2);
  const info = await data(await request.get(base, { headers: headers('owner') }));
  expect(info.invitations.meta.totalItems).toBe(1);
  expect(info.recentEvents).toHaveLength(1);
});

test('a cancelled invitation cannot be accepted and a new invitation can be rejected or accepted once', async ({ page, request }) => {
  const invite = async () => data(await request.post(base + '/invitations', {
    headers: headers('owner'), data: { email: f.accounts.donor.email, requestId: randomUUID() },
  }), 201);
  const first = await invite();
  await login(page, 'donor');
  await page.goto('/campaign-invitations');
  await expect(page.getByRole('button', { name: 'Aceptar invitación', exact: true })).toBeVisible();
  await data(await request.post(base + '/invitations/' + first.id + '/cancel', { headers: headers('owner') }));
  await page.getByRole('button', { name: 'Aceptar invitación', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('ya no está disponible');
  await page.getByRole('button', { name: 'Actualizar invitaciones', exact: true }).click();
  await expect(page.getByText('Cancelada', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir área de colaboración' })).toHaveCount(0);
  await invite();
  await page.getByRole('button', { name: 'Actualizar invitaciones', exact: true }).click();
  await page.getByRole('button', { name: 'Rechazar invitación', exact: true }).click();
  await expect(page.getByText('Rechazada', { exact: true })).toBeVisible();
  const last = await invite();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let responses = 0;
  await page.route('**/campaign-invitations/' + last.id + '/response', async route => {
    responses++;
    if (responses === 1) {
      await pending;
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Actualizar invitaciones', exact: true }).click();
  await page.getByRole('button', { name: 'Aceptar invitación', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Procesando respuesta...', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Rechazar invitación', exact: true })).toBeDisabled();
  release();
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Abrir área de colaboración' })).toHaveCount(1);
  expect(responses).toBe(2);
  const info = await data(await request.get(base, { headers: headers('owner') }));
  expect(info.members).toHaveLength(1);
});

test('confirmed invite survives a failed refresh without resending the invitation', async ({ page, request }) => {
  await login(page, 'owner');
  let reads = 0;
  let writes = 0;
  let fail = true;
  await page.route('**/campaigns/' + f.campaigns.draft + '/team?*', route => ++reads > 1 && fail
    ? route.fulfill({ status: 500, json: { message: 'Failure' } }) : route.continue());
  await page.route('**/campaigns/' + f.campaigns.draft + '/team/invitations', route => { writes++; return route.continue(); });
  await openTeam(page, '/entrepreneur-campaigns');
  const team = page.getByRole('region', { name: 'Equipo de campaña', exact: true });
  await team.getByRole('textbox', { name: 'Correo de la cuenta registrada' }).fill(f.accounts.donor.email);
  await team.getByRole('button', { name: 'Enviar invitación', exact: true }).click();
  await expect(team.getByRole('status')).toContainText('Invitación enviada.');
  await expect(team.getByRole('alert')).toContainText('cambios confirmados');
  await expect(team.getByRole('heading', { name: f.accounts.donor.email, exact: true })).toBeVisible();
  fail = false;
  await team.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(team.getByRole('alert')).toHaveCount(0);
  expect(writes).toBe(1);
  expect((await data(await request.get(base, { headers: headers('owner') }))).invitations.meta.totalItems).toBe(1);
});

test('invitation inbox distinguishes a read failure from empty data and recovers', async ({ page }, testInfo) => {
  await login(page, 'donor');
  let fail = true;
  await page.route('**/users/me/campaign-invitations?*', route => fail
    ? route.abort() : route.continue());
  await page.goto('/campaign-invitations');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText('No tienes invitaciones a equipos.')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByText('No tienes invitaciones a equipos.')).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 390) {
      await page.getByRole('button', { name: 'Abrir menú', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Invitaciones a equipos', exact: true })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath('team-invitations-' + width + '.png') });
  }
});
