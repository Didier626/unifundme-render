import { test, expect, fixtures as f, headers, data } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route =>
    route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token);
    localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email);
    localStorage.setItem('userRole', 'admin');
    localStorage.setItem('adminAccessLevel', 'admin');
  }, f.accounts.admin);
});

const groups = [
  { path: '/api/v1/admin/dashboard-stats', name: 'Estadísticas generales' },
  { path: '/api/v1/admin/campaigns/pending', name: 'Propuestas de campaña recientes' },
  { path: '/api/v1/admin/kyc/pending', name: 'Verificaciones KYC pendientes' },
  { path: '/api/v1/admin/financial-audit/summary', name: 'Auditoría de gastos y evidencias' },
];

for (const target of groups) {
  test(`${target.name}: failure and retry are isolated and recovery matches stored data`, async ({ page, request }) => {
    const snapshots = await Promise.all(groups.map(async group => data(await request.get(group.path, {
      headers: headers('admin'),
      params: group.path.endsWith('/pending') && group.path.includes('/campaigns/')
        ? { page: 1, limit: 3, status: 'pending_review' } : undefined,
    }))));
    const expected = [
      new RegExp(`Usuarios totales\\s*${snapshots[0].totalUsers}`),
      /QA pending_review/,
      new RegExp(`Hay ${snapshots[2].length} solicitudes`),
      new RegExp(`Hay ${snapshots[3].pendingCount + snapshots[3].flaggedCount} movimientos`),
    ];
    let fail = true;
    const calls = new Map<string, number>();
    await page.route('**/api/v1/admin/**', route => {
      const path = new URL(route.request().url()).pathname;
      calls.set(path, (calls.get(path) ?? 0) + 1);
      if (path === target.path && fail) return route.fulfill({ status: 500, json: { message: 'INTERNAL DETAILS' } });
      return route.continue();
    });
    await page.goto('/admin');
    const failed = page.getByRole('region', { name: target.name, exact: true });
    await expect(failed.getByRole('alert')).toBeVisible();
    await expect(failed).not.toContainText('INTERNAL DETAILS');
    await expect(failed).not.toContainText(expected[groups.indexOf(target)]);
    await expect(failed).not.toContainText('No hay propuestas');
    for (let index = 0; index < groups.length; index++) {
      if (groups[index] !== target) {
        await expect(page.getByRole('region', { name: groups[index].name, exact: true })).toContainText(expected[index]);
      }
    }
    const before = new Map(calls);
    fail = false;
    await failed.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(failed.getByRole('alert')).toHaveCount(0);
    await expect(failed).toContainText(expected[groups.indexOf(target)]);
    for (const group of groups) {
      expect(calls.get(group.path)).toBe((before.get(group.path) ?? 0) + (group === target ? 1 : 0));
    }
    if (target.path.includes('/campaigns/')) {
      await expect(page.getByText(`Hay ${snapshots[1].meta.totalItems} propuestas esperando auditoría y aprobación.`, { exact: true })).toBeVisible();
    }
  });
}

test('a pending financial query leaves the rest of the dashboard and navigation available', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/admin/financial-audit/summary', async route => {
    await gate;
    await route.continue();
  });
  await page.goto('/admin');
  const audit = page.getByRole('region', { name: groups[3].name, exact: true });
  try {
    await expect(audit.getByRole('status')).toContainText('Cargando resumen financiero');
    await expect(audit).not.toContainText(/Hay \d+ movimientos/);
    await expect(page.getByRole('region', { name: groups[0].name, exact: true })).toContainText('Usuarios totales');
    await expect(page.getByRole('region', { name: groups[1].name, exact: true })).toContainText('QA pending_review');
    await expect(page.getByRole('button', { name: 'Usuarios Supervisión y estados', exact: true })).toBeEnabled();
  } finally {
    release();
  }
  await expect(audit.getByRole('status')).toHaveCount(0);
  await expect(audit).toContainText(/Hay \d+ movimientos/);
});
