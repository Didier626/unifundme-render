import type { Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';

const dialog = (page: Page, kind: string) => page.getByRole('dialog', { name: kind === 'update' ? 'Publicar novedad' : 'Aumentar capital', exact: true });
const titleField = (page: Page) => dialog(page, 'update').getByPlaceholder('Ej. ¡Llegamos al 50% de nuestra meta!', { exact: true });
const capitalField = (page: Page) => dialog(page, 'capital').getByRole('spinbutton');
const closeName = (kind: string) => kind === 'update' ? 'Cerrar publicación de novedad' : 'Cerrar aumento de capital';
const endpoint = (kind: string, state = 'published') => kind === 'update'
  ? `/api/v1/entrepreneurs/me/campaigns/${f.campaigns[state]}/updates` : '/api/v1/investors/me/capital/add';
const card = (page: Page, state = 'published') => page.locator('article').filter({ has: page.getByText('QA ' + state, { exact: true }) });
const gate = () => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; };
async function open(page: Page, kind: string, state = 'published') {
  if (kind === 'update') await card(page, state).getByRole('button', { name: 'Publicar novedad', exact: true }).click();
  else await page.getByTitle('Aumentar capital', { exact: true }).click();
  await expect(dialog(page, kind)).toBeVisible();
}
async function fill(page: Page, kind: string, value = kind === 'update' ? 'Novedad confirmada' : '100') {
  if (kind === 'update') {
    await titleField(page).fill(value);
    await dialog(page, kind).getByPlaceholder('Describe la actualización o avance reciente de tu proyecto...', { exact: true }).fill('Contenido de la novedad que debe conservarse.');
  } else {
    await capitalField(page).fill(value);
    await dialog(page, kind).getByPlaceholder('Ej: Recarga para Q2 2026', { exact: true }).fill('Notas de la operación actual');
  }
}
async function session(page: Page, kind: string) {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', role);
  }, { user: f.accounts[kind === 'update' ? 'owner' : 'donor'], role: kind === 'update' ? 'entrepreneur' : 'investor' });
  await page.clock.install({ time: new Date('2026-11-29T12:00:00Z') });
  await page.goto(kind === 'update' ? '/entrepreneur-campaigns' : '/dashboard');
  await open(page, kind);
  // Freeze success timers before sending, independently of CI execution speed.
  await page.clock.pauseAt(new Date('2026-11-29T13:00:00Z'));
}
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const kind of ['update', 'capital']) {
  test(`${kind}: early close cancels auto-close and preserves a newly opened form`, async ({ page, request }) => {
    if (kind === 'capital') await page.setViewportSize({ width: 390, height: 844 });
    let writes = 0;
    await page.route('**' + endpoint(kind), route => { writes++; return route.continue(); });
    await session(page, kind); await fill(page, kind);
    await dialog(page, kind).locator('button[type="submit"]').click();
    await expect(dialog(page, kind).getByRole('status')).toBeVisible();
    await dialog(page, kind).getByRole('button', { name: closeName(kind), exact: true }).click();
    await expect(dialog(page, kind)).toHaveCount(0);
    await open(page, kind);
    const field = kind === 'update' ? titleField(page) : capitalField(page);
    await expect(field).toHaveValue('');
    if (kind === 'capital') await expect(dialog(page, kind)).toContainText('Bs. 600');
    await fill(page, kind, kind === 'update' ? 'Borrador siguiente' : '300');
    await page.clock.fastForward(5000);
    await expect(dialog(page, kind)).toBeVisible();
    await expect(field).toHaveValue(kind === 'update' ? 'Borrador siguiente' : '300');
    await expect(dialog(page, kind).getByRole('status')).toHaveCount(0);
    expect(writes).toBe(1);
    if (kind === 'update') {
      const saved = await data(await request.get(endpoint(kind), { headers: headers('owner') }));
      expect(saved.map((item: { title: string }) => item.title)).toEqual(['Novedad confirmada']);
    } else {
      expect(Number((await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }))).availableCapital)).toBe(600);
    }
  });

  test(`${kind}: pending mutation blocks duplicates and dismissal, failure retains data and retry closes normally`, async ({ page, request }) => {
    let writes = 0; let fail = true; const pending = gate();
    await page.route('**' + endpoint(kind), async route => {
      writes++;
      if (fail) { await pending.promise; return route.fulfill({ status: 500, json: { message: 'Synthetic failure' } }); }
      return route.continue();
    });
    await session(page, kind); await fill(page, kind);
    if (kind === 'update') {
      await dialog(page, kind).getByRole('button', { name: 'Imagen (local)', exact: true }).click();
      await dialog(page, kind).locator('input[type="file"]').setInputFiles({ name: 'avance.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII=', 'base64') });
      await expect(dialog(page, kind).getByAltText('Preview', { exact: true })).toBeVisible();
    }
    await dialog(page, kind).locator('button[type="submit"]').evaluate(node => {
      (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click();
    });
    await expect.poll(() => writes).toBe(1);
    await expect(dialog(page, kind).getByRole('button', { name: closeName(kind), exact: true })).toBeDisabled();
    await expect(kind === 'update' ? titleField(page) : capitalField(page)).toBeDisabled();
    if (kind === 'update') {
      await expect(dialog(page, kind).getByRole('button', { name: 'Video (local)', exact: true })).toBeDisabled();
      await expect(dialog(page, kind).getByRole('button', { name: 'Quitar adjunto', exact: true })).toBeDisabled();
      await expect(dialog(page, kind).getByRole('button', { name: 'Cancelar', exact: true })).toBeDisabled();
    }
    await dialog(page, kind).evaluate((node, kind) => {
      ((kind === 'update' ? node : node.firstElementChild) as HTMLElement).click();
    }, kind);
    await expect(dialog(page, kind)).toBeVisible();
    pending.release();
    await expect(dialog(page, kind).getByRole('alert')).toBeVisible();
    await expect(kind === 'update' ? titleField(page) : capitalField(page)).toHaveValue(kind === 'update' ? 'Novedad confirmada' : '100');
    if (kind === 'update') await expect(dialog(page, kind).getByAltText('Preview', { exact: true })).toBeVisible();
    await page.clock.fastForward(5000); await expect(dialog(page, kind)).toBeVisible();
    fail = false; await dialog(page, kind).locator('button[type="submit"]').click();
    await expect(dialog(page, kind).getByRole('status')).toBeVisible();
    if (kind === 'update') await expect(dialog(page, kind).locator('button[type="submit"]')).toBeDisabled();
    await page.clock.fastForward(kind === 'update' ? 1500 : 2200);
    await expect(dialog(page, kind)).toHaveCount(0); expect(writes).toBe(2);
    if (kind === 'update') {
      const saved = await data(await request.get(endpoint(kind), { headers: headers('owner') }));
      expect(saved).toHaveLength(1); expect(saved[0].attachments).toHaveLength(1);
    } else expect(Number((await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }))).availableCapital)).toBe(600);
  });
}

test('a successful update in one campaign cannot close the draft of another campaign', async ({ page, request }) => {
  await session(page, 'update'); await fill(page, 'update');
  await dialog(page, 'update').locator('button[type="submit"]').click();
  await expect(dialog(page, 'update').getByRole('status')).toBeVisible();
  await dialog(page, 'update').getByRole('button', { name: closeName('update'), exact: true }).click();
  await open(page, 'update', 'expired'); await fill(page, 'update', 'Borrador de otra campaña');
  await page.clock.fastForward(2000);
  await expect(dialog(page, 'update')).toContainText('QA expired');
  await expect(titleField(page)).toHaveValue('Borrador de otra campaña');
  expect(await data(await request.get(endpoint('update', 'expired'), { headers: headers('owner') }))).toEqual([]);
});
