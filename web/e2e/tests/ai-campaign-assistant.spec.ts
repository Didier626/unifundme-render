import { test, expect, fixtures as f } from './fixtures';

test('campaign assistant distinguishes missing configuration and retries without changing the draft', async ({ page, baseURL }) => {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.goto('/entrepreneur-campaigns');
  await page.getByRole('button', { name: 'Lanzar campaña', exact: true }).click();
  await page.locator('#title').fill('Huerto para el barrio');
  await page.locator('#description').fill('Cultivaremos alimentos para las familias del barrio con talleres comunitarios.');
  await page.locator('#goalAmount').fill('25.000');
  await page.getByRole('button', { name: 'Abrir asistente', exact: true }).click();
  const assistant = page.getByRole('region', { name: 'Asistente para preparar la campaña', exact: true });
  await assistant.getByRole('textbox', { name: 'Pregunta para el asistente' }).fill('Ayúdame a explicar el objetivo.');
  const response = page.waitForResponse(response => response.url().endsWith('/ai-campaign/chat'));
  await assistant.getByRole('button', { name: 'Enviar consulta', exact: true }).click();
  expect((await response).status()).toBe(503);
  await expect(assistant.getByRole('alert')).toContainText('Servicio sin configurar');
  await page.route('**/api/v1/ai-campaign/chat', async route => {
    const body = route.request().postDataJSON();
    expect(body.campaignContext.title).toBe('Huerto para el barrio');
    expect(body.campaignContext.goalAmount).toBe(25000);
    await route.fulfill({ json: { reply: 'Explica quiénes participarán y cómo se distribuirán los alimentos.' } });
  });
  await assistant.getByRole('button', { name: 'Reintentar consulta', exact: true }).click();
  await expect(assistant.getByRole('log')).toContainText('Explica quiénes participarán');
  await expect(assistant.getByRole('log').getByText('Ayúdame a explicar el objetivo.', { exact: true })).toHaveCount(1);
  await expect(page.locator('#title')).toHaveValue('Huerto para el barrio');
  await expect(page.locator('#description')).toHaveValue('Cultivaremos alimentos para las familias del barrio con talleres comunitarios.');
  await expect(assistant).toContainText('Copia manualmente lo que decidas usar.');
});
