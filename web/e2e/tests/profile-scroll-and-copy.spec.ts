import { test, expect, fixtures as f } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const width of [1280, 1920]) {
  test(`profile sidebar scrolls consistently and keeps its position across campaign filters at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(user => {
      localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'entrepreneur');
    }, f.accounts.owner);
    await page.goto('/entrepreneur-profile');
    await expect(page.getByText('QA draft', { exact: true })).toBeVisible();
    const sidebar = page.getByRole('complementary', { name: 'Información del perfil', exact: true });
    const filters = page.getByRole('group', { name: 'Filtrar campañas por estado', exact: true });
    const initialTop = await sidebar.evaluate(node => node.getBoundingClientRect().top);
    await filters.evaluate(node => scrollTo({ top: node.getBoundingClientRect().top + scrollY - 100, behavior: 'instant' }));
    const scrollBefore = await page.evaluate(() => scrollY);
    const sidebarBefore = await sidebar.evaluate(node => node.getBoundingClientRect().top);
    expect(Math.abs(sidebarBefore - (initialTop - scrollBefore))).toBeLessThan(2);
    for (const label of ['Borradores y correcciones', 'En revisión', 'Aprobadas', 'Activas', 'Financiadas', 'Finalizadas', 'Suspendidas', 'Todas']) {
      const button = filters.getByRole('button', { name: label, exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => Math.abs((await sidebar.evaluate(node => node.getBoundingClientRect().top)) - sidebarBefore)).toBeLessThan(2);
      expect(Math.abs((await page.evaluate(() => scrollY)) - scrollBefore)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (label === 'Borradores y correcciones' || label === 'Todas') await page.screenshot({ path: testInfo.outputPath(label === 'Todas' ? 'all.png' : 'drafts.png') });
    }
    await sidebar.getByRole('button', { name: 'Editar datos bancarios', exact: true }).scrollIntoViewIfNeeded();
    await expect(sidebar.getByRole('button', { name: 'Editar datos bancarios', exact: true })).toBeInViewport();
  });
}

for (const account of ['owner', 'donor'] as const) {
  test(`${account}: profile forms use sentence case while names, cities and banks keep their original spelling`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(({ user, account }) => {
      localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', account === 'owner' ? 'entrepreneur' : 'investor');
    }, { user: f.accounts[account], account });
    await page.goto(account === 'owner' ? '/entrepreneur-profile' : '/profile');
    await expect(page.getByRole('heading', { name: account === 'owner' ? 'Juan Prueba' : 'Ana Prueba', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Editar perfil', exact: true }).click();
    const mainForm = page.getByRole('dialog', { name: 'Información principal', exact: true });
    await expect(mainForm).toBeVisible();
    await expect(mainForm.locator('[name="firstName"]')).toHaveValue(account === 'owner' ? 'Juan' : 'Ana');
    await expect(mainForm.locator('[name="lastName"]')).toHaveValue('Prueba');
    const labels = await mainForm.locator('label').evaluateAll(nodes => nodes.map(node => ({ text: node.textContent?.trim(), transform: getComputedStyle(node).textTransform })));
    expect(labels.every(label => label.transform === 'none')).toBe(true);
    expect(labels.some(label => label.text === 'Nombre público')).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('profile-form.png') });
    await mainForm.getByRole('button', { name: 'Descartar', exact: true }).click();
    const sections = account === 'owner' ? [
      { label: 'Editar biografía y redes sociales', title: 'Biografía y redes sociales' },
      { label: 'Editar empresa', title: 'Información de la empresa' },
      { label: 'Editar ubicación', title: 'Ubicación de operaciones' },
      { label: 'Editar datos bancarios', title: 'Canal de recaudación' },
    ] : [
      { label: 'Editar preferencias de donación', title: 'Preferencias de donación' },
      { label: 'Editar ubicación', title: 'Ubicación de residencia' },
    ];
    for (const section of sections) {
      await page.getByRole('button', { name: section.label, exact: true }).click();
      const form = page.getByRole('dialog', { name: section.title, exact: true });
      await expect(form).toBeVisible();
      const transforms = await form.locator('h2,label').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).textTransform));
      expect(transforms.every(value => value === 'none')).toBe(true);
      if (section.label === 'Editar datos bancarios') await expect(form.getByRole('option', { name: 'Banco Mercantil Santa Cruz (BMSC)', exact: true })).toHaveCount(1);
      if (section.label === 'Editar ubicación' && account === 'owner') await expect(form.getByRole('option', { name: 'La Paz', exact: true })).toHaveCount(1);
      await form.getByRole('button', { name: 'Descartar', exact: true }).click();
    }
  });
}
