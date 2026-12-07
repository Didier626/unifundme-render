import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII=', 'base64');
const cover = { name: 'portada.png', mimeType: 'image/png', buffer: png };
const campaignPath = (state = 'draft') => `/api/v1/entrepreneurs/me/campaigns/${f.campaigns[state]}`;

async function session(page: Page, role = 'owner') {
  await page.addInitScript(({ user, role }) => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', role === 'admin' ? 'admin' : 'entrepreneur');
  }, { user: f.accounts[role], role });
}

async function open(page: Page, entry: string, state = 'draft') {
  await page.goto(entry);
  if (entry === '/entrepreneur-profile') await page.getByText('QA ' + state, { exact: true }).click();
  else await page.locator('article').filter({ has: page.getByText('QA ' + state, { exact: true }) })
    .getByRole('button', { name: 'Vista previa', exact: true }).click();
  return page.getByRole('dialog', { name: 'QA ' + state, exact: true });
}

async function seedDocument(request: APIRequestContext, state = 'draft', name = 'respaldo.pdf') {
  return data(await request.post(campaignPath(state) + '/documents', { headers: headers('owner'), multipart: {
    file: { name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic evidence') },
    justification: 'Respaldo del proyecto',
  } }), 201);
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  // Public storage is isolated in the test runtime, outside the production storage symlink.
  await page.route('**/storage/campaigns/*', route => route.fulfill({ contentType: 'image/png', body: png }));
});

for (const entry of ['/entrepreneur-profile', '/entrepreneur-campaigns']) {
  test(`${entry}: confirmed cover updates preview and list despite refresh failure`, async ({ page, request }) => {
    await session(page);
    if (entry.endsWith('profile')) await page.setViewportSize({ width: 390, height: 844 });
    const modal = await open(page, entry);
    let writes = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**' + campaignPath() + '/cover', async route => { writes++; await gate; await route.continue(); });
    let failRefresh = true;
    await page.route('**/entrepreneurs/me/campaigns?**', route => failRefresh
      ? route.fulfill({ status: 500, json: { message: 'Synthetic list failure' } }) : route.continue());
    const input = modal.getByLabel('Archivo de portada', { exact: true });
    await input.setInputFiles(cover);
    await expect(modal.getByRole('button', { name: 'Actualizar portada', exact: true })).toBeDisabled();
    await expect(modal.getByRole('button', { name: 'Cerrar vista previa' })).toBeDisabled();
    await input.setInputFiles(cover);
    await expect.poll(() => writes).toBe(1);
    release();
    await expect(modal.getByRole('status')).toHaveText('Portada guardada correctamente.');
    const saved = await data(await request.get(campaignPath(), { headers: headers('owner') }));
    await expect(modal.getByAltText('Cover', { exact: true })).toHaveAttribute('src', saved.coverImageUrl);
    await expect(modal.getByRole('alert')).toContainText('Los cambios confirmados se conservaron');
    await expect(modal.getByRole('button', { name: 'Reintentar subida de portada' })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Cerrar vista previa' }).click();
    if (entry.endsWith('profile')) {
      await expect(page.getByAltText('QA draft', { exact: true })).toHaveAttribute('src', saved.coverImageUrl);
      await page.getByText('QA draft', { exact: true }).click();
    } else {
      await page.locator('article').filter({ has: page.getByText('QA draft', { exact: true }) })
        .getByRole('button', { name: 'Vista previa', exact: true }).click();
    }
    await expect(modal.getByAltText('Cover', { exact: true })).toHaveAttribute('src', saved.coverImageUrl);
    failRefresh = false;
    await modal.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(modal.getByRole('alert')).toHaveCount(0);
    expect(writes).toBe(1);
  });

  test(`${entry}: document query, cancellation, deletion and refresh recover independently`, async ({ page, request }) => {
    await session(page);
    const doc = await seedDocument(request);
    const modal = await open(page, entry);
    let failRead = true;
    await page.route('**' + campaignPath() + '/documents', route => failRead
      ? route.fulfill({ status: 500, json: { message: 'Synthetic document read failure' } }) : route.continue());
    await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
    await expect(modal.getByRole('alert')).toBeVisible();
    await expect(modal.getByText('No hay documentos subidos para esta campaña.', { exact: true })).toHaveCount(0);
    failRead = false;
    await modal.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(modal.getByText(doc.original_name, { exact: true })).toBeVisible();
    let deletes = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**' + campaignPath() + '/documents/' + doc.id, async route => { deletes++; await gate; await route.continue(); });
    await modal.getByRole('button', { name: 'Eliminar documento', exact: true }).click();
    const confirm = modal.getByRole('group', { name: 'Eliminar ' + doc.original_name, exact: true });
    await confirm.getByRole('button', { name: 'Cancelar', exact: true }).click();
    expect(deletes).toBe(0);
    await modal.getByRole('button', { name: 'Eliminar documento', exact: true }).click();
    await confirm.getByRole('button', { name: 'Confirmar eliminación', exact: true }).evaluate(node => {
      (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click();
    });
    await expect(confirm.getByRole('button', { name: 'Eliminando...' })).toBeDisabled();
    await expect(confirm.getByRole('button', { name: 'Cancelar', exact: true })).toBeDisabled();
    failRead = true;
    release();
    await expect(modal.getByText('Documento eliminado.', { exact: true })).toBeVisible();
    await expect(modal.getByText(doc.original_name, { exact: true })).toHaveCount(0);
    await expect(modal.getByRole('alert')).toContainText('Los cambios confirmados se conservaron');
    failRead = false;
    await modal.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(modal.getByRole('alert')).toHaveCount(0);
    await expect(modal.getByText('No hay documentos subidos para esta campaña.', { exact: true })).toBeVisible();
    expect(deletes).toBe(1);
    expect(await data(await request.get(campaignPath() + '/documents', { headers: headers('owner') }))).toEqual([]);
    expect((await request.get(doc.file_url)).status()).toBe(404);
  });
}

test('lost cover response retains the file for retry and reuses the saved image', async ({ page, request }) => {
  await session(page);
  const modal = await open(page, '/entrepreneur-profile');
  let writes = 0;
  let storedUrl = '';
  await page.route('**' + campaignPath() + '/cover', async route => {
    writes++;
    const response = await route.fetch();
    const url = (await response.json()).data.coverImageUrl;
    if (writes === 1) {
      storedUrl = url;
      return route.fulfill({ status: 503, json: { message: 'No se recibió la confirmación de la portada' } });
    }
    expect(url).toBe(storedUrl);
    await route.fulfill({ response });
  });
  await modal.getByLabel('Archivo de portada', { exact: true }).setInputFiles(cover);
  await expect(modal.getByRole('alert')).toContainText('El servicio no está disponible temporalmente');
  await expect(modal.getByText('Archivo pendiente: portada.png', { exact: true })).toBeVisible();
  await modal.getByRole('button', { name: 'Reintentar subida de portada', exact: true }).click();
  await expect(modal.getByRole('status')).toHaveText('Portada guardada correctamente.');
  await expect(modal.getByAltText('Cover', { exact: true })).toHaveAttribute('src', storedUrl);
  expect((await data(await request.get(campaignPath(), { headers: headers('owner') }))).coverImageUrl).toBe(storedUrl);
  expect(writes).toBe(2);
});

for (const lostResponse of [false, true]) {
  test(`document deletion failure preserves the confirmation and retries (lost response: ${lostResponse})`, async ({ page, request }) => {
    await session(page);
    const doc = await seedDocument(request, 'rejected');
    const modal = await open(page, '/entrepreneur-profile', 'rejected');
    await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
    let calls = 0;
    await page.route('**' + campaignPath('rejected') + '/documents/' + doc.id, async route => {
      if (++calls !== 1) return route.continue();
      if (lostResponse) expect((await route.fetch()).status()).toBe(200);
      await route.fulfill({ status: 500, json: { message: 'Synthetic deletion failure' } });
    });
    await modal.getByRole('button', { name: 'Eliminar documento', exact: true }).click();
    const confirm = modal.getByRole('group', { name: 'Eliminar ' + doc.original_name, exact: true });
    await confirm.getByRole('button', { name: 'Confirmar eliminación', exact: true }).click();
    await expect(confirm.getByRole('alert')).toContainText('No se pudo eliminar el documento');
    await expect(modal.getByText(doc.original_name, { exact: true })).toBeVisible();
    await confirm.getByRole('button', { name: 'Confirmar eliminación', exact: true }).click();
    await expect(modal.getByText('Documento eliminado.', { exact: true })).toBeVisible();
    await expect(modal.getByText(doc.original_name, { exact: true })).toHaveCount(0);
    expect(calls).toBe(2);
  });
}

test('a campaign submitted while the preview was open cannot lose its documents', async ({ page, request }) => {
  await session(page);
  const doc = await seedDocument(request);
  const modal = await open(page, '/entrepreneur-profile');
  await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
  await modal.getByRole('button', { name: 'Eliminar documento', exact: true }).click();
  await data(await request.post(campaignPath() + '/submit-for-review', { headers: headers('owner') }));
  await modal.getByRole('button', { name: 'Confirmar eliminación', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('Solo se pueden eliminar documentos');
  expect((await data(await request.get(campaignPath() + '/documents', { headers: headers('owner') }))).map((d: { id: string }) => d.id)).toContain(doc.id);
  const reopened = await open(page, '/entrepreneur-profile');
  await reopened.getByRole('button', { name: 'Documentación', exact: true }).click();
  await expect(reopened.getByText(doc.original_name, { exact: true })).toBeVisible();
  await expect(reopened.getByRole('button', { name: 'Eliminar documento', exact: true })).toHaveCount(0);
});

test('administrative consultation has no owner document deletion or cover upload action', async ({ page, request }) => {
  await seedDocument(request);
  await session(page, 'admin');
  await page.goto('/admin/campaigns');
  await page.getByRole('row').filter({ has: page.getByText('QA draft', { exact: true }) })
    .getByTitle('Previsualizar campaña', { exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'QA draft', exact: true });
  await expect(modal.getByRole('button', { name: 'Actualizar portada', exact: true })).toHaveCount(0);
  await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
  await expect(modal.getByText('respaldo.pdf', { exact: true })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Eliminar documento', exact: true })).toHaveCount(0);
});

test('closing a pending deletion cannot alter the next campaign preview', async ({ page, request }) => {
  await session(page);
  const doc = await seedDocument(request);
  await seedDocument(request, 'rejected', 'otra-campaña.pdf');
  const modal = await open(page, '/entrepreneur-profile');
  await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let saved!: () => void;
  const committed = new Promise<void>(resolve => { saved = resolve; });
  await page.route('**' + campaignPath() + '/documents/' + doc.id, async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    saved();
    await gate;
    await route.fulfill({ response });
  });
  await modal.getByRole('button', { name: 'Eliminar documento', exact: true }).click();
  await modal.getByRole('button', { name: 'Confirmar eliminación', exact: true }).click();
  await committed;
  await modal.getByRole('button', { name: 'Cerrar vista previa' }).click();
  await page.getByText('QA rejected', { exact: true }).click();
  const other = page.getByRole('dialog', { name: 'QA rejected', exact: true });
  await other.getByRole('button', { name: 'Documentación', exact: true }).click();
  await expect(other.getByText('otra-campaña.pdf', { exact: true })).toBeVisible();
  const response = page.waitForResponse(res => res.url().endsWith('/documents/' + doc.id));
  release();
  await response;
  await expect(other.getByText('otra-campaña.pdf', { exact: true })).toBeVisible();
  await expect(other.getByText('Documento eliminado.', { exact: true })).toHaveCount(0);
  await other.getByRole('button', { name: 'Cerrar vista previa' }).click();
  await page.getByText('QA draft', { exact: true }).click();
  await modal.getByRole('button', { name: 'Documentación', exact: true }).click();
  await expect(modal.getByText('No hay documentos subidos para esta campaña.', { exact: true })).toBeVisible();
});
