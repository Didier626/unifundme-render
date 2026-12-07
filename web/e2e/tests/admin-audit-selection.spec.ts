import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';

type Kind = 'movement' | 'budget';
type Selection = { id: string; campaignId: string; concept: string };
const dialogName = (kind: Kind) => kind === 'movement' ? 'Auditoría de movimiento financiero' : 'Auditoría presupuestaria de campaña';
const endpoint = (kind: Kind, row: Selection) => kind === 'movement'
  ? `/api/v1/admin/financial-movements/${row.id}` : `/api/v1/admin/campaigns/${row.campaignId}/financial-audit`;

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'admin');
    localStorage.setItem('adminAccessLevel', 'admin');
  }, f.accounts.admin);
});

async function seed(request: APIRequestContext): Promise<Selection[]> {
  const rows = [];
  for (const [index, campaignId] of [f.campaigns.draft, f.campaigns.rejected].entries()) {
    const letter = index === 0 ? 'A' : 'B';
    await data(await request.put(`/api/v1/entrepreneurs/me/campaigns/${campaignId}/funding-plan`, {
      headers: headers('owner'), data: { fundingPlan: [{ category: 'Presupuesto ' + letter, amount: 100 }] },
    }));
    rows.push(await data(await request.post(`/api/v1/entrepreneurs/me/campaigns/${campaignId}/financial-movements`, {
      headers: headers('owner'), data: { type: 'expense', concept: 'Gasto ' + letter, category: 'Presupuesto ' + letter, amount: 25, movementDate: '2026-11-20' },
    }), 201));
  }
  return rows;
}

async function select(page: Page, kind: Kind, concept: string) {
  const row = page.getByRole('row').filter({ has: page.getByText(concept, { exact: true }) });
  if (kind === 'movement') await row.getByRole('button', { name: 'Revisar', exact: true }).click();
  else await row.getByTitle('Auditar plan de fondos de la campaña', { exact: true }).click();
}

function detailValue(modal: Locator, kind: Kind, value: string) {
  return kind === 'movement'
    ? modal.locator('span').filter({ hasText: new RegExp('^' + value + '$') })
    : modal.getByText(value, { exact: true });
}

async function renderResponses(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

for (const kind of ['movement', 'budget'] as const) {
  for (const outcome of ['success', 'failure'] as const) {
    test(`${kind}: a delayed ${outcome} cannot replace the latest selection or its decision`, async ({ page, request }) => {
      const [a, b] = await seed(request);
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.route('**' + endpoint(kind, a), async route => {
        await held;
        if (outcome === 'failure') await route.fulfill({ status: 500, json: {} });
        else await route.continue();
      });
      await page.goto('/admin/expenses');
      await expect(page.getByText('Gasto B', { exact: true })).toBeVisible();
      const started = page.waitForRequest(req => new URL(req.url()).pathname === endpoint(kind, a));
      // Queue both selections before React commits the loading dialog.
      await page.evaluate(kind => {
        for (const concept of ['Gasto A', 'Gasto B']) {
          const row = [...document.querySelectorAll('tbody tr')].find(row => row.textContent?.includes(concept))!;
          const buttons = [...row.querySelectorAll<HTMLButtonElement>('button')];
          const button = buttons.find(button => kind === 'movement'
            ? button.textContent?.trim() === 'Revisar' : button.title === 'Auditar plan de fondos de la campaña')!;
          button.click();
        }
      }, kind);
      await started;
      const modal = page.getByRole('dialog', { name: dialogName(kind), exact: true });
      const expected = kind === 'movement' ? 'Gasto B' : 'Presupuesto B';
      await expect(detailValue(modal, kind, expected)).toBeVisible();
      const finished = page.waitForResponse(response => new URL(response.url()).pathname === endpoint(kind, a));
      release();
      await finished;
      await renderResponses(page);
      await expect(detailValue(modal, kind, expected)).toBeVisible();
      await expect(modal.getByText(kind === 'movement' ? 'Gasto A' : 'Presupuesto A', { exact: true })).toHaveCount(0);
      await expect(modal.getByRole('alert')).toHaveCount(0);
      if (kind === 'movement') {
        await modal.getByRole('button', { name: 'Confirmar dictamen' }).click();
        await expect(modal).toHaveCount(0);
        expect((await data(await request.get(endpoint(kind, b), { headers: headers('admin') }))).status).toBe('verified');
        expect((await data(await request.get(endpoint(kind, a), { headers: headers('admin') }))).status).toBe('pending');
      }
    });
  }

  test(`${kind}: closing a pending query discards its result and a new query recovers`, async ({ page, request }) => {
    const [a, b] = await seed(request);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route('**' + endpoint(kind, a), async route => { await held; await route.continue(); });
    await page.goto('/admin/expenses');
    const started = page.waitForRequest(req => new URL(req.url()).pathname === endpoint(kind, a));
    await select(page, kind, 'Gasto A');
    await started;
    const modal = page.getByRole('dialog', { name: dialogName(kind), exact: true });
    await expect(modal.getByRole('status')).toBeVisible();
    await modal.getByRole('button', { name: kind === 'movement' ? 'Cerrar revisión del movimiento' : 'Cerrar auditoría presupuestaria', exact: true }).click();
    const finished = page.waitForResponse(response => new URL(response.url()).pathname === endpoint(kind, a));
    release();
    await finished;
    await renderResponses(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await select(page, kind, b.concept);
    await expect(detailValue(modal, kind, kind === 'movement' ? 'Gasto B' : 'Presupuesto B')).toBeVisible();
  });

  test(`${kind}: failure hides detail and retry blocks duplicates until the matching response`, async ({ page, request }) => {
    const [a] = await seed(request);
    let fail = true;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let calls = 0;
    await page.route('**' + endpoint(kind, a), async route => {
      calls++;
      if (fail) return route.fulfill({ status: 500, json: {} });
      await held;
      return route.continue();
    });
    await page.goto('/admin/expenses');
    await select(page, kind, a.concept);
    const modal = page.getByRole('dialog', { name: dialogName(kind), exact: true });
    await expect(modal.getByRole('alert')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Confirmar dictamen' })).toHaveCount(0);
    fail = false;
    await modal.getByRole('button', { name: 'Reintentar', exact: true }).evaluate(button => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect(modal.getByRole('status')).toBeVisible();
    await expect.poll(() => calls).toBe(2);
    release();
    await expect(detailValue(modal, kind, kind === 'movement' ? 'Gasto A' : 'Presupuesto A')).toBeVisible();
    await expect(modal.getByRole('alert')).toHaveCount(0);
  });
}

test('pending decisions block duplicate submissions and preserve the decision after a recoverable failure', async ({ page, request }) => {
  const [a] = await seed(request);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let fail = true;
  let calls = 0;
  await page.route('**' + endpoint('movement', a) + '/review', async route => {
    calls++;
    if (fail) { await held; return route.fulfill({ status: 500, json: {} }); }
    return route.continue();
  });
  await page.goto('/admin/expenses');
  await select(page, 'movement', a.concept);
  const modal = page.getByRole('dialog', { name: dialogName('movement'), exact: true });
  await modal.getByRole('button', { name: 'Marcar observado', exact: true }).click();
  await modal.getByLabel('Notas de auditoría', { exact: true }).fill('Revisar respaldo con el propietario');
  await modal.getByRole('button', { name: 'Confirmar dictamen' }).evaluate(button => {
    (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click();
  });
  await expect(modal.getByRole('button', { name: 'Guardando...' })).toBeDisabled();
  await expect(modal.getByRole('button', { name: 'Cancelar', exact: true })).toBeDisabled();
  await expect(modal.getByRole('button', { name: 'Cerrar revisión del movimiento' })).toBeDisabled();
  await expect(modal.getByRole('button', { name: 'Aprobar / verificado', exact: true })).toBeDisabled();
  await expect(modal.getByLabel('Notas de auditoría', { exact: true })).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByLabel('Notas de auditoría', { exact: true })).toHaveValue('Revisar respaldo con el propietario');
  fail = false;
  await modal.getByRole('button', { name: 'Confirmar dictamen' }).click();
  await expect(modal).toHaveCount(0);
  const saved = await data(await request.get(endpoint('movement', a), { headers: headers('admin') }));
  expect(saved.status).toBe('flagged');
  expect(saved.reviewNotes).toBe('Revisar respaldo con el propietario');
});

test('a stale decision requires reloading the current version before another submission', async ({ page, request }) => {
  const [a] = await seed(request);
  await page.goto('/admin/expenses');
  await select(page, 'movement', a.concept);
  const modal = page.getByRole('dialog', { name: dialogName('movement'), exact: true });
  await expect(modal.getByRole('button', { name: 'Confirmar dictamen' })).toBeVisible();
  await data(await request.post(endpoint('movement', a) + '/review', { headers: headers('admin'), data: { action: 'approve', version: 1 } }));
  await modal.getByRole('button', { name: 'Confirmar dictamen' }).click();
  await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Confirmar dictamen' })).toHaveCount(0);
  await modal.getByRole('button', { name: 'Volver a cargar', exact: true }).click();
  await expect(modal.getByRole('alert')).toHaveCount(0);
  await expect(modal).toContainText('Revisión administrativa');
});

test('the campaign monitor exposes the review route and keeps owner actions out of administrative consultation', async ({ page }) => {
  await page.goto('/admin/campaigns');
  for (const state of ['draft', 'rejected', 'approved', 'pending_review', 'published', 'funded']) {
    await page.getByRole('row').filter({ has: page.getByText('QA ' + state, { exact: true }) })
      .getByTitle('Previsualizar campaña', { exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'QA ' + state, exact: true });
    for (const name of ['Editar', 'Enviar revisión', 'Lanzar', 'Aprobar', 'Rechazar']) {
      await expect(modal.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    if (state === 'pending_review') {
      const link = modal.getByRole('link', { name: 'Ir a revisión de campañas', exact: true });
      await expect(link).toHaveAttribute('href', '/admin/campaigns/review');
      await link.click();
      await expect(page).toHaveURL(/\/admin\/campaigns\/review$/);
      await page.goto('/admin/campaigns');
    } else await modal.getByRole('button', { name: 'Cerrar vista previa', exact: true }).click();
  }
});
