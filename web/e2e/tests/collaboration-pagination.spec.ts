import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, fixtures as f, headers, data } from './fixtures';

async function inviteToCampaigns(request: APIRequestContext, accept: boolean) {
  const owners = new Map<string, string>();
  for (const [name, id] of Object.entries(f.campaigns)) {
    const owner = name.startsWith('unverified') ? 'unverifiedOwner' : name === 'kycPending' ? 'otherOwner' : 'owner';
    owners.set(String(id), owner);
    const invitation = await data(await request.post(`/api/v1/campaigns/${id}/team/invitations`, {
      headers: headers(owner), data: { email: f.accounts.donor.email, requestId: randomUUID() },
    }), 201);
    if (accept) await data(await request.post(`/api/v1/users/me/campaign-invitations/${invitation.id}/response`, {
      headers: headers(), data: { decision: 'accepted' },
    }));
  }
  return owners;
}

async function signIn(page: Page) {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', user.token); localStorage.setItem('userId', user.id);
    localStorage.setItem('userEmail', user.email); localStorage.setItem('userRole', 'investor');
  }, f.accounts.donor);
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

test('shared campaigns recover the preceding page after the last membership on page two is removed', async ({ page, request }) => {
  const owners = await inviteToCampaigns(request, true);
  await signIn(page); await page.goto('/shared-campaigns');
  await expect(page.locator('main article')).toHaveCount(12);
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(1);
  const href = await page.locator('main article a').getAttribute('href');
  const campaignId = href!.split('/').at(-1)!;
  await data(await request.delete(`/api/v1/campaigns/${campaignId}/team/members/${f.accounts.donor.id}`, { headers: headers(owners.get(campaignId)!) }));
  const remaining = await data(await request.get('/api/v1/users/me/shared-campaigns', { headers: headers() }));
  expect(remaining.meta.totalItems).toBe(12);
  await page.getByRole('button', { name: 'Actualizar campañas', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(12);
  await expect(page.getByText(/No tienes campañas compartidas/)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Páginas de campañas compartidas', exact: true })).toHaveCount(0);
});

test('invitation inbox recovers after deletion removes its last page and retry handles a failure fetching page one', async ({ page, request }) => {
  await inviteToCampaigns(request, false);
  await signIn(page); await page.goto('/campaign-invitations');
  await expect(page.locator('main article')).toHaveCount(12);
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(1);
  const lastPage = await data(await request.get('/api/v1/users/me/campaign-invitations?page=2&limit=12', { headers: headers() }));
  await data(await request.delete(`/api/v1/admin/campaigns/${lastPage.data[0].campaignId}`, { headers: headers('admin') }));
  let fail = true;
  await page.route('**/users/me/campaign-invitations?*', route => {
    const requestedPage = new URL(route.request().url()).searchParams.get('page');
    return fail && requestedPage === '1' ? route.fulfill({ status: 500, json: { message: 'Temporary query failure' } }) : route.continue();
  });
  await page.getByRole('button', { name: 'Actualizar invitaciones', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText('No tienes invitaciones a equipos.', { exact: true })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.locator('main article')).toHaveCount(12);
  await expect(page.getByRole('navigation', { name: 'Páginas de invitaciones recibidas', exact: true })).toHaveCount(0);
});

for (const view of [
  { path: '/shared-campaigns', endpoint: 'shared-campaigns', accept: true, refresh: 'Actualizar campañas', empty: /No tienes campañas compartidas/ },
  { path: '/campaign-invitations', endpoint: 'campaign-invitations', accept: false, refresh: 'Actualizar invitaciones', empty: /No tienes invitaciones a equipos/ },
]) {
  test(`${view.path}: removing all results while on page two reaches the real empty first page`, async ({ page, request }) => {
    await inviteToCampaigns(request, view.accept);
    await signIn(page); await page.goto(view.path);
    await expect(page.locator('main article')).toHaveCount(12);
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await expect(page.locator('main article')).toHaveCount(1);
    for (const id of Object.values(f.campaigns)) {
      await data(await request.delete(`/api/v1/admin/campaigns/${id}`, { headers: headers('admin') }));
    }
    const reads: number[] = [];
    await page.route(`**/users/me/${view.endpoint}?*`, route => {
      reads.push(Number(new URL(route.request().url()).searchParams.get('page')));
      return route.continue();
    });
    await page.getByRole('button', { name: view.refresh, exact: true }).click();
    await expect(page.getByText(view.empty)).toBeVisible();
    await expect(page.locator('main article')).toHaveCount(0);
    await expect.poll(() => reads).toEqual([2, 1]);
    await page.getByRole('button', { name: view.refresh, exact: true }).click();
    await expect.poll(() => reads).toEqual([2, 1, 1]);
  });
}
