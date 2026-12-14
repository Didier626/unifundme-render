import { test, expect, fixtures as f, headers, data } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', (route) =>
    route.request().url().startsWith(baseURL!) ? route.continue() : route.abort(),
  );
  await page.addInitScript((user) => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'entrepreneur');
  }, f.accounts.owner);
});

test('campaign form aligns paired controls and separates its sections at desktop and mobile widths', async ({ page }) => {
  await page.goto('/entrepreneur-campaigns');
  await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; }' });
  await page.getByRole('button', { name: 'Lanzar campaña', exact: true }).click();
  const form = page.locator('form').filter({ has: page.locator('#title') });
  const panels = ['Datos de la campaña', 'Presentación del proyecto', 'Estructura de recompensas', 'Documentación de respaldo'];
  const pairs = [
    ['#title', '#goalAmount'],
    ['#shortDescription', '#endDate'],
    ['input[type="file"]:not(#cover-upload)', 'input[id$="-justification"]'],
  ];

  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [first, second] of pairs) {
      const [left, right] = await form.evaluate((node, selectors) => selectors.map(selector => {
        const { x, y, width, height } = node.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      }), [first, second]);
      const context = `${width}px · ${first} y ${second}`;
      if (width >= 820) {
        expect(right.x, context).toBeGreaterThan(left.x + left.width);
        expect(Math.abs(left.y - right.y), context).toBeLessThan(1);
        expect(Math.abs(left.height - right.height), context).toBeLessThan(1);
      } else {
        expect(right.y, context).toBeGreaterThan(left.y + left.height);
        expect(Math.abs(left.x - right.x), context).toBeLessThan(1);
      }
    }

    const boxes = await form.locator('fieldset > section').evaluateAll(nodes => nodes.map(node => {
      const { top, bottom } = node.getBoundingClientRect();
      return { top, bottom };
    }));
    for (const [index, name] of panels.entries()) {
      const panel = form.getByRole('region', { name, exact: true });
      if (index > 0) expect(boxes[index].top - boxes[index - 1].bottom, `${width}px · ${name}`).toBeGreaterThanOrEqual(19);
      const heading = panel.getByRole('heading', { level: 3, name });
      await expect(heading.locator('svg')).toHaveCount(0);
    }
    await form.locator('label[for="endDate"] svg').hover();
    expect(await form.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await form.getByRole('button', { name: 'Agregar nivel', exact: true }).click();
  const minimum = (await form.locator('#reward-min-percentage').boundingBox())!;
  const maximum = (await form.locator('#reward-max-percentage').boundingBox())!;
  expect(maximum.x).toBeGreaterThan(minimum.x + minimum.width);
  expect(Math.abs(minimum.y - maximum.y)).toBeLessThan(1);
});

test('reward modality requires a tier while donation keeps the section optional', async ({ page }) => {
  await page.goto('/entrepreneur-campaigns');
  await page.getByRole('button', { name: 'Lanzar campaña', exact: true }).click();
  const form = page.locator('form').filter({ has: page.locator('#title') });
  const modality = form.locator('#campaign-type');
  const section = form.getByRole('region', { name: 'Estructura de recompensas' });
  const addTier = section.getByRole('button', { name: 'Agregar nivel', exact: true });
  await expect(modality).toHaveValue('donation');
  await expect(section.getByText(/de forma opcional/)).toBeVisible();

  const title = 'Campaña con recompensa obligatoria';
  await form.locator('#title').fill(title);
  await form.getByRole('region', { name: 'Categorías de la campaña', exact: true })
    .locator('input[type="checkbox"]').first().locator('..').click();
  await form.getByLabel(/Propuesta de valor en detalle/).fill('Organizaremos talleres comunitarios y ofreceremos acceso anticipado.');
  await modality.selectOption('reward');
  await expect(section.getByText(/Agrega al menos un nivel/)).toBeVisible();

  const save = form.getByRole('button', { name: 'Guardar borrador', exact: true });
  await save.click();
  await expect(section.getByRole('alert')).toHaveText(/Agrega al menos una recompensa para guardar/);
  await expect(addTier).toBeFocused();
  await expect(page.getByRole('button', { name: 'Sí, guardar', exact: true })).toHaveCount(0);

  await addTier.click();
  await form.getByPlaceholder('Ej. Acceso anticipado').fill('Acceso anticipado');
  await form.getByPlaceholder('Qué incluye este beneficio...').fill('Una invitación al primer taller.');
  await form.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(section.getByRole('alert')).toHaveCount(0);
  await form.getByLabel('Archivo *', { exact: false }).setInputFiles({
    name: 'respaldo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF'),
  });
  await form.getByPlaceholder('Ej. Cotización oficial del proveedor').fill('Respaldo de los talleres');
  await form.getByRole('button', { name: 'Añadir documento', exact: true }).click();
  await save.click();
  await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
  await expect(page.locator('article').getByRole('heading', { name: title, exact: true })).toBeVisible();
});

test('applies proposal formatting with toolbar controls and preserves it after saving', async ({ page }) => {
  await page.goto('/entrepreneur-campaigns');
  await page.getByRole('button', { name: 'Lanzar campaña', exact: true }).click();
  const title = 'Campaña con propuesta con formato';
  const form = page.locator('form').filter({ has: page.locator('#title') });
  await form.locator('#title').fill(title);
  const category = form.getByRole('region', { name: 'Categorías de la campaña', exact: true }).locator('input[type="checkbox"]').first();
  await category.locator('..').click();
  await expect(category).toBeChecked();
  const proposal = form.getByLabel(/Propuesta de valor en detalle/);
  await proposal.fill('## El problema\nNuestra solución\nOfrecemos talleres y materiales de aprendizaje.\nTalleres semanales');
  const selectText = async (text: string) => proposal.evaluate((field: HTMLTextAreaElement, text) => {
    const start = field.value.indexOf(text);
    field.setSelectionRange(start, start + text.length);
  }, text);
  await selectText('Nuestra solución');
  await form.getByRole('button', { name: 'Subtítulo', exact: true }).click();
  await selectText('materiales de aprendizaje');
  await form.getByRole('button', { name: 'Negrita', exact: true }).click();
  await selectText('Talleres semanales');
  await form.getByRole('button', { name: 'Lista con viñetas', exact: true }).click();
  await form.getByRole('button', { name: 'Ver vista previa del formato', exact: true }).click();
  const formatted = form.getByRole('region', { name: 'Vista previa del formato', exact: true });
  await expect(formatted.getByRole('heading', { name: 'El problema', exact: true })).toBeVisible();
  await expect(formatted.getByRole('heading', { name: 'Nuestra solución', exact: true })).toBeVisible();
  await expect(formatted.locator('strong')).toHaveText('materiales de aprendizaje');
  await expect(formatted.getByRole('listitem')).toHaveText('Talleres semanales');

  const disbursements = form.getByRole('region', { name: 'Plan de fondos', exact: true });
  await disbursements.getByRole('button', { name: 'Agregar hito de desembolso' }).click();
  await disbursements.getByLabel('Nombre del hito').fill('Preparar el primer taller');
  await disbursements.getByLabel('Monto del desembolso (Bs)').fill('350,50');
  await disbursements.getByLabel('Uso de los fondos').fill('Adquirir materiales de enseñanza.');
  await disbursements.getByLabel('Evidencia prevista del avance').fill('Comprobantes y fotos del material.');

  await form.getByLabel('Archivo *', { exact: false }).setInputFiles({
    name: 'respaldo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF'),
  });
  await form.getByPlaceholder('Ej. Cotización oficial del proveedor').fill('Respaldo de la propuesta');
  await form.getByRole('button', { name: 'Añadir documento', exact: true }).click();
  await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card.getByRole('button', { name: 'Vista previa', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog.getByRole('heading', { name: 'Propuesta de valor en detalle', exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Estructura de recompensas', exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Nuestra solución', exact: true })).toBeVisible();
  await expect(dialog.locator('strong').filter({ hasText: 'materiales de aprendizaje' })).toBeVisible();
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Talleres semanales' })).toBeVisible();
  await expect(dialog.getByText('Estado de campaña', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(/% Completado/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Plan de fondos', exact: true }).click();
  await expect(dialog.getByRole('region', { name: 'Desembolsos por hitos', exact: true })).toContainText('Preparar el primer taller');
});

for (const entry of ['/entrepreneur-campaigns', '/entrepreneur-profile']) {
  for (const mode of ['create', 'edit']) {
    test(`${entry} ${mode}: pending document can be incorporated when saving`, async ({ page, request }) => {
      await page.goto(entry);
      if (mode === 'create') {
        await page.getByRole('button', { name: entry === '/entrepreneur-profile' ? 'Nueva campaña' : 'Lanzar campaña', exact: true }).click();
      } else {
        if (entry === '/entrepreneur-profile') await page.getByText('QA draft', { exact: true }).click();
        else await page.locator('article').filter({ has: page.getByText('QA draft', { exact: true }) })
          .getByRole('button', { name: 'Vista previa', exact: true }).click();
        await page.getByRole('dialog', { name: 'QA draft', exact: true })
          .getByRole('button', { name: 'Editar', exact: true }).click();
      }
      const form = page.locator('form').filter({ has: page.locator('#title') });
      const title = `Documento pendiente ${mode} ${entry}`;
      await form.locator('#title').fill(title);
      await form.locator('#description').fill('Campaña de prueba para comprobar la incorporación de un documento pendiente.');
      const categories = form.getByRole('region', { name: 'Categorías de la campaña', exact: true });
      const category = categories.locator('input[type="checkbox"]').first();
      await expect(category).toBeAttached();
      if (!await category.isChecked()) await category.locator('..').click();
      await form.getByLabel('Archivo *', { exact: false }).setInputFiles({
        name: 'pending.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF'),
      });
      await form.getByPlaceholder('Ej. Cotización oficial del proveedor').fill('Respaldo pendiente de incorporación');
      await expect(form.getByRole('status').filter({ hasText: 'pendiente de añadir' })).toBeVisible();
      await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
      await form.getByRole('button', { name: 'Añadir documento y continuar', exact: true }).click();
      await expect(form.getByRole('region', { name: 'Documentos nuevos', exact: true })).toContainText('Añadido.');
      await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
      await expect(form).toHaveCount(0);
      const listing = await data(await request.get('/api/v1/entrepreneurs/me/campaigns', { headers: headers('owner') }));
      const saved = listing.data.find((campaign: { title: string }) => campaign.title === title);
      expect(saved).toBeTruthy();
      const documents = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${saved.id}/documents`, { headers: headers('owner') }));
      expect(documents.filter((doc: { original_name: string }) => doc.original_name === 'pending.pdf')).toHaveLength(1);
    });

    test(`${entry} ${mode}: category recovery preserves the draft and files through a real save`, async ({ page, request }) => {
      const categories = await data(await request.get('/api/v1/categories'));
      if (mode === 'edit') {
        await data(await request.patch(`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.draft}`, {
          headers: headers('owner'), data: { categoryIds: [categories[0].id] },
        }));
      }
      let response: 'failure' | 'empty' | 'success' = 'failure';
      await page.route('**/api/v1/categories', route => {
        if (response === 'failure') return route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } });
        if (response === 'empty') return route.fulfill({ status: 200, json: { data: [] } });
        return route.continue();
      });
      await page.goto(entry);
      if (mode === 'create') {
        await page.getByRole('button', { name: entry === '/entrepreneur-profile' ? 'Nueva campaña' : 'Lanzar campaña', exact: true }).click();
      } else {
        if (entry === '/entrepreneur-profile') await page.getByText('QA draft', { exact: true }).click();
        else await page.locator('article').filter({ has: page.getByText('QA draft', { exact: true }) })
          .getByRole('button', { name: 'Vista previa', exact: true }).click();
        await page.getByRole('dialog', { name: 'QA draft', exact: true })
          .getByRole('button', { name: 'Editar', exact: true }).click();
      }
      const form = page.locator('form').filter({ has: page.locator('#title') });
      const region = form.getByRole('region', { name: 'Categorías de la campaña', exact: true });
      await expect(region.getByRole('alert')).toBeVisible();
      await expect(region).not.toContainText('INTERNAL DETAILS');
      const title = `Recuperación ${mode} ${entry.endsWith('profile') ? 'perfil' : 'campañas'}`;
      const description = 'Descripción suficientemente completa para comprobar que el borrador sobrevive a la recuperación de las categorías.';
      await form.locator('#title').fill(title);
      await form.locator('#description').fill(description);
      await form.locator('#shortDescription').fill('Borrador conservado durante el reintento');
      await form.locator('#goalAmount').fill('2500');
      const goal = await form.locator('#goalAmount').inputValue();
      await form.locator('#cover-upload').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII=', 'base64') });
      await form.locator('input[type="file"]:not(#cover-upload)').setInputFiles({
        name: 'support.pdf', mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF'),
      });
      await form.getByPlaceholder('Ej. Cotización oficial del proveedor').fill('Documento conservado durante el reintento');
      await form.getByRole('button', { name: 'Añadir documento', exact: true }).click();
      response = 'empty';
      await region.getByRole('button', { name: 'Reintentar', exact: true }).click();
      await expect(region.getByRole('alert')).toHaveCount(0);
      await expect(region.getByRole('status')).toHaveText('No hay categorías disponibles en este momento.');
      response = 'success';
      await region.getByRole('button', { name: 'Volver a consultar categorías', exact: true }).click();
      const checkbox = region.locator(`input[value="${categories[0].id}"]`);
      await expect(checkbox).toBeAttached();
      if (mode === 'edit') await expect(checkbox).toBeChecked();
      else await checkbox.locator('..').click();
      await expect(form.locator('#title')).toHaveValue(title);
      await expect(form.locator('#description')).toHaveValue(description);
      await expect(form.locator('#goalAmount')).toHaveValue(goal);
      await expect(form.locator('#cover-upload')).toHaveValue(/cover\.png$/);
      await expect(form.getByText('support.pdf', { exact: true })).toBeVisible();
      await expect(form.getByText('Documento conservado durante el reintento', { exact: true })).toBeVisible();
      await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
      await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
      await expect(form).toHaveCount(0);
      const listing = await data(await request.get('/api/v1/entrepreneurs/me/campaigns', { headers: headers('owner') }));
      const saved = listing.data.find((campaign: { title: string }) => campaign.title === title);
      expect(saved).toBeTruthy();
      expect(saved.categoryIds).toEqual([categories[0].id]);
      expect(Number(saved.goalAmount)).toBe(2500);
      expect(saved.coverImageUrl).toBeTruthy();
      const documents = await data(await request.get(`/api/v1/entrepreneurs/me/campaigns/${saved.id}/documents`, { headers: headers('owner') }));
      expect(documents).toHaveLength(1);
      expect(documents[0].original_name).toBe('support.pdf');
    });
  }
}

for (const entry of ['/entrepreneur-campaigns', '/entrepreneur-profile']) {
  test(`${entry}: clearing optional fields persists after saving and reopening the editor`, async ({ page, request }) => {
    const path = `/api/v1/entrepreneurs/me/campaigns/${f.campaigns.draft}`;
    const categories = await data(await request.get('/api/v1/categories'));
    await data(await request.patch(path, {
      headers: headers('owner'),
      data: {
        categoryIds: [categories[0].id],
        description: 'Descripción conservada al editar. '.repeat(30),
        shortDescription: 'Eslogan guardado. '.repeat(10),
        goalAmount: 50.29,
        endDate: '2099-12-20T22:00:00Z',
        videoUrl: 'https://www.youtube.com/watch?v=original',
      },
    }));
    await data(await request.post(path + '/documents', {
      headers: headers('owner'),
      multipart: {
        file: {
          name: 'saved.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF'),
        },
        justification: 'Respaldo guardado para editar la campaña',
      },
    }), 201);
    async function openEditor() {
      await page.goto(entry);
      if (entry === '/entrepreneur-profile') {
        await page.getByText('QA draft', { exact: true }).click();
      } else {
        await page.locator('article')
          .filter({ has: page.getByText('QA draft', { exact: true }) })
          .getByRole('button', { name: 'Vista previa', exact: true }).click();
      }
      await page.getByRole('dialog', { name: 'QA draft', exact: true })
        .getByRole('button', { name: 'Editar', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Actualizar campaña', exact: true })).toBeVisible();
    }
    await openEditor();
    const form = page.locator('form').filter({ has: page.locator('#title') });
    await expect(form.locator('#endDate')).not.toHaveValue('');
    await expect(form.locator('#videoUrl')).toHaveValue('https://www.youtube.com/watch?v=original');
    await expect(form.locator('#goalAmount')).toHaveValue('50,29');
    await expect(form.locator('#description')).toHaveValue('Descripción conservada al editar. '.repeat(30).trim());
    await form.locator('#shortDescription').fill('');
    await form.locator('#endDate').fill('');
    await form.locator('#videoUrl').fill('');
    const saving = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith(path));
    await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
    const payload = (await saving).postDataJSON();
    expect(payload.endDate).toBeNull();
    expect(payload.videoUrl).toBeNull();
    await expect(page.getByRole('heading', { name: 'Actualizar campaña', exact: true })).toHaveCount(0);
    const saved = await data(await request.get(path, { headers: headers('owner') }));
    expect(saved.endDate).toBeNull();
    expect(saved.videoUrl).toBeNull();
    expect(saved.shortDescription).toBeNull();
    expect(Number(saved.goalAmount)).toBe(50.29);
    expect(saved.description).toBe('Descripción conservada al editar. '.repeat(30).trim());
    await openEditor();
    await expect(form.locator('#endDate')).toHaveValue('');
    await expect(form.locator('#videoUrl')).toHaveValue('');
    await expect(form.locator('#shortDescription')).toHaveValue('');
  });
}

for (const entry of ['/entrepreneur-campaigns', '/entrepreneur-profile'])
  for (const mode of ['create', 'edit']) {
    test(`${entry} ${mode}: pending lock, retained files, visible failure and successful retry`, async ({
      page,
      request,
    }) => {
      if (mode === 'edit') {
        const categories = await data(await request.get('/api/v1/categories'));
        // Match campaigns created through the web, including the categories pivot.
        await data(
          await request.patch(`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.draft}`, {
            headers: headers('owner'),
            data: { categoryIds: [categories[0].id] },
          }),
        );
      }
      await page.goto(entry);
      if (mode === 'create')
        await page
          .getByRole('button', {
            name: entry === '/entrepreneur-profile' ? 'Nueva campaña' : 'Lanzar campaña',
            exact: true,
          })
          .click();
      else {
        if (entry === '/entrepreneur-profile')
          await page.getByText('QA draft', { exact: true }).click();
        else
          await page
            .locator('article')
            .filter({ has: page.getByText('QA draft', { exact: true }) })
            .getByRole('button', { name: 'Vista previa', exact: true })
            .click();
        await page
          .getByRole('dialog', { name: 'QA draft', exact: true })
          .getByRole('button', { name: 'Editar', exact: true })
          .click();
      }
      await expect(
        page.getByRole('heading', {
          name: mode === 'edit' ? 'Actualizar campaña' : 'Lanzar nueva campaña',
          exact: true,
        }),
      ).toBeVisible();
      const form = page.locator('form').filter({ has: page.locator('#title') });
      const title = `Prueba ${mode} ${entry === '/entrepreneur-profile' ? 'perfil' : 'campañas'}`;
      await form.locator('#title').fill(title);
      await form.locator('#shortDescription').fill('Resumen de una campaña sintética');
      await form
        .locator('#description')
        .fill(
          'Descripción detallada de un proyecto sintético para verificar el guardado y la recuperación de formularios.',
        );
      await expect(form.locator('input[type="checkbox"]').first()).toBeAttached();
      if ((await form.locator('input[type="checkbox"]:checked').count()) === 0)
        await form
          .locator('label')
          .filter({ has: page.locator('input[type="checkbox"]') })
          .first()
          .click();
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII=',
        'base64',
      );
      await form
        .locator('#cover-upload')
        .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
      const pdf = Buffer.from(
        '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF',
      );
      await form
        .locator('input[type="file"]:not(#cover-upload)')
        .setInputFiles({ name: 'support.pdf', mimeType: 'application/pdf', buffer: pdf });
      await form
        .getByPlaceholder('Ej. Cotización oficial del proveedor')
        .fill('Justificación conservada');
      await form.getByRole('button', { name: 'Añadir documento', exact: true }).click();

      const path =
        '/api/v1/entrepreneurs/me/campaigns' + (mode === 'edit' ? '/' + f.campaigns.draft : '');
      const method = mode === 'edit' ? 'PATCH' : 'POST';
      let fail = true,
        calls = 0,
        release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**' + path, async (route) => {
        if (route.request().method() !== method) return route.continue();
        calls++;
        if (!fail) return route.continue();
        await gate;
        await route.fulfill({
          status: mode === 'edit' ? 500 : 422,
          json: { message: 'No se pudo guardar la campaña de prueba.' },
        });
      });
      await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
      const sent = page.waitForRequest(
        (request) => request.method() === method && new URL(request.url()).pathname === path,
      );
      await page.getByRole('button', { name: 'Sí, guardar', exact: true }).evaluate((button) => {
        button.click();
        button.click();
      });
      await sent;
      try {
        await expect(page.getByRole('status').filter({ hasText: 'Guardando campaña...' })).toHaveText('Guardando campaña...');
        await expect(form.locator('#title')).toBeDisabled();
        await expect(form.getByRole('button', { name: 'Descartar', exact: true })).toBeDisabled();
        await form.evaluate((node) => node.requestSubmit());
        expect(calls).toBe(1);
      } finally {
        release();
      }
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('No se pudo guardar la campaña de prueba.');
      await expect(alert).toBeFocused();
      await expect(form.locator('#title')).toHaveValue(title);
      await expect(form.locator('#cover-upload')).toHaveValue(/cover\.png$/);
      await expect(form.getByText('support.pdf', { exact: true })).toBeVisible();
      await expect(form.getByText('Justificación conservada', { exact: true })).toBeVisible();
      await expect(
        form.getByRole('button', { name: 'Guardar borrador', exact: true }),
      ).toBeEnabled();
      fail = false;
      const corrected = title + ' corregida';
      await form.locator('#title').fill(corrected);
      await form.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
      await page.getByRole('button', { name: 'Sí, guardar', exact: true }).click();
      await expect(
        page.getByRole('heading', {
          name: mode === 'edit' ? 'Actualizar campaña' : 'Lanzar nueva campaña',
          exact: true,
        }),
      ).toHaveCount(0);
      expect(calls).toBe(2);
      const listing = await data(
        await request.get('/api/v1/entrepreneurs/me/campaigns', { headers: headers('owner') }),
      );
      const saved = listing.data.filter((campaign) => campaign.title === corrected);
      expect(saved).toHaveLength(1);
      if (mode === 'edit') expect(saved[0].id).toBe(f.campaigns.draft);
      expect(saved[0].coverImageUrl).toBeTruthy();
      const documents = await data(
        await request.get(`/api/v1/entrepreneurs/me/campaigns/${saved[0].id}/documents`, {
          headers: headers('owner'),
        }),
      );
      expect(documents).toHaveLength(1);
      expect(documents[0].original_name).toBe('support.pdf');
    });
  }
