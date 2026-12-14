import type { Page, Locator } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect, fixtures as f, headers, data } from './fixtures';

async function login(page: Page, account: 'owner' | 'donor') {
  await page.addInitScript(({ user, account }) => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', account === 'owner' ? 'entrepreneur' : 'investor');
  }, { user: f.accounts[account], account });
}

async function expectButtonAppearance(control: Locator) {
  await expect(control).toBeVisible();
  const style = await control.evaluate(node => {
    const css = getComputedStyle(node);
    return { height: node.getBoundingClientRect().height, radius: parseFloat(css.borderRadius), decoration: css.textDecorationLine };
  });
  expect(style.height).toBeGreaterThanOrEqual(44);
  expect(style.radius).toBeGreaterThanOrEqual(8);
  expect(style.decoration).toBe('none');
}

async function expectRefreshButton(control: Locator, label: string) {
  await expectButtonAppearance(control);
  await expect(control).toHaveAttribute('title', label);
  await expect(control).toHaveText('');
  await expect(control.locator('svg')).toBeVisible();
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const width of [390, 1280, 1920]) {
  test(`preview at ${width}px: text-only navigation stays separate from the selected content`, async ({ page }, testInfo) => {
    const description = 'Una campaña que ofrece talleres en colegios y materiales para que los estudiantes puedan continuar aprendiendo desde casa. '.repeat(3).trim();
    const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
    try {
      database.prepare('UPDATE campaigns SET short_description = ?, campaign_type = ? WHERE id = ?')
        .run(description, 'reward', f.campaigns.published);
    } finally { database.close(); }
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'owner');
    await page.goto('/entrepreneur-campaigns?campaignId=' + f.campaigns.published);
    const dialog = page.getByRole('dialog', { name: 'QA published', exact: true });
    const header = dialog.locator('header');
    await expect(header.getByText('Estado actual: Publicada', { exact: true })).toBeVisible();
    await expect(header.getByText('Modalidad: con recompensas', { exact: true })).toBeVisible();
    await expect(header.getByText(/ID:|Revisión técnica de proyecto/)).toHaveCount(0);
    const summary = header.getByText(description, { exact: true });
    await expect(summary).toBeVisible();
    await expect.poll(() => summary.evaluate(node => {
      const lastText = node.lastChild!;
      const range = document.createRange();
      const end = lastText.textContent!.length;
      range.setStart(lastText, end - 1);
      range.setEnd(lastText, end);
      const lastCharacter = range.getBoundingClientRect();
      const paragraph = node.getBoundingClientRect();
      const container = node.parentElement!.getBoundingClientRect();
      return lastCharacter.bottom <= Math.min(paragraph.bottom, container.bottom) && lastCharacter.right <= paragraph.right;
    })).toBe(true);
    const nav = dialog.getByRole('navigation', { name: 'Secciones de la vista previa', exact: true });
    const content = dialog.getByRole('region', { name: 'Contenido de la vista previa', exact: true });
    await expect(nav).toBeVisible();
    await expect(content).toBeVisible();
    await expect(nav.locator('svg')).toHaveCount(0);
    const tabs = nav.getByRole('button');
    expect(await tabs.count()).toBeGreaterThanOrEqual(9);
    await expect(tabs.first()).toHaveText('Detalles de proyecto');
    for (const tab of await tabs.all()) {
      await tab.scrollIntoViewIfNeeded();
      await expectButtonAppearance(tab);
      const unobstructed = await tab.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      });
      expect(unobstructed).toBe(true);
    }

    const navBox = (await nav.boundingBox())!;
    const contentBox = (await content.boundingBox())!;
    if (width >= 768) {
      expect(navBox.x).toBeGreaterThan(contentBox.x + contentBox.width);
      expect(Math.abs(navBox.y - contentBox.y)).toBeLessThan(1);
    } else {
      expect(navBox.y + navBox.height).toBeLessThan(contentBox.y);
    }

    const reports = nav.getByRole('button', { name: 'Reportes', exact: true });
    await reports.click();
    await expect(reports).toHaveAttribute('aria-pressed', 'true');
    await expect(content.getByRole('heading', { name: 'Reporte general de campaña' })).toBeVisible();
    const details = nav.getByRole('button', { name: 'Detalles de proyecto', exact: true });
    await details.click();
    await expect(details).toHaveAttribute('aria-pressed', 'true');
    await expect(content.getByRole('heading', { name: 'Reporte general de campaña' })).toHaveCount(0);
    await expect.poll(() => details.evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgb(23, 23, 23)');
    await content.evaluate(node => { node.scrollTop = 200; });
    await expect.poll(() => content.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(Math.abs((await nav.boundingBox())!.y - navBox.y)).toBeLessThan(1);
    expect((await content.boundingBox())!.height).toBeCloseTo(contentBox.height, 0);
    await reports.click();
    await expect.poll(() => content.evaluate(node => node.scrollTop)).toBe(0);
    await details.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('preview.png'), animations: 'disabled' });
  });
}

for (const width of [390, 1440]) {
  test(`invitations and collaboration at ${width}px: structured data and separated button actions`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await data(await request.post(`/api/v1/campaigns/${f.campaigns.draft}/team/invitations`, {
      headers: headers('owner'), data: { email: f.accounts.donor.email, requestId: randomUUID() },
    }), 201);
    await login(page, 'donor');
    await page.goto('/campaign-invitations');
    await expectRefreshButton(page.getByRole('button', { name: 'Actualizar invitaciones', exact: true }), 'Actualizar invitaciones');
    const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'QA draft', exact: true }) });
    await expect(card.locator('dl dt')).toHaveText(['Invitada por', 'Fecha de invitación', 'Vencimiento']);
    await expectButtonAppearance(card.getByRole('button', { name: 'Aceptar invitación', exact: true }));
    await card.getByRole('button', { name: 'Aceptar invitación', exact: true }).click();
    await expect(card.getByText('Aceptada', { exact: true })).toBeVisible();
    const open = card.getByRole('link', { name: 'Abrir área de colaboración', exact: true });
    await expectButtonAppearance(open);
    await expect(card.locator('dl dt')).toHaveText(['Invitada por', 'Fecha de invitación', 'Vencimiento', 'Resuelta']);
    await page.screenshot({ path: testInfo.outputPath('invitations.png') });
    await open.click();
    await expect(page.getByRole('heading', { name: 'QA draft', exact: true })).toBeVisible();
    const shared = page.getByRole('link', { name: 'Campañas compartidas conmigo', exact: true });
    const refresh = page.getByRole('button', { name: 'Actualizar campaña', exact: true });
    await expectButtonAppearance(shared);
    await expectRefreshButton(refresh, 'Actualizar campaña');
    const first = (await shared.boundingBox())!, second = (await refresh.boundingBox())!;
    expect(second.y >= first.y + first.height + 8 || second.x >= first.x + first.width + 8).toBe(true);
    await expect(page.locator('article dl dt')).toHaveText(['Propietario', 'Modalidad', 'Meta', 'Fecha de cierre']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('collaboration.png') });
    await shared.click();
    await expectButtonAppearance(page.getByRole('link', { name: 'Ver invitaciones a equipos', exact: true }));
    await expectRefreshButton(page.getByRole('button', { name: 'Actualizar campañas', exact: true }), 'Actualizar campañas');
  });
}

for (const account of ['owner', 'donor'] as const) {
  test(`${account}: profile handle icon and name are centered together`, async ({ page }) => {
    const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
    try {
      database.exec('PRAGMA busy_timeout = 10000');
      database.prepare(`UPDATE ${account === 'owner' ? 'entrepreneur' : 'investor'}_profiles SET display_name = ? WHERE user_id = ?`)
        .run('Diego Vargas', f.accounts[account].id);
    } finally { database.close(); }
    await login(page, account);
    await page.goto(account === 'owner' ? '/entrepreneur-profile' : '/profile');
    const badge = page.locator('[aria-label="@Diego Vargas"]');
    await expect(badge).toBeVisible();
    const icon = (await badge.locator('svg').boundingBox())!, text = (await badge.locator('span').boundingBox())!;
    expect(Math.abs(icon.y + icon.height / 2 - text.y - text.height / 2)).toBeLessThan(1);
  });
}
