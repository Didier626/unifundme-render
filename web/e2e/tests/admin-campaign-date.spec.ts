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

for (const entry of ['/admin/campaigns', '/admin/campaigns/review']) {
  for (const closingDate of [null, '2099-12-20T16:00:00Z']) {
    test(`${entry}: displays ${closingDate ?? 'an indefinite closing date'} from stored campaign data`, async ({ page, request }) => {
      const path = `/api/v1/entrepreneurs/me/campaigns/${f.campaigns.draft}`;
      // Exercise deletion of an existing date through the same API used by the web editor.
      await data(await request.patch(path, {
        headers: headers('owner'), data: { endDate: closingDate },
      }));
      if (entry.endsWith('/review')) {
        await data(await request.post(path + '/submit-for-review', { headers: headers('owner') }));
      }
      const stored = await data(await request.get(`/api/v1/admin/campaigns/${f.campaigns.draft}`, {
        headers: headers('admin'),
      }));
      if (closingDate === null) expect(stored.end_date).toBeNull();
      else expect(Date.parse(stored.end_date)).toBe(Date.parse(closingDate));

      await page.goto(entry);
      await page.getByRole('row').filter({ has: page.getByText('QA draft', { exact: true }) })
        .getByTitle(entry.endsWith('/review') ? 'Revisar documentación' : 'Previsualizar campaña', { exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'QA draft', exact: true });
      const deadline = dialog.getByText('Fecha límite', { exact: true }).locator('..');
      const expected = closingDate === null ? 'Indefinida' : await page.evaluate(value =>
        new Date(value).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }), closingDate);
      await expect(deadline).toHaveText('Fecha límite' + expected);
    });
  }
}
