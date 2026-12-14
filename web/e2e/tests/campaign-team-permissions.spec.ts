import type { APIRequestContext, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

const id = f.campaigns.published;
const teamUrl = `/api/v1/campaigns/${id}/team`;
const permissionsUrl = `${teamUrl}/members/${f.accounts.donor.id}/permissions`;
const denied = { publishUpdates: false, manageMilestones: false, manageRewards: false };

async function join(request: APIRequestContext) {
  const invite = await data(await request.post(teamUrl + '/invitations', { headers: headers('owner'),
    data: { email: f.accounts.donor.email, requestId: randomUUID() } }), 201);
  await data(await request.post(`/api/v1/users/me/campaign-invitations/${invite.id}/response`, { headers: headers(), data: { decision: 'accepted' } }));
}

async function grant(request: APIRequestContext, flags: Partial<typeof denied>) {
  const team = await data(await request.get(teamUrl, { headers: headers('owner') }));
  return data(await request.patch(permissionsUrl, { headers: headers('owner'),
    data: { permissions: { ...denied, ...flags }, expectedVersion: team.members[0].permissionsVersion } }));
}

async function login(page: Page, account: 'owner' | 'donor') {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', role);
  }, { user: f.accounts[account], role: account === 'owner' ? 'entrepreneur' : 'investor' });
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

test('owner grants individual tasks; shared campaign access creates a milestone and displays the actor audit', async ({ page, request }) => {
  await join(request);
  await login(page, 'owner');
  await page.goto('/entrepreneur-campaigns');
  await page.locator('article').filter({ has: page.getByText('QA published', { exact: true }) }).getByRole('button', { name: 'Vista previa', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Equipo', exact: true }).click();
  const form = page.getByRole('form', { name: `Permisos de ${f.accounts.donor.email}` });
  await expect(form.getByRole('checkbox', { name: 'Publicar novedades', exact: true })).not.toBeChecked();
  await form.getByRole('checkbox', { name: 'Gestionar hitos y evidencias', exact: true }).check();
  await form.getByRole('button', { name: 'Guardar permisos', exact: true }).click();
  await expect.poll(async () => (await data(await request.get(teamUrl, { headers: headers('owner') }))).members[0].permissions.manageMilestones).toBe(true);
  // A fresh authenticated page uses the recipient identity; no owner state leaks into this area.
  const recipient = await page.context().newPage();
  const origin = new URL(page.url()).origin;
  await recipient.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await login(recipient, 'donor');
  await recipient.goto('/shared-campaigns');
  await expect(recipient.getByRole('heading', { name: 'Campañas compartidas conmigo', exact: true })).toBeVisible();
  await recipient.getByRole('link', { name: 'Abrir área de colaboración', exact: true }).click();
  await recipient.getByRole('button', { name: 'Hitos', exact: true }).click();
  await expect(recipient.getByRole('button', { name: 'Novedades', exact: true })).toHaveCount(0);
  await expect(recipient.getByRole('button', { name: 'Entregas de recompensas', exact: true })).toHaveCount(0);
  await recipient.getByRole('button', { name: 'Nuevo hito', exact: true }).click();
  await recipient.getByRole('textbox', { name: 'Título del hito', exact: true }).fill('Hito creado por integrante');
  await recipient.getByRole('button', { name: 'Guardar hito', exact: true }).click();
  await expect(recipient.getByText('Hito creado por integrante', { exact: true })).toBeVisible();
  const team = await data(await request.get(teamUrl, { headers: headers('owner') }));
  expect(team.recentEvents).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'milestone_created', actorEmail: f.accounts.donor.email })]));
});

test('revocation while a milestone request is pending rejects the write and retains its form', async ({ page, request }) => {
  await join(request); await grant(request, { manageMilestones: true }); await login(page, 'donor');
  await page.goto(`/campaign-team/${id}`);
  await page.getByRole('button', { name: 'Hitos', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo hito', exact: true }).click();
  const title = page.getByRole('textbox', { name: 'Título del hito', exact: true });
  await title.fill('No debe guardarse');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let writes = 0;
  await page.route(`**/campaigns/${id}/collaboration/milestones`, async route => {
    if (route.request().method() === 'POST') { writes++; started(); await gate; }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Guardar hito', exact: true }).click();
  await waiting;
  try {
    await expect(page.getByRole('button', { name: 'Guardar hito', exact: true })).toBeDisabled();
    await grant(request, {});
  } finally { release(); }
  await expect(page.getByRole('alert')).toContainText('permiso');
  await expect(title).toHaveValue('No debe guardarse');
  expect(writes).toBe(1);
  const milestones = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${id}/milestones`, { headers: headers('owner') }));
  expect(milestones.some((item: { title: string }) => item.title === 'No debe guardarse')).toBe(false);
  await page.getByRole('button', { name: 'Actualizar campaña', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Hitos', exact: true })).toHaveCount(0);
});

test('a lost update response retries once without publishing twice', async ({ page, request }) => {
  await join(request); await grant(request, { publishUpdates: true }); await login(page, 'donor');
  await page.goto(`/campaign-team/${id}`);
  await page.getByRole('button', { name: 'Novedades', exact: true }).click();
  await page.getByRole('button', { name: 'Publicar novedad', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Ej. ¡Llegamos al 50% de nuestra meta!').fill('Novedad del equipo');
  await dialog.getByPlaceholder('Describe la actualización o avance reciente de tu proyecto...').fill('Avance confirmado que se publica una sola vez.');
  let writes = 0;
  await page.route(`**/campaigns/${id}/collaboration/updates`, async route => {
    if (route.request().method() === 'POST' && ++writes === 1) { await route.fetch(); return route.abort(); }
    return route.continue();
  });
  await dialog.getByRole('button', { name: /Publicar/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('No se pudo conectar con el servidor');
  await expect(dialog.getByPlaceholder('Ej. ¡Llegamos al 50% de nuestra meta!')).toHaveValue('Novedad del equipo');
  await dialog.getByRole('button', { name: /Publicar/ }).click();
  await expect(page.getByRole('region', { name: 'Novedades del equipo', exact: true }).getByRole('heading', { name: 'Novedad del equipo', exact: true })).toBeVisible();
  expect(writes).toBe(2);
  const updates = await data(await request.get(`/api/v1/campaigns/${id}/collaboration/updates`, { headers: headers() }));
  expect(updates.filter((item: { title: string }) => item.title === 'Novedad del equipo')).toHaveLength(1);
});

test('reward delivery is usable without tier editing and removal clears shared access', async ({ page, request }) => {
  await join(request); await grant(request, { manageRewards: true });
  await data(await invest(request, 100, f.reward), 201);
  await login(page, 'donor'); await page.goto(`/campaign-team/${id}`);
  await page.getByRole('button', { name: 'Entregas de recompensas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nuevo nivel', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Donadores con recompensas/ })).toHaveAttribute('aria-expanded', 'true');
  const select = page.getByRole('combobox', { name: `Estado de recompensa de ${f.accounts.donor.email}` });
  await select.selectOption('processing');
  await expect(select).toHaveValue('processing');
  await request.delete(`${teamUrl}/members/${f.accounts.donor.id}`, { headers: headers('owner') });
  await page.goto('/shared-campaigns');
  await expect(page.getByText(/No tienes campañas compartidas/)).toBeVisible();
  await page.goto(`/campaign-team/${id}`);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('shared query failure is distinct from empty and retry recovers', async ({ page, request }) => {
  await join(request); await login(page, 'donor');
  let fail = true;
  await page.route('**/users/me/shared-campaigns?*', route => fail ? route.fulfill({ status: 500, json: { message: 'Unavailable' } }) : route.continue());
  await page.goto('/shared-campaigns');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText(/No tienes campañas compartidas/)).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
});

test('stale permission edits retain the selection and require refreshing before a new grant', async ({ page, request }) => {
  await join(request); await login(page, 'owner'); await page.goto('/entrepreneur-campaigns');
  await page.locator('article').filter({ has: page.getByText('QA published', { exact: true }) }).getByRole('button', { name: 'Vista previa', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Equipo', exact: true }).click();
  const form = page.getByRole('form', { name: `Permisos de ${f.accounts.donor.email}` });
  const updates = form.getByRole('checkbox', { name: 'Publicar novedades', exact: true });
  await updates.check();
  await grant(request, { manageMilestones: true });
  await form.getByRole('button', { name: 'Guardar permisos', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Los permisos cambiaron');
  await expect(updates).toBeChecked();
  await page.getByRole('button', { name: 'Actualizar equipo', exact: true }).click();
  await expect(form.getByRole('checkbox', { name: 'Gestionar hitos y evidencias', exact: true })).toBeChecked();
  await expect(updates).not.toBeChecked();
  await updates.check();
  await form.getByRole('button', { name: 'Guardar permisos', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Permisos actualizados.');
  const info = await data(await request.get(teamUrl, { headers: headers('owner') }));
  expect(info.members[0].permissions).toEqual({ ...denied, publishUpdates: true, manageMilestones: true });
});
