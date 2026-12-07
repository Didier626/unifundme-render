import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';

globalThis.localStorage = { getItem: () => 'admin-token' };
const originalAdapter = axios.defaults.adapter;
let campaign;
axios.defaults.adapter = async config => {
  assert.equal(config.url, '/admin/campaigns/campaign');
  assert.equal(config.headers.Authorization, 'Bearer admin-token');
  return { data: { data: { id: 'campaign', ...campaign } }, status: 200,
    statusText: 'OK', headers: {}, config };
};
const { getCampaignDetail } = await import('../src/api/admin.api.ts');
after(() => { axios.defaults.adapter = originalAdapter; });

for (const fields of [{ end_date: null }, { endDate: null }, {}, { end_date: '' }]) {
  test(`admin detail preserves an absent closing date for ${JSON.stringify(fields)}`, async () => {
    campaign = fields;
    assert.equal((await getCampaignDetail('campaign')).end_date, null);
  });
}

for (const field of ['end_date', 'endDate']) {
  test(`admin detail preserves the actual ${field} including time and offset`, async () => {
    const date = '2099-12-20T18:30:42-04:00';
    campaign = { [field]: date };
    assert.equal((await getCampaignDetail('campaign')).end_date, date);
  });
}

test('a refreshed detail reflects removal of a previously defined closing date', async () => {
  campaign = { end_date: '2099-12-20T22:00:00Z' };
  assert.equal((await getCampaignDetail('campaign')).end_date, campaign.end_date);
  campaign = { end_date: null };
  assert.equal((await getCampaignDetail('campaign')).end_date, null);
});
