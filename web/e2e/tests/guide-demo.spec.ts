import { execFileSync } from 'node:child_process';
import { test, expect, data } from './fixtures';

test('guide demo exposes pitch, related campaigns, stories, budget, milestones and public evidence', async ({ page, request, baseURL }) => {
  const liveVideo = process.env.UFM_GUIDE_LIVE_VIDEO === '1';
  if (liveVideo) test.setTimeout(90_000);
  const campaigns = JSON.parse(execFileSync(process.env.PHP_BINARY || 'php', ['e2e/support/prepare-guide-demo.php'], {
    env: process.env, encoding: 'utf8', windowsHide: true,
  })) as { id: string; title: string }[];
  const main = campaigns.find(campaign => campaign.title.includes('Laboratorio'))!;
  const related = campaigns.find(campaign => campaign.id !== main.id)!;
  // Provider playback is checked separately online; CI verifies the real embed URL and controls.
  await page.route('**/*', route =>
    liveVideo || route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.goto('/explore');
  await expect(page.getByText('Actualizaciones de las últimas 24h', { exact: false })).toBeVisible();
  await page.locator('#story-avatar-' + main.id).click();
  await expect(page.getByText('DEMO - Avance para el manual', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('checkbox', { name: 'Comparar ' + main.title, exact: true }).check();
  await page.getByRole('checkbox', { name: 'Comparar ' + related.title, exact: true }).check();
  await page.getByRole('button', { name: 'Comparar seleccionadas', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Comparar campañas' })).toContainText(main.title);

  await page.goto('/campaign/' + main.id);
  await expect(page.getByRole('heading', { name: main.title, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ver pitch', exact: true }).click();
  await expect(page.locator('iframe').first()).toHaveAttribute('src', /youtube.*YE7VzlLtp-4/);
  if (liveVideo) {
    await expect.poll(async () => page.frameLocator('iframe').first().locator('video').first()
      .evaluate((video: HTMLVideoElement) => video.currentTime).catch(() => 0), { timeout: 25_000 }).toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: 'Ocultar pitch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'También te puede interesar', exact: true })).toBeVisible();
  await expect(page.getByText(related.title, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Transparencia y fondos/ }).click();
  await expect(page.getByText('Equipamiento', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Evidencias/ }).click();
  const docs = await data(await request.get('/api/v1/campaigns/public/' + main.id + '/documents'));
  expect(docs).toHaveLength(1);
  const pdf = await request.get(docs[0].fileUrl);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByRole('link', { name: 'Abrir documento', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Hitos y avances/ }).click();
  await expect(page.getByText('DEMO - Preparación del espacio', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('DEMO - Adquisición de materiales', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bitácora', exact: true }).click();
  await expect(page.getByText('DEMO - Avance para el manual', { exact: true })).toBeVisible();
  await page.goto('/donatok');
  await expect(page.locator('iframe').first()).toHaveAttribute('src', /youtube.*YE7VzlLtp-4/);
  if (liveVideo) {
    await expect.poll(async () => page.frameLocator('iframe').first().locator('video').first()
      .evaluate((video: HTMLVideoElement) => video.currentTime).catch(() => 0), { timeout: 25_000 }).toBeGreaterThan(0);
  }
});
