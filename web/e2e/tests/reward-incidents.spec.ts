import { execFileSync } from 'node:child_process';
import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

test('donor report remains actionable without tiers and the owner response reaches the donor', async ({ page, browser, request, baseURL }) => {
  await data(await invest(request, 100, f.reward), 201);
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /^Recompensas/ }).click();
  await page.getByRole('button', { name: 'Reportar un problema con la entrega', exact: true }).click();
  await page.getByLabel('Describe el problema con la entrega').fill('La recompensa recibida está incompleta.');
  await page.getByRole('button', { name: 'Enviar reporte', exact: true }).click();
  await expect(page.getByText('La recompensa recibida está incompleta.', { exact: true })).toBeVisible();

  // Reproduce historical records whose tier was removed; the isolated runtime protects the real database.
  execFileSync(process.env.PHP_BINARY || 'php', ['-r',
    "$app=require 'e2e/support/bootstrap.php'; $app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); App\\Models\\Campaign::where('slug','qa-published')->firstOrFail()->rewards()->delete();",
  ], { env: process.env, windowsHide: true });

  const ownerContext = await browser.newContext({ baseURL });
  try {
    await ownerContext.addInitScript(user => {
      localStorage.setItem('accessToken', user.token);
      localStorage.setItem('userId', user.id);
      localStorage.setItem('userEmail', user.email);
      localStorage.setItem('userRole', 'entrepreneur');
    }, f.accounts.owner);
    await ownerContext.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto('/entrepreneur-campaigns');
    await ownerPage.locator('article').filter({ has: ownerPage.getByText('QA published', { exact: true }) })
      .getByRole('button', { name: 'Vista previa', exact: true }).click();
    const preview = ownerPage.getByRole('dialog', { name: 'QA published', exact: true });
    let failLoad = true;
    await ownerPage.route('**/rewards/claims', route => failLoad ? route.abort() : route.continue());
    await preview.getByRole('button', { name: 'Recompensas', exact: true }).click();
    await expect(preview.getByRole('alert')).toContainText('Error al cargar');
    failLoad = false;
    await preview.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(preview.getByRole('status')).toHaveText('Incidencias abiertas: 1');
    await expect(preview.getByText('Recompensa histórica', { exact: true })).toBeVisible();
    await expect(preview.getByRole('button', { name: 'Crear primer nivel', exact: true })).toHaveCount(0);
    await expect(preview.getByRole('button', { name: /Donadores con recompensas/ })).toHaveAttribute('aria-expanded', 'true');
    await preview.getByLabel('Respuesta al donador').fill('Enviaremos el elemento faltante esta semana.');
    let failResponse = true;
    await ownerPage.route('**/incidents/*', route => failResponse ? route.abort() : route.continue());
    await preview.getByRole('button', { name: 'Marcar como atendida', exact: true }).click();
    await expect(preview.getByRole('alert')).toBeVisible();
    await expect(preview.getByLabel('Respuesta al donador')).toHaveValue('Enviaremos el elemento faltante esta semana.');
    failResponse = false;
    await preview.getByRole('button', { name: 'Marcar como atendida', exact: true }).click();
    await expect(preview.getByRole('status')).toHaveText('Incidencias abiertas: 0');
    await expect(preview.getByText(/Atención:.*Enviaremos el elemento faltante/)).toBeVisible();
    await preview.getByRole('button', { name: 'Actualizar recompensas', exact: true }).click();
    await expect(preview.getByText(/Atención:.*Enviaremos el elemento faltante/)).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: /^Recompensas/ }).click();
    await expect(page.getByText('Enviaremos el elemento faltante esta semana.', { exact: false })).toBeVisible();
    const history = await data(await request.get('/api/v1/investments/me', { headers: headers() }));
    expect(history[0].rewardIncidents[0].status).toBe('resolved');
    expect(history[0].rewardClaimStatus).toBe('pending');
  } finally {
    await ownerContext.close();
  }
});
