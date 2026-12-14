import { test, expect } from './fixtures';

for (const failure of [0, 500]) {
  test(`DonaTok reads beyond 50 videos and recovers a later-page ${failure} failure`, async ({ page, baseURL }) => {
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    let fail = true;
    const pages: number[] = [];
    await page.route('**/api/v1/campaigns/public?*', route => {
      const params = new URL(route.request().url()).searchParams;
      const currentPage = Number(params.get('page') || 1);
      pages.push(currentPage);
      if (params.get('hasVideo') !== '1') {
        return route.fulfill({ json: { data: { data: [], meta: { totalPages: 2 } } } });
      }
      if (currentPage === 2 && fail) {
        return failure ? route.fulfill({ status: failure, json: { message: 'Synthetic failure' } }) : route.abort('connectionrefused');
      }
      const start = currentPage === 1 ? 1 : 51;
      const count = currentPage === 1 ? 50 : 2;
      const data = Array.from({ length: count }, (_, index) => ({
        id: `video-${start + index}`, title: `Pitch de prueba ${start + index}`, slug: `pitch-${start + index}`,
        videoUrl: 'https://example.test/pitch.mp4', campaignType: 'donation', status: 'published',
        goalAmount: 1000, currentAmount: 0, investorCount: 0, entrepreneurName: 'Autor de prueba',
        entrepreneurDisplayName: null, categoryName: 'Tecnología', coverImageUrl: null,
      }));
      return route.fulfill({ json: { data: { data, meta: {
        totalItems: 52, itemCount: data.length, itemsPerPage: 50, totalPages: 2, currentPage,
      } } } });
    });
    await page.goto('/donatok');
    await expect(page.getByText('No se pudo cargar el feed de DonaTok.', { exact: true })).toBeVisible();
    await expect(page.getByText('Sin pitches disponibles', { exact: true })).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pitch de prueba 52', exact: true })).toHaveCount(1);
    await expect(page.getByRole('heading', { name: /^Pitch de prueba / })).toHaveCount(52);
    expect(pages).toEqual([1, 2, 1, 2]);
    await page.getByRole('heading', { name: 'Pitch de prueba 52', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('heading', { name: 'Pitch de prueba 52', exact: true })).toBeInViewport();
    await expect(page.getByText('52 / 52', { exact: true })).toBeVisible();
    const donate = page.getByRole('button', { name: 'Ver campaña y donar', exact: true }).last();
    await expect(donate.locator('svg')).toHaveCount(0);
    await donate.click();
    await expect(page).toHaveURL(/\/campaign\/video-52$/);
  });
}
