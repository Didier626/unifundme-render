import type { Page } from '@playwright/test';
import { test, expect, fixtures as f, data } from './fixtures';

const categoryRegion = (page: Page, entry: string) => page.getByRole('region', {
  name: entry === '/' ? 'Categorías de campañas' : 'Sectores de campañas', exact: true,
});
const search = (page: Page) => page.getByRole('combobox', { name: 'Buscar campañas', exact: true });
const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Sugerencias de campañas', exact: true });
const isSuggestion = (url: string) => new URL(url).searchParams.get('limit') === '5';
const gate = () => {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
};
const settlePaint = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const entry of ['/', '/explore']) {
  for (const failure of ['500', 'network']) {
    test(`${entry}: category ${failure} is visible and retry preserves catalog filters`, async ({ page, request }) => {
      const categories = await data(await request.get('/api/v1/categories'));
      const category = categories[0];
      const initial = gate();
      const retry = gate();
      let calls = 0;
      await page.route('**/api/v1/categories', async route => {
        if (++calls === 1) {
          await initial.promise;
          return failure === '500' ? route.fulfill({ status: 500, json: { message: 'Synthetic failure' } }) : route.abort('failed');
        }
        await retry.promise;
        await route.continue();
      });
      const query = new URLSearchParams({ categoryId: category.id, q: 'QA', campaignType: 'donation', sortBy: 'goal_amount', sortOrder: 'ASC' });
      await page.goto(entry === '/' ? '/' : '/explore?' + query);
      if (entry === '/explore') await page.getByRole('button', { name: 'Filtrar por sector', exact: true }).click();
      const region = categoryRegion(page, entry);
      await expect(region.getByRole('status')).toHaveText('Cargando categorías...');
      await expect(region.getByText('No hay categorías disponibles por el momento.', { exact: true })).toHaveCount(0);
      initial.release();
      await expect(region.getByRole('alert')).toBeVisible();
      await expect(region.getByText('No hay categorías disponibles por el momento.', { exact: true })).toHaveCount(0);
      if (entry === '/explore') {
        await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toContainText('error al cargar');
        await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
      }
      await region.getByRole('button', { name: 'Reintentar', exact: true }).evaluate(node => {
        (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click();
      });
      await expect(region.getByRole('status')).toHaveText('Cargando categorías...');
      await expect.poll(() => calls).toBe(2);
      retry.release();
      await expect(region.getByRole('alert')).toHaveCount(0);
      if (entry === '/') await expect(region.getByRole('link').filter({ hasText: category.displayName })).toBeVisible();
      else {
        await expect(region.getByRole('button', { name: category.displayName, exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toHaveText(category.displayName);
        expect(new URL(page.url()).searchParams.toString()).toBe(query.toString());
        await expect(search(page)).toHaveValue('QA');
        await expect(page.getByRole('combobox', { name: 'Filtrar por modalidad', exact: true })).toHaveValue('donation');
      }
      expect(calls).toBe(2);
    });
  }

  test(`${entry}: an empty successful category query is distinct from an error`, async ({ page }) => {
    await page.route('**/api/v1/categories', route => route.fulfill({ json: { data: [] } }));
    await page.goto(entry);
    if (entry === '/explore') await page.getByRole('button', { name: 'Filtrar por sector', exact: true }).click();
    const region = categoryRegion(page, entry);
    await expect(region.getByText('No hay categorías disponibles por el momento.', { exact: true })).toBeVisible();
    await expect(region.getByRole('alert')).toHaveCount(0);
    await expect(region.getByRole('status')).toHaveCount(0);
    if (entry === '/explore') await expect(region.getByRole('button', { name: 'Todos los sectores', exact: true })).toBeVisible();
  });
}

test('landing category links filter real results and survive reload and history navigation', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const categories = await data(await request.get('/api/v1/categories'));
  const category = categories[0];
  await page.goto('/');
  const link = categoryRegion(page, '/').getByRole('link').filter({ hasText: category.displayName });
  await expect(link).toHaveAttribute('href', '/explore?categoryId=' + category.id);
  const response = page.waitForResponse(res => new URL(res.url()).pathname === '/api/v1/campaigns/public'
    && new URL(res.url()).searchParams.get('categoryId') === category.id);
  await link.click();
  expect((await data(await response)).data.length).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toHaveText(category.displayName);
  await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('categoryId')).toBe(category.id);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toHaveText(category.displayName);
  await page.getByRole('button', { name: 'Filtrar por sector', exact: true }).click();
  await categoryRegion(page, '/explore').getByRole('button', { name: 'Todos los sectores', exact: true }).click();
  expect(new URL(page.url()).searchParams.has('categoryId')).toBe(false);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toHaveText(category.displayName);
  expect(new URL(page.url()).searchParams.get('categoryId')).toBe(category.id);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Filtrar por sector', exact: true })).toHaveText('Sector');
});

for (const failure of [false, true]) {
  test(`an older suggestion response cannot replace a newer search (old failure: ${failure})`, async ({ page }) => {
    const old = gate();
    const started = gate();
    const finished = gate();
    await page.route('**/api/v1/campaigns/public?**', async route => {
      if (!isSuggestion(route.request().url()) || new URL(route.request().url()).searchParams.get('q') !== 'published') return route.continue();
      const response = await route.fetch();
      started.release();
      await old.promise;
      try {
        if (failure) await route.fulfill({ status: 500, json: { message: 'Old failure' } });
        else await route.fulfill({ response });
      } finally { finished.release(); }
    });
    await page.goto('/explore');
    await search(page).fill('published');
    await started.promise;
    await search(page).fill('funded');
    await expect(suggestions(page).getByRole('option')).toContainText('QA funded');
    old.release(); await finished.promise; await settlePaint(page);
    await expect(suggestions(page).getByRole('option')).toContainText('QA funded');
    await expect(suggestions(page).getByText('QA published', { exact: true })).toHaveCount(0);
    await expect(suggestions(page).getByRole('alert')).toHaveCount(0);
  });
}

for (const action of ['clear', 'escape', 'outside', 'submit', 'navigate']) {
  test(`${action} prevents pending suggestions from reopening`, async ({ page }) => {
    const pending = gate(); const started = gate(); const finished = gate();
    await page.route('**/api/v1/campaigns/public?**', async route => {
      if (!isSuggestion(route.request().url())) return route.continue();
      const response = await route.fetch();
      started.release(); await pending.promise;
      try { await route.fulfill({ response }); } finally { finished.release(); }
    });
    await page.goto('/explore');
    await search(page).fill('published'); await started.promise;
    if (action === 'clear') await search(page).fill('');
    else if (action === 'escape') await search(page).press('Escape');
    else if (action === 'outside') await page.getByRole('heading', { name: 'Descubre campañas con impacto real', exact: true }).click();
    else if (action === 'submit') await search(page).press('Enter');
    else await page.getByRole('contentinfo').getByRole('link', { name: 'Campañas de donación', exact: true }).click();
    await expect(search(page)).toHaveAttribute('aria-expanded', 'false');
    pending.release(); await finished.promise; await settlePaint(page);
    await expect(suggestions(page)).toHaveCount(0);
    await expect(search(page)).toHaveAttribute('aria-expanded', 'false');
    if (action === 'clear' || action === 'navigate') await expect(search(page)).toHaveValue('');
    if (action === 'submit') {
      expect(new URL(page.url()).searchParams.get('q')).toBe('published');
      await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
      await page.goBack();
      await expect(search(page)).toHaveValue('');
      await page.goForward();
      await expect(search(page)).toHaveValue('published');
      await expect(suggestions(page)).toHaveCount(0);
    }
  });
}

for (const failure of ['500', 'network']) {
  test(`suggestion ${failure} retains the term and retry recovers keyboard navigation`, async ({ page }) => {
    let calls = 0;
    await page.route('**/api/v1/campaigns/public?**', route => {
      if (!isSuggestion(route.request().url()) || ++calls > 1) return route.continue();
      return failure === '500' ? route.fulfill({ status: 500, json: { message: 'Synthetic failure' } }) : route.abort('failed');
    });
    await page.goto('/explore');
    await search(page).fill('published');
    await expect(suggestions(page).getByRole('alert')).toBeVisible();
    await expect(suggestions(page).getByText('No se encontraron campañas', { exact: true })).toHaveCount(0);
    await expect(search(page)).toHaveValue('published');
    await suggestions(page).getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(suggestions(page).getByRole('option')).toContainText('QA published');
    expect(calls).toBe(2);
    // Keep focus on the input without starting a different term or selecting by mouse.
    await search(page).focus();
    await expect(suggestions(page).getByRole('option')).toContainText('QA published');
    await search(page).press('ArrowDown');
    await expect(search(page)).toHaveAttribute('aria-activedescendant', 'campaign-suggestion-' + f.campaigns.published);
    await search(page).press('Enter');
    await expect(page).toHaveURL(new RegExp('/campaign/' + f.campaigns.published + '$'));
  });
}

test('empty suggestions allow a full search and all-results submission keeps the filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/explore?campaignType=donation');
  await search(page).fill('no-matching-campaign');
  await expect(suggestions(page).getByText('No se encontraron campañas', { exact: true })).toBeVisible();
  await expect(suggestions(page).getByRole('alert')).toHaveCount(0);
  await search(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Sin resultados', exact: true })).toBeVisible();
  await search(page).fill('  published  ');
  await expect(suggestions(page).getByRole('option')).toContainText('QA published');
  await suggestions(page).getByRole('button', { name: 'Ver todos los resultados', exact: true }).click();
  await expect(suggestions(page)).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('q')).toBe('published');
  expect(new URL(page.url()).searchParams.get('campaignType')).toBe('donation');
  await expect(page.getByRole('heading', { name: 'QA published', exact: true })).toBeVisible();
});
