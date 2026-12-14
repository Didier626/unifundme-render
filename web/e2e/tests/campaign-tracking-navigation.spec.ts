import { execFileSync } from 'node:child_process';
import { test, expect, fixtures as f } from './fixtures';

test('public tracking has one entry, stable subsection links and working history', async ({ page, baseURL }) => {
  const campaigns = JSON.parse(execFileSync(process.env.PHP_BINARY || 'php', ['e2e/support/prepare-guide-demo.php'], {
    env: process.env, encoding: 'utf8', windowsHide: true,
  })) as { id: string; title: string }[];
  const main = campaigns.find(campaign => campaign.title.includes('Laboratorio'))!;
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.goto(`/campaign/${main.id}?tab=transparencia`);
  await expect(page.getByRole('button', { name: 'Plan de fondos', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Auditoría y movimientos', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hitos del proyecto', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bitácora', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Hitos y avances/ }).click();
  await expect(page.getByText('DEMO - Preparación del espacio', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Bitácora', exact: true }).click();
  await expect(page).toHaveURL(/tab=actualizaciones&section=bitacora/);
  await expect(page.getByText('DEMO - Avance para el manual', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Bitácora', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Hitos del proyecto', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await expect(page.getByText('DEMO - Avance para el manual', { exact: true })).toBeVisible();
  await page.goto(`/campaign/${main.id}?tab=transparencia&section=bitacora`);
  await expect(page.getByText('DEMO - Avance para el manual', { exact: true })).toBeVisible();
  await page.goto(`/campaign/${f.campaigns.published}?tab=actualizaciones&section=bitacora`);
  await expect(page.getByText('Aún no se han publicado bitácoras de avance', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hitos del proyecto', exact: true }).click();
  await expect(page.getByText('Todavía no se han registrado hitos para esta campaña.', { exact: true })).toBeVisible();
});
