import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
registerHooks({ resolve(specifier, context, next) {
  return next(specifier.endsWith('/public-campaigns.api') ? specifier + '.ts' : specifier, context);
} });
let requests, root, container, state;
const originalAdapter = axios.defaults.adapter;
axios.defaults.adapter = config => new Promise((resolve, reject) => {
  const query = new URL(config.url, 'http://localhost').searchParams;
  requests.push({ config, query,
    succeed: (rows = [{ id: query.get('q'), title: query.get('q') }]) => resolve({
      config, status: 200, statusText: 'OK', headers: {}, data: { data: { data: rows, meta: {} } },
    }),
    fail: () => reject(new axios.AxiosError('Unavailable', 'ERR_NETWORK', config)),
  });
});
const { useCampaignSuggestions } = await import('../src/hooks/useCampaignSuggestions.ts');
function Search({ text, enabled, location }) { state = useCampaignSuggestions(text, enabled, location); return null; }
const render = (text, enabled = true, location = 'catalog') => act(async () => root.render(createElement(Search, { text, enabled, location })));
const tick = t => act(async () => t.mock.timers.tick(300));
beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  requests = []; container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });

test('debounce uses the latest normalized term and clearing a short query cancels its timer', async t => {
  await render('a'); await tick(t); assert.equal(requests.length, 0); assert.equal(state.open, false);
  await render('old'); await act(async () => t.mock.timers.tick(299)); assert.equal(requests.length, 0);
  await render('  new  '); await tick(t);
  assert.equal(requests.length, 1); assert.equal(requests[0].query.get('q'), 'new');
  assert.equal(requests[0].query.get('limit'), '5'); assert.equal(requests[0].config.timeout, 15000);
  await act(async () => requests[0].succeed()); assert.deepEqual(state.suggestions.map(row => row.id), ['new']);
  await render('waiting'); await render(' '); await tick(t);
  assert.equal(requests.length, 1); assert.equal(state.loading, false); assert.deepEqual(state.suggestions, []);
});

for (const result of ['succeed', 'fail']) {
  test(`an old ${result} cannot stop a newer spinner or replace its suggestions`, async t => {
    await render('old'); await tick(t); const old = requests[0];
    await render('new'); await tick(t); const current = requests[1];
    assert.equal(old.config.signal.aborted, true);
    await act(async () => old[result]());
    assert.equal(state.loading, true); assert.equal(state.error, null); assert.deepEqual(state.suggestions, []);
    await act(async () => current.succeed());
    assert.equal(state.loading, false); assert.deepEqual(state.suggestions.map(row => row.id), ['new']);
  });
}

for (const change of ['clear', 'close', 'navigate']) {
  test(`${change} cancels in-flight results and a new search can recover`, async t => {
    await render('pending'); await tick(t); const old = requests[0];
    await render(change === 'clear' ? '' : 'pending', change === 'clear', change === 'navigate' ? 'other' : 'catalog');
    assert.equal(old.config.signal.aborted, true); assert.equal(state.loading, false); assert.equal(state.open, false);
    await act(async () => old.succeed()); assert.deepEqual(state.suggestions, []); assert.equal(state.open, false);
    await render('pending'); await tick(t); await act(async () => requests[1].succeed());
    assert.equal(state.open, true); assert.deepEqual(state.suggestions.map(row => row.id), ['pending']);
  });
}

test('errors remain distinct from empty results and retry uses the same term', async t => {
  await render('term'); await tick(t); await act(async () => requests[0].fail());
  assert.ok(state.error); assert.equal(state.loading, false); assert.equal(state.open, true);
  await act(async () => state.retry()); assert.equal(state.loading, true); assert.equal(state.error, null);
  await tick(t); assert.equal(requests[1].query.get('q'), 'term');
  await act(async () => requests[1].succeed([]));
  assert.equal(state.error, null); assert.equal(state.loading, false); assert.deepEqual(state.suggestions, []);
});

test('unmount aborts a pending request and late completion cannot update another search', async t => {
  await render('old'); await tick(t); const old = requests[0];
  await act(async () => root.render(null)); assert.equal(old.config.signal.aborted, true);
  await render('new'); await tick(t); await act(async () => requests[1].succeed());
  await act(async () => old.succeed()); assert.deepEqual(state.suggestions.map(row => row.id), ['new']);
});
