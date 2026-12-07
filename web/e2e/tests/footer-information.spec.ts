import { test, expect } from './fixtures';

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  for (const entry of ['/', '/explore']) {
    test(`public footer information from ${entry} at ${viewport.width}px`, async ({ page, baseURL }) => {
      await page.setViewportSize(viewport);
      await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
      await page.goto(entry);
      expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeNull();
      const footer = page.locator('footer');
      await expect(footer.getByRole('link', { name: 'Políticas de Verificación', exact: true })).toHaveCount(0);
      for (const [label, id, content] of [
        ['Cómo iniciar una campaña', 'como-funciona', 'Usa nuestras herramientas para crear tu campaña'],
        ['Verificación y revisión', 'verificacion-y-revision', 'Equipo de revisión humana de campañas'],
        ['Cómo funciona Unifundme', 'como-funciona', 'Consigue más apoyos compartiendo tu campaña'],
      ]) {
        await footer.getByRole('link', { name: label, exact: true }).click();
        await expect(page).toHaveURL(baseURL! + '/#' + id);
        await expect(page.locator('#' + id)).toBeInViewport();
        await expect(page.locator('#' + id)).toContainText(content);
        // Clicking the same destination again must return from the footer to its section.
        await footer.getByRole('link', { name: label, exact: true }).click();
        await expect(page.locator('#' + id)).toBeInViewport();
      }
      await page.reload();
      await expect(page.locator('#como-funciona')).toBeInViewport();
      await footer.getByRole('link', { name: 'Verificación y revisión', exact: true }).click();
      await page.goBack();
      await expect(page).toHaveURL(baseURL! + '/#como-funciona');
      await expect(page.locator('#como-funciona')).toBeInViewport();
      await footer.scrollIntoViewIfNeeded();
      // Traverse immediately, before React needs to commit the intermediate link.
      await page.evaluate(() => {
        document.querySelector<HTMLAnchorElement>('footer a[href="/#verificacion-y-revision"]')!.click();
        history.back();
      });
      await expect(page).toHaveURL(baseURL! + '/#como-funciona');
      await expect(page.locator('#como-funciona')).toBeInViewport();
      await page.goForward();
      await expect(page).toHaveURL(baseURL! + '/#verificacion-y-revision');
      await expect(page.locator('#verificacion-y-revision')).toBeInViewport();
      // A URL change can precede the lazy route's commit. Hold its module to
      // exercise that transition, then verify cleanup once Explore is mounted.
      let releaseExplore!: () => void;
      const exploreModule = new Promise<void>(resolve => { releaseExplore = resolve; });
      await page.route('**/build/assets/ExploreCampaignsPage-*.js', async route => {
        await exploreModule;
        await route.continue();
      });
      try {
        await footer.getByRole('link', { name: 'Categorías', exact: true }).click();
        await expect(page).toHaveURL(baseURL! + '/explore');
      } finally {
        releaseExplore();
      }
      await expect(page.getByRole('heading', { name: 'Descubre campañas con impacto real', exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => history.scrollRestoration)).toBe('auto');
      await page.goBack();
      await expect(page).toHaveURL(baseURL! + '/#verificacion-y-revision');
      await expect(page.locator('#verificacion-y-revision')).toBeInViewport();
    });
  }
}
