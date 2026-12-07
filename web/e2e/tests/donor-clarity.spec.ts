import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { test, expect, fixtures as f, data, invest } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
});

for (const width of [390, 1440]) {
  test(`donor type explanations and saved-campaign actions at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Editar perfil', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Información principal', exact: true });
    const select = dialog.getByRole('combobox', { name: 'Tipo de perfil donador', exact: true });
    for (const [value, explanation] of [
      ['individual', 'Persona que realiza aportes a título personal.'],
      ['institutional', 'Cuenta que se presenta como una empresa, fundación u otra organización que apoya campañas.'],
      ['angel', 'Persona que se identifica con el apoyo a emprendimientos en sus primeras etapas.'],
    ]) {
      await select.selectOption(value);
      const help = dialog.locator('#donor-profile-help');
      await expect(help.locator('p').first()).toHaveText(explanation);
      await expect(select).toHaveAttribute('aria-describedby', 'donor-profile-help');
    }
    await dialog.getByText('Conocer los tres tipos de perfil', { exact: true }).click();
    await expect(dialog.locator('#donor-profile-help dt')).toHaveCount(3);
    await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();
    await page.goto('/saved-campaigns');
    const explore = page.getByRole('link', { name: 'Explorar campañas', exact: true });
    await expect(explore).toBeVisible();
    const appearance = await explore.evaluate(node => ({ height: node.getBoundingClientRect().height, decoration: getComputedStyle(node).textDecorationLine }));
    expect(appearance.height).toBeGreaterThanOrEqual(44);
    expect(appearance.decoration).toBe('none');
    await page.screenshot({ path: testInfo.outputPath('saved-campaigns.png') });
    await explore.click();
    await expect(page).toHaveURL(/\/explore$/);
  });

  test(`contribution summary groups dates, explains its figures and keeps currency ticks visible at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const first = await data(await invest(request, 50), 201);
    const second = await data(await invest(request, 75), 201);
    const third = await data(await invest(request, 100), 201);
    const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
    try {
      database.exec('PRAGMA busy_timeout = 10000');
      const update = database.prepare('UPDATE investments SET created_at = ? WHERE id = ?');
      update.run('2026-10-12 14:00:00', first.ticket.id);
      update.run('2026-10-12 18:00:00', second.ticket.id);
      update.run('2026-10-13 14:00:00', third.ticket.id);
    } finally { database.close(); }
    await page.goto('/dashboard?tab=analytics');
    await expect(page.getByRole('button', { name: 'Resumen de aportes', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Aportes confirmados acumulados', exact: true })).toBeVisible();
    await expect(page.getByText(/No representa ganancias ni rendimiento financiero/)).toBeVisible();
    await page.getByText('Ver datos de la gráfica', { exact: true }).click();
    const rows = page.getByRole('table', { name: 'Aportes confirmados por día, en bolivianos' }).locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('td').nth(1)).toHaveText('Bs. 125');
    await expect(rows.nth(1).locator('td').nth(2)).toHaveText('Bs. 225');
    const ticks = page.locator('svg text.recharts-cartesian-axis-tick-value').filter({ hasText: /^Bs\./ });
    await expect(ticks.first()).toBeVisible();
    const clipped = await ticks.evaluateAll(nodes => nodes.some(node => {
      const rect = node.getBoundingClientRect(), svg = node.closest('svg')!.getBoundingClientRect();
      return rect.left < svg.left - 1 || rect.right > svg.right + 1;
    }));
    expect(clipped).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('heading', { name: 'Aportes confirmados acumulados', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('contribution-summary.png') });
  });
}
