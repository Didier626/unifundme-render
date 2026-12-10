import type { Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data, invest } from '../tests/fixtures';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Correo electrónico', { exact: true }).fill(f.accounts.donor.email);
  await page.getByLabel('Contraseña', { exact: true }).fill('Password123');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route =>
    route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

test('SQA-ACE-01 HU-V01-CA01 visitante entra al catálogo desde Inicio', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /explorar/i }).first().click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.getByRole('heading', { name: 'QA published', exact: true, level: 3 })).toBeVisible();
  await expect(page.getByText('QA draft', { exact: true })).toHaveCount(0);
});

test('SQA-ACE-02 HU-C02-CA02 acceso conserva el destino privado solicitado', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Correo electrónico', { exact: true }).fill(f.accounts.donor.email);
  await page.getByLabel('Contraseña', { exact: true }).fill('Password123');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
});

test('SQA-INT-01 HU-D04-CA02 aporte persiste y actualiza saldo y recaudación', async ({ request }) => {
  const before = await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }));
  const campaignBefore = await data(await request.get('/api/v1/campaigns/public/' + f.campaigns.published));
  await data(await invest(request, 100), 201);
  const after = await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }));
  const campaignAfter = await data(await request.get('/api/v1/campaigns/public/' + f.campaigns.published));
  expect(Number(before.availableCapital) - Number(after.availableCapital)).toBe(100);
  expect(Number(campaignAfter.currentAmount) - Number(campaignBefore.currentAmount)).toBe(100);
  const history = await data(await request.get('/api/v1/investments/me', { headers: headers() }));
  expect(history).toHaveLength(1);
  expect(Number(history[0].amount)).toBe(100);
});

test('SQA-INT-02 HU-T01-CA02 donador no accede a la lista administrativa', async ({ request }) => {
  const response = await request.get('/api/v1/admin/users', { headers: headers() });
  expect(response.status()).toBe(403);
});

test('SQA-FUN-01 HU-C02-CA04 contraseña incorrecta informa el rechazo', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Correo electrónico', { exact: true }).fill(f.accounts.donor.email);
  await page.getByLabel('Contraseña', { exact: true }).fill('Wrong123');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByText(/credenciales inválidas/i)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeNull();
});

test('SQA-FUN-02 HU-C02-CA01 donador accede a su panel', async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeTruthy();
});

test('SQA-REG-01 HU-C01-CA03 correo duplicado normalizado no crea otra cuenta', async ({ request }) => {
  const response = await request.post('/api/v1/users/register', {
    data: { email: 'DONOR@EXAMPLE.TEST', password: 'Password123' },
  });
  expect(response.status()).toBe(422);
  const session = await data(await request.post('/api/v1/auth/login', {
    data: { email: f.accounts.donor.email, password: 'Password123' },
  }));
  expect(session.user.id).toBe(f.accounts.donor.id);
});

test('SQA-REG-02 HU-D04-CA04 importe excesivo conserva saldo y recaudación', async ({ request }) => {
  const before = await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }));
  const campaignBefore = await data(await request.get('/api/v1/campaigns/public/' + f.campaigns.published));
  const rejected = await invest(request, 1001);
  expect(rejected.status()).toBe(422);
  const after = await data(await request.get('/api/v1/investors/me/capital', { headers: headers() }));
  const campaignAfter = await data(await request.get('/api/v1/campaigns/public/' + f.campaigns.published));
  expect(Number(after.availableCapital)).toBe(Number(before.availableCapital));
  expect(Number(campaignAfter.currentAmount)).toBe(Number(campaignBefore.currentAmount));
  expect(await data(await request.get('/api/v1/investments/me', { headers: headers() }))).toHaveLength(0);
});

test('SQA-USA-01 acceso por teclado y etiquetas reconocibles', async ({ page }, testInfo) => {
  await page.goto('/login');
  const email = page.getByLabel('Correo electrónico', { exact: true });
  const password = page.getByLabel('Contraseña', { exact: true });
  await email.focus();
  await page.keyboard.type(f.accounts.donor.email);
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();
  await page.keyboard.type('Password123');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).focus();
  await page.screenshot({ path: testInfo.outputPath('acceso-teclado.png') });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('SQA-USA-02 formulario a 390px conserva campos y acción accesibles', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await expect(page.getByLabel('Correo electrónico', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Contraseña', { exact: true })).toBeVisible();
  const submit = page.getByRole('button', { name: 'Ingresar', exact: true });
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await submit.scrollIntoViewIfNeeded();
  const box = await submit.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('acceso-390px.png'), fullPage: true });
});
