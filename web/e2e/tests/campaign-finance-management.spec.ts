import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test, expect, fixtures as f, headers, data, invest } from './fixtures';

const base = `/api/v1/entrepreneurs/me/campaigns/${f.campaigns.published}`;

async function session(page: Page, account: 'owner' | 'admin' = 'owner') {
  await page.addInitScript(({ user, account }) => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', account === 'admin' ? 'admin' : 'entrepreneur');
    if (account === 'admin') localStorage.setItem('adminAccessLevel', 'admin');
  }, { user: f.accounts[account], account });
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

async function openMovements(page: Page, entry: string) {
  await page.goto(entry);
  if (entry === '/entrepreneur-profile') {
    await page.getByRole('button', { name: 'Finanzas', exact: true }).click();
    await page.getByLabel('Campaña para estadísticas financieras').selectOption(f.campaigns.published);
  } else {
    await page.locator('article').filter({ has: page.getByText('QA published', { exact: true }) })
      .getByRole('button', { name: 'Vista previa', exact: true }).click();
    await page.getByRole('button', { name: 'Movimientos financieros', exact: true }).click();
  }
  return page.getByRole('region', { name: 'Movimientos financieros', exact: true });
}

for (const entry of ['/entrepreneur-profile', '/entrepreneur-campaigns']) {
  test(`${entry}: a receipt retry keeps the confirmed movement and corrections respect audit restrictions`, async ({ page, request }) => {
    await invest(request, 100);
    await session(page);
    const manager = await openMovements(page, entry);
    const automatic = manager.getByRole('article', { name: 'Aporte de financiamiento', exact: true });
    await expect(automatic).toBeVisible();
    await expect(automatic.getByRole('button', { name: 'Corregir movimiento' })).toHaveCount(0);
    await manager.getByRole('button', { name: 'Registrar movimiento', exact: true }).click();
    const form = manager.getByRole('form', { name: 'Registrar movimiento financiero' });
    await form.getByLabel('Fecha', { exact: true }).fill('2026-11-20');
    await form.getByLabel('Concepto', { exact: true }).fill('Materiales de laboratorio');
    await form.getByLabel('Categoría', { exact: true }).fill('Materiales');
    await form.getByLabel('Monto', { exact: true }).fill('120.50');
    await form.getByLabel(/Comprobante PDF/).setInputFiles({ name: 'recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nrecibo de prueba\n%%EOF') });
    let failReceipt = true;
    let creations = 0;
    await page.route('**' + base + '/financial-movements', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      creations++;
      if (creations === 1) {
        await route.fetch();
        return route.abort();
      }
      return route.continue();
    });
    await page.route('**/financial-movements/*/receipt', route => failReceipt
      ? route.fulfill({ status: 500, json: { message: 'Temporalmente indisponible' } }) : route.continue());
    await form.getByRole('button', { name: 'Guardar movimiento', exact: true }).click();
    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByLabel('Concepto', { exact: true })).toHaveValue('Materiales de laboratorio');
    await form.getByRole('button', { name: 'Guardar movimiento', exact: true }).click();
    await expect(form.getByRole('status')).toContainText('ya están guardados');
    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByLabel('Concepto', { exact: true })).toHaveValue('Materiales de laboratorio');
    failReceipt = false;
    await form.getByRole('button', { name: 'Reintentar comprobante', exact: true }).click();
    await expect(form).toHaveCount(0);
    expect(creations).toBe(2);
    const rows = await data(await request.get(base + '/financial-movements', { headers: headers('owner') }));
    const stored = rows.data.find((row: { concept: string }) => row.concept === 'Materiales de laboratorio');
    expect(rows.data.filter((row: { concept: string }) => row.concept === 'Materiales de laboratorio')).toHaveLength(1);
    expect(stored.amount).toBe(120.5);
    expect(stored.receiptUrl).toBeTruthy();
    await data(await request.post(`/api/v1/admin/financial-movements/${stored.id}/review`, {
      headers: headers('admin'), data: { action: 'approve', version: stored.version },
    }));
    await manager.getByRole('button', { name: 'Actualizar movimientos' }).click();
    const row = manager.getByRole('article', { name: 'Materiales de laboratorio', exact: true });
    await expect(row).toContainText('Verificado');
    await expect(row.getByRole('button', { name: 'Retirar movimiento' })).toHaveCount(0);
    await row.getByRole('button', { name: 'Corregir movimiento' }).click();
    const edit = manager.getByRole('form', { name: 'Corregir movimiento financiero' });
    await expect(edit.getByLabel('Monto', { exact: true })).toBeDisabled();
    await edit.getByLabel('Notas', { exact: true }).fill('Comprobante revisado con proveedor');
    let failEdit = true;
    await page.route(`**/financial-movements/${stored.id}`, route => route.request().method() === 'PATCH' && failEdit
      ? route.fulfill({ status: 500, json: {} }) : route.continue());
    await edit.getByRole('button', { name: 'Guardar movimiento' }).click();
    await expect(edit.getByRole('alert')).toBeVisible();
    await expect(edit.getByLabel('Notas', { exact: true })).toHaveValue('Comprobante revisado con proveedor');
    failEdit = false;
    await edit.getByRole('button', { name: 'Guardar movimiento' }).click();
    await expect(edit).toHaveCount(0);
    await expect(row).toContainText('Pendiente de revisión');
    await expect(row.getByRole('button', { name: 'Retirar movimiento' })).toHaveCount(0);
    await row.getByRole('button', { name: 'Ver historial' }).click();
    await expect(row).toContainText('Revisión administrativa');
    await expect(row).toContainText('Datos corregidos');
  });
}

test('profile finance charts stack at desktop and mobile widths with an accurate empty state', async ({ page, request }) => {
  await session(page);
  const openFinance = async () => {
    await page.getByRole('button', { name: 'Finanzas', exact: true }).click();
    await page.getByLabel('Campaña para estadísticas financieras').selectOption(f.campaigns.published);
  };
  await page.goto('/entrepreneur-profile');
  await openFinance();
  const evolution = page.getByRole('region', { name: 'Evolución de recaudación', exact: true });
  const breakdown = page.getByRole('region', { name: 'Desglose de ingresos', exact: true });
  await expect(breakdown.getByText('Aún no hay aportes para desglosar.')).toBeVisible();
  await expect(breakdown.getByText('Bs. 100', { exact: true })).toHaveCount(0);

  await invest(request, 100);
  await page.reload();
  await openFinance();
  await expect(breakdown.getByRole('listitem')).toContainText('Sin recompensa');
  await expect(breakdown.getByRole('listitem')).toContainText('Bs. 100');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const [first, second] = await Promise.all([evolution.boundingBox(), breakdown.boundingBox()]);
    expect(Math.abs(first!.x - second!.x)).toBeLessThan(1);
    expect(Math.abs(first!.width - second!.width)).toBeLessThan(1);
    expect(second!.y).toBeGreaterThan(first!.y + first!.height);
    await expect.poll(() => breakdown.evaluate(region => {
      const sector = region.querySelector('svg .recharts-sector');
      const chart = sector?.closest('svg');
      if (!sector || !chart) return false;
      const circle = sector.getBoundingClientRect();
      const svg = chart.getBoundingClientRect();
      return circle.width > 0 && circle.left >= svg.left && circle.right <= svg.right;
    })).toBe(true);
  }
});

test('finance errors recover and the initial projection uses the selected campaign dates', async ({ page, request }) => {
  await invest(request, 100);
  await session(page);
  await page.clock.setFixedTime(new Date('2026-11-29T12:00:00Z'));
  await page.route('**/entrepreneurs/me/campaigns?**', async route => {
    const response = await route.fetch();
    const json = await response.json();
    const rows = json.data.data;
    const selected = rows.find((row: { id: string }) => row.id === f.campaigns.published);
    selected.startDate = '2026-11-19T12:00:00Z';
    selected.createdAt = selected.startDate;
    json.data.data = [selected, ...rows.filter((row: { id: string }) => row.id !== selected.id)];
    await route.fulfill({ response, json });
  });
  let fail = true;
  await page.route(`**/campaigns/${f.campaigns.published}/financial-progress`, route => fail
    ? route.fulfill({ status: 500, json: {} }) : route.continue());
  await page.goto('/entrepreneur-profile');
  await page.getByRole('button', { name: 'Finanzas', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudieron cargar las métricas');
  await expect(page.getByText(/Crea tu primera campaña/)).toHaveCount(0);
  fail = false;
  await page.getByRole('alert').getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByText('A este ritmo alcanzarás el 100% en aproximadamente 90 días')).toBeVisible();
  await page.getByLabel('Campaña para estadísticas financieras').selectOption(f.campaigns.draft);
  await expect(page.getByText('A este ritmo alcanzarás el 100% en aproximadamente 90 días')).toHaveCount(0);
});

test('movement queries recover, paginate and retain deletion history after a lost response', async ({ page, request }) => {
  const created = [];
  for (let index = 0; index < 11; index++) {
    created.push(await data(await request.post(base + '/financial-movements', {
      headers: headers('owner'), data: {
        type: 'expense', concept: 'Gasto de ejecución ' + index, category: 'Materiales', amount: 10, movementDate: '2026-11-20',
      },
    }), 201));
  }
  await session(page);
  let fail = true;
  await page.route('**' + base + '/financial-movements?**', route => fail
    ? route.fulfill({ status: 500, json: {} }) : route.continue());
  const manager = await openMovements(page, '/entrepreneur-campaigns');
  await expect(manager.getByRole('alert')).toBeVisible();
  await expect(manager.getByText('No hay movimientos con este filtro.')).toHaveCount(0);
  fail = false;
  await manager.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(manager.getByRole('article')).toHaveCount(10);
  const pagination = manager.getByRole('navigation', { name: 'Páginas de movimientos' });
  const next = pagination.getByRole('button', { name: 'Siguiente', exact: true });
  const tooltip = pagination.getByText('Siguiente', { exact: true });
  await expect(next).toHaveText('');
  await expect(next.locator('svg')).toBeVisible();
  expect((await next.boundingBox())!.width).toBeLessThanOrEqual(36);
  await expect(tooltip).toBeHidden();
  await next.hover();
  await expect(tooltip).toBeVisible();
  await manager.getByRole('heading', { name: 'Movimientos de ejecución financiera' }).hover();
  await next.focus();
  await expect(tooltip).toBeVisible();
  await next.click();
  await expect(manager.getByRole('article')).toHaveCount(1);
  const concept = await manager.getByRole('article').getByRole('heading').innerText();
  const stored = created.find(row => row.concept === concept)!;
  let deletionCalls = 0;
  await page.route(`**/financial-movements/${stored.id}`, async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    deletionCalls++;
    if (deletionCalls === 1) {
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });
  page.once('dialog', dialog => dialog.accept());
  await manager.getByRole('button', { name: 'Retirar movimiento', exact: true }).click();
  await expect(manager.getByRole('alert')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await manager.getByRole('button', { name: 'Retirar movimiento', exact: true }).click();
  await expect(manager.getByText('Página 1 de 1')).toBeVisible();
  await expect(pagination).toHaveCount(0);
  const history = await data(await request.get(base + `/financial-movements/${stored.id}/history`, { headers: headers('owner') }));
  expect(history.filter((row: { action: string }) => row.action === 'deleted')).toHaveLength(1);
  await manager.getByLabel('Tipo de movimiento').selectOption('income');
  await expect(manager.getByText('No hay movimientos con este filtro.')).toBeVisible();
  await expect(manager.getByText('Página 1 de 1')).toHaveCount(0);
});

test('the owner withdraws part of a closed campaign from Finanzas and can retry a lost response', async ({ page, request }) => {
  for (const role of ['donor', 'otherDonor']) {
    for (const amount of [250, 250]) {
      await data(await request.post('/api/v1/investments', {
        headers: headers(role), data: { campaignId: f.campaigns.published, amount },
      }), 201);
    }
  }
  await session(page);
  await openMovements(page, '/entrepreneur-profile');
  const section = page.getByRole('region', { name: 'Retiros de campaña' });
  await expect(section.getByText(/La campaña ya alcanzó su meta/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Retirar fondos' })).toHaveCount(0);
  await section.getByRole('button', { name: 'Finalizar campaña', exact: true }).click();
  await expect(section.getByText(/el cierre será definitivo/)).toBeVisible();
  await section.getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect((await data(await request.get(base, { headers: headers('owner') }))).status).toBe('funded');
  await section.getByRole('button', { name: 'Finalizar campaña', exact: true }).click();
  await section.getByRole('button', { name: 'Sí, finalizar campaña', exact: true }).click();
  await section.getByRole('button', { name: 'Retirar fondos' }).click();
  const form = section.getByRole('form', { name: 'Retiro simulado' });
  await form.getByLabel(/Monto a retirar/).fill('250,50');

  let lost = false;
  await page.route('**' + base + '/withdrawals', async route => {
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost = true;
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    return route.abort();
  });
  await form.getByRole('button', { name: 'Confirmar retiro simulado' }).click();
  await expect(form.getByRole('alert')).toContainText('No se pudo confirmar el resultado');
  await form.getByRole('button', { name: 'Reintentar el retiro' }).click();
  await expect(section.getByRole('status')).toContainText('retiro simulado', { ignoreCase: true });
  await expect(section.getByRole('listitem')).toHaveCount(1);
  await expect(section.getByText('Disponible para retirar').locator('..')).toContainText('749,50');
  const movements = page.getByRole('region', { name: 'Movimientos financieros', exact: true });
  await movements.getByLabel('Tipo de movimiento').selectOption('transfer');
  await expect(movements.getByRole('article', { name: 'Retiro simulado de campaña' })).toContainText('Transferencia simulada');
  const summary = await data(await request.get(base + '/withdrawals', { headers: headers('owner') }));
  expect(summary.raisedCents).toBe(100000);
  expect(summary.availableCents).toBe(74950);
  expect(summary.withdrawals).toHaveLength(1);
});

test('an administrator opens a milestone disbursement from the notice and the owner sees the transfer', async ({ baseURL, browser, page, request }) => {
  const campaignId = f.campaigns.draft;
  const ownerBase = `/api/v1/entrepreneurs/me/campaigns/${campaignId}`;
  const adminBase = `/api/v1/admin/campaigns/${campaignId}`;
  await data(await request.patch(ownerBase, { headers: headers('owner'), data: {
    goalAmount: 100,
    disbursementPlan: [{ title: 'Compra de material', purpose: 'Comprar insumos para el taller.', expectedEvidence: 'Acta de recepción', amountCents: 4000 }],
  } }));
  await data(await request.post(ownerBase + '/submit-for-review', { headers: headers('owner') }));
  await data(await request.patch(adminBase + '/status', { headers: headers('admin'), data: { status: 'approved' } }));
  await data(await request.post(ownerBase + '/publish', { headers: headers('owner') }));
  await data(await request.post('/api/v1/investments', { headers: headers(), data: { campaignId, amount: 100 } }), 201);
  await session(page);
  await page.goto('/entrepreneur-profile');
  await page.getByRole('button', { name: 'Finanzas', exact: true }).click();
  await page.getByLabel('Campaña para estadísticas financieras').selectOption(campaignId);
  const plan = page.getByRole('region', { name: 'Desembolsos por hitos' });
  await plan.getByRole('button', { name: 'Solicitar desembolso' }).click();
  await plan.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(plan.getByText('Pendiente de revisión')).toBeVisible();

  const context = await browser.newContext({ baseURL });
  try {
    const admin = await context.newPage();
    await session(admin, 'admin');
    await admin.goto('/admin/notifications');
    await expect(admin.getByRole('heading', { name: 'Centro de notificaciones', exact: true }).locator('..').locator('svg')).toHaveCount(0);
    await admin.getByRole('heading', { name: 'Solicitud de desembolso por hito', exact: true }).click();
    const linkedStage = admin.getByRole('dialog').getByRole('article', { name: 'Compra de material' });
    await expect(linkedStage).toBeFocused();
    admin.once('dialog', dialog => dialog.accept());
    await linkedStage.getByRole('button', { name: 'Aprobar desembolso' }).click();
    await expect(admin.getByRole('region', { name: 'Desembolsos por hitos' }).getByText('Desembolsado', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
  const movements = page.getByRole('region', { name: 'Movimientos financieros', exact: true });
  await movements.getByLabel('Tipo de movimiento').selectOption('transfer');
  const transfer = movements.getByRole('article', { name: 'Desembolso por hito' });
  await expect(transfer).toContainText('Compra de material');
  await expect(transfer).toContainText('40,00');
  await page.goto(`/campaign/${campaignId}?tab=transparencia`);
  await expect(page.getByRole('region', { name: 'Plan de desembolsos por hitos' })).toContainText('Acta de recepción');
});

test('public financial audit shows fundraising without an estimated commission', async ({ page }) => {
  await page.goto(`/campaign/${f.campaigns.published}?tab=transparencia`);
  await page.getByRole('button', { name: 'Auditoría y movimientos' }).click();
  await expect(page.getByText('Evolución de recaudación', { exact: true })).toBeVisible();
  await expect(page.getByText(/Comisión de plataforma|Fondo neto para el emprendedor/)).toHaveCount(0);
});

for (const role of ['owner', 'admin'] as const) {
  test(`${role}: downloads actual PDF and CSV reports and recovers from generation errors`, async ({ page, request }) => {
    const contribution = await data(await invest(request, 100), 201);
    await session(page, role);
    await page.goto(role === 'admin' ? '/admin/campaigns' : '/entrepreneur-campaigns');
    if (role === 'admin') {
      await page.getByRole('row').filter({ has: page.getByText('QA published', { exact: true }) })
        .getByTitle('Previsualizar campaña', { exact: true }).click();
    } else {
      await page.locator('article').filter({ has: page.getByText('QA published', { exact: true }) })
        .getByRole('button', { name: 'Vista previa', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Reportes', exact: true }).click();
    if (role === 'admin') await expect(page.getByRole('button', { name: 'Movimientos financieros', exact: true })).toHaveCount(0);
    const reports = page.getByRole('region', { name: 'Reportes de campaña' });
    let fail = true;
    await page.route('**/report?**', route => fail ? route.fulfill({ status: 500, json: {} }) : route.continue());
    await reports.getByRole('button', { name: 'Descargar reporte PDF' }).click();
    await expect(reports.getByRole('alert')).toBeVisible();
    fail = false;
    for (const format of ['pdf', 'csv']) {
      const download = page.waitForEvent('download');
      await reports.getByRole('button', { name: `Descargar reporte ${format.toUpperCase()}` }).click();
      const file = await download;
      const bytes = await readFile((await file.path())!);
      if (format === 'pdf') expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      else expect(bytes.toString('utf8')).toContain(contribution.ticket.id);
      await expect(reports.getByRole('alert')).toHaveCount(0);
    }
  });
}
