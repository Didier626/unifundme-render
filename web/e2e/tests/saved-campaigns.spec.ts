import { test, expect, fixtures as f, headers, data } from './fixtures';
import { randomUUID } from 'node:crypto';

const base = '/api/v1/users/me/saved-campaigns';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

async function signIn(page: import('@playwright/test').Page) {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
}

test('catalog save persists in detail, list and another browser session; removal is confirmed', async ({ page, browser, request, baseURL }) => {
  await signIn(page);
  await page.goto('/explore');
  const save = page.getByRole('button', { name: 'Guardar campaña', exact: true }).first();
  await expect(save).toBeEnabled();
  await expect(save).toHaveText('');
  await expect(save.locator('svg')).toBeVisible();
  const share = save.locator('xpath=../..').getByRole('button', { name: 'Compartir campaña', exact: true });
  const [bookmarkBox, shareBox] = await Promise.all([save.boundingBox(), share.boundingBox()]);
  expect(Math.abs(bookmarkBox!.x - shareBox!.x)).toBeLessThan(1);
  expect(bookmarkBox!.y + bookmarkBox!.height).toBeLessThan(shareBox!.y);
  await save.click();
  await expect(page).toHaveURL(/\/explore$/);
  const saved = page.getByRole('button', { name: 'Quitar de guardadas', exact: true });
  await expect(saved).toHaveCount(1);
  await expect(saved).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/saved-campaigns');
  const article = page.locator('main article');
  await expect(article).toHaveCount(1);
  await article.getByRole('link').click();
  await expect(page.getByRole('button', { name: 'Quitar de guardadas', exact: true })).toBeEnabled();
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await second.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    await signIn(second);
    await second.goto(baseURL! + '/saved-campaigns');
    await expect(second.locator('main article')).toHaveCount(1);
    await second.getByRole('button', { name: 'Quitar de guardadas', exact: true }).click();
    await expect(second.getByText('Todavía no tienes campañas guardadas.')).toBeVisible();
  } finally { await context.close(); }
  expect((await data(await request.get(base, { headers: headers() }))).meta.totalItems).toBe(0);
});

test('failed save preserves state, blocks duplicate clicks and retry does not duplicate a saved record', async ({ page, request }) => {
  await signIn(page);
  let writes = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/users/me/saved-campaigns/*', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    writes++;
    if (writes === 1) {
      await pending;
      return route.fulfill({ status: 500, json: { message: 'Failure' } });
    }
    return route.continue();
  });
  await page.goto('/campaign/' + f.campaigns.published);
  await page.getByRole('button', { name: 'Guardar campaña', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Guardando cambio...', exact: true })).toBeDisabled();
  expect(writes).toBe(1);
  release();
  await expect(page.getByRole('alert')).toContainText('No se pudo actualizar');
  await expect(page.getByRole('button', { name: 'Guardar campaña', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Quitar de guardadas', exact: true })).toBeEnabled();
  expect(writes).toBe(2);
  expect((await data(await request.get(base, { headers: headers() }))).meta.totalItems).toBe(1);
});

test('unavailable saved campaigns can be removed and query errors can recover', async ({ page, request }) => {
  await data(await request.put(base + '/' + f.campaigns.published, { headers: headers() }));
  await signIn(page);
  let fail = true;
  await page.route('**/users/me/saved-campaigns?*', route => fail
    ? route.fulfill({ status: 500, json: { message: 'Failure' } }) : route.continue());
  await page.goto('/saved-campaigns');
  await expect(page.getByRole('alert')).toContainText('No se pudieron cargar');
  await expect(page.getByText('Todavía no tienes campañas guardadas.')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(1);
  await page.route('**/users/me/saved-campaigns?*', route => route.fulfill({ json: {
    data: { data: [{ campaignId: f.campaigns.published, savedAt: new Date().toISOString(), campaign: null }],
      meta: { totalItems: 1, totalPages: 1, currentPage: 1, itemsPerPage: 12, itemCount: 1 } },
  } }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Campaña no disponible' })).toBeVisible();
  await expect(page.locator('main article a')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quitar de guardadas', exact: true }).click();
  expect((await data(await request.get(base, { headers: headers() }))).meta.totalItems).toBe(0);
});

test('signed-out save directs to login with the campaign return destination', async ({ page }) => {
  await page.goto('/campaign/' + f.campaigns.published + '?source=saved');
  await page.getByRole('button', { name: 'Guardar campaña', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => history.state.usr.from)).toBe('/campaign/' + f.campaigns.published + '?source=saved');
});

test('failed removal retains confirmed state until a successful retry', async ({ page, request }) => {
  await data(await request.put(base + '/' + f.campaigns.published, { headers: headers() }));
  await signIn(page);
  let fail = true;
  await page.route('**/users/me/saved-campaigns/*', route => {
    if (route.request().method() === 'DELETE' && fail) return route.abort();
    return route.continue();
  });
  await page.goto('/saved-campaigns');
  await page.getByRole('button', { name: 'Quitar de guardadas', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('main article')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Quitar de guardadas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await data(await request.get(base, { headers: headers() }))).meta.totalItems).toBe(1);
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByText('Todavía no tienes campañas guardadas.')).toBeVisible();
});

test('pagination reaches older saves and deleting the final entry returns to the preceding page', async ({ page, request }) => {
  await data(await request.put(base + '/' + f.campaigns.published, { headers: headers() }));
  await signIn(page);
  let total = 13;
  const entries = Array.from({ length: 12 }, (_, index) => ({
    campaignId: randomUUID(), savedAt: new Date().toISOString(),
    campaign: { id: randomUUID(), title: 'Guardada ' + (index + 1), status: 'published', shortDescription: null, coverImageUrl: null },
  }));
  await page.route('**/users/me/saved-campaigns?*', route => {
    const currentPage = Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill({ json: { data: {
      data: currentPage === 1 ? entries : [{ campaignId: f.campaigns.published, savedAt: new Date().toISOString(), campaign: null }],
      meta: { totalItems: total, totalPages: Math.ceil(total / 12), currentPage, itemsPerPage: 12, itemCount: currentPage === 1 ? 12 : 1 },
    } } });
  });
  await page.route('**/users/me/saved-campaigns/' + f.campaigns.published, route => {
    if (route.request().method() === 'DELETE') total = 12;
    return route.continue();
  });
  await page.goto('/saved-campaigns');
  await expect(page.locator('main article')).toHaveCount(12);
  const navigation = page.getByRole('navigation', { name: 'Paginación de campañas guardadas' });
  await expect(navigation.getByRole('button', { name: 'Anterior' })).toBeDisabled();
  await navigation.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.locator('main article')).toHaveCount(1);
  await expect(navigation).toContainText('Página 2 de 2');
  await expect(navigation.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  await page.getByRole('button', { name: 'Quitar de guardadas', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(12);
  await expect(page.getByText('Guardada 1', { exact: true })).toBeVisible();
  await expect(navigation).toHaveCount(0);
});
