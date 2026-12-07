import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { test, expect, fixtures as f, invest, data } from './fixtures';

const entries = [
  ['public', '/'], ['public', '/explore'], ['public', '/donatok'], ['public', `/campaign/${f.campaigns.published}`],
  ['public', '/login'], ['public', '/register'], ['owner', '/entrepreneur-profile'], ['owner', '/entrepreneur-campaigns'],
  ['donor', '/profile'], ['donor', '/dashboard?tab=analytics'], ['donor', '/saved-campaigns'],
  ['donor', '/campaign-invitations'], ['donor', '/account-settings'], ['admin', '/admin'], ['superadmin', '/superadmin'],
] as const;

for (const width of [390, 1440]) for (const [account, path] of entries) {
  test(`${width}px ${account} ${path}: interface colors stay within the logo palette`, async ({ page, request, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    if (account !== 'public') {
      await page.addInitScript(({ user, role }) => {
        localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
        localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', role);
      }, { user: f.accounts[account], role: account === 'owner' ? 'entrepreneur' : account === 'donor' ? 'investor' : account === 'superadmin' ? 'super_admin' : 'admin' });
    }
    if (account === 'donor') {
      await data(await invest(request, 50, f.reward), 201);
      const database = new DatabaseSync(resolve(process.env.UFM_E2E_RUNTIME!, 'runtime.sqlite'));
      try {
        database.exec('PRAGMA busy_timeout = 10000');
        database.prepare('UPDATE investor_profiles SET accredited = 1 WHERE user_id = ?').run(f.accounts.donor.id);
      } finally { database.close(); }
    }
    await page.goto(path);
    await expect(path === '/donatok' ? page.getByRole('heading').first() : page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (path === '/register') {
      const email = page.locator('input[type="email"]');
      await email.focus();
      await expect.poll(() => email.evaluate(node => (node as HTMLElement).style.boxShadow)).not.toBe('');
    }
    if (path === '/profile') {
      await expect(page.getByRole('heading', { name: 'Ana Prueba', exact: true })).toBeVisible();
      await expect(page.getByText('Capital disponible', { exact: true }).locator('..').locator('svg')).toHaveCSS('color', 'rgb(128, 1, 36)');
    }
    if (path === '/entrepreneur-profile') await expect(page.getByRole('heading', { name: 'Juan Prueba', exact: true })).toBeVisible();
    if (path.includes('tab=analytics')) await expect(page.getByRole('heading', { name: 'Aportes confirmados acumulados', exact: true })).toBeVisible();

    const result = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      const cache = new Map<string, boolean>();
      function allowed(color: string) {
        if (!color || ['none', 'transparent', 'normal', 'auto'].includes(color)) return true;
        if (cache.has(color)) return cache.get(color)!;
        context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
        const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), difference = max - min;
        if (alpha < 10 || difference <= 6) { cache.set(color, true); return true; }
        let hue = max === r ? (g - b) / difference : max === g ? (b - r) / difference + 2 : (r - g) / difference + 4;
        hue = (hue * 60 + 360) % 360;
        const valid = (hue >= 60 && hue <= 150) || hue >= 315;
        cache.set(color, valid); return valid;
      }
      const unexpected: string[] = [];
      for (const node of document.querySelectorAll('body *')) {
        const rect = node.getBoundingClientRect(), css = getComputedStyle(node);
        if (!rect.width || !rect.height || css.display === 'none' || css.visibility === 'hidden') continue;
        for (const color of [css.color, css.backgroundColor, css.borderTopColor, css.fill, css.stroke]) {
          if (!allowed(color)) unexpected.push(`${node.tagName}: ${color}`);
        }
        for (const color of css.backgroundImage.match(/rgba?\([^)]+\)|color\([^)]+\)/g) ?? []) {
          if (!allowed(color)) unexpected.push(`gradient: ${color}`);
        }
      }
      const root = getComputedStyle(document.documentElement);
      return { unexpected: [...new Set(unexpected)], green: root.getPropertyValue('--brand-green').trim(),
        lime: root.getPropertyValue('--brand-lime').trim(), wine: root.getPropertyValue('--brand-wine').trim() };
    });
    expect(result.green).toBe('#37720a'); expect(result.lime).toBe('#9ec325'); expect(result.wine).toBe('#800124');
    expect(result.unexpected).toEqual([]);
    if (['/profile', '/entrepreneur-profile', '/admin', '/superadmin', '/'].includes(path)) {
      await page.screenshot({ path: testInfo.outputPath('brand-palette.png') });
    }
  });
}

test('primary buttons render the shared accessible brand colors', async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
  await page.goto('/saved-campaigns');
  const button = page.getByRole('link', { name: 'Explorar campañas', exact: true });
  await expect(button).toHaveCSS('background-color', 'rgb(55, 114, 10)');
  await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
  await button.click();
  await expect(page).toHaveURL(/\/explore$/);
});
