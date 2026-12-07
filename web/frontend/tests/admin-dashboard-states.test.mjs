import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = { getItem: () => 'admin-token' };
const { createRoot } = await import('react-dom/client');
const layout = new URL('./__dashboard_layout.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/AdminLayout')) return { url: layout, shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(specifier + extension, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === layout) return { format: 'module', shortCircuit: true, source: 'export function AdminLayout({children}) { return children; }' };
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
const stats = '/admin/dashboard-stats';
const campaigns = '/admin/campaigns/pending';
const kyc = '/admin/kyc/pending';
const audit = '/admin/financial-audit/summary';
const groups = [
  { url: stats, region: 'Estadísticas generales', expected: /Usuarios totales100.*Campañas totales8.*Total donado\s*Bs\. 250/, forbidden: /Usuarios totales|Bs\. 0/ },
  { url: campaigns, region: 'Propuestas de campaña recientes', expected: /Propuesta confirmada/, forbidden: /No hay propuestas|Propuesta confirmada/ },
  { url: kyc, region: 'Verificaciones KYC pendientes', expected: /Hay 2 solicitudes/, forbidden: /Hay \d+ solicitudes/ },
  { url: audit, region: 'Auditoría de gastos y evidencias', expected: /Hay 7 movimientos/, forbidden: /Hay \d+ movimientos/ },
];
const originalAdapter = axios.defaults.adapter;
let failures, gates, rows, calls, root, container;
axios.defaults.adapter = async config => {
  assert.equal(config.headers.Authorization, 'Bearer admin-token');
  calls.push({ url: config.url, params: config.params });
  const failure = failures[config.url];
  if (gates[config.url]) await gates[config.url].promise;
  if (failure != null) throw new axios.AxiosError('Synthetic failure', 'ERR_BAD_RESPONSE', config, null,
    failure ? { status: failure, data: { message: 'INTERNAL DETAILS' } } : undefined);
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data: rows[config.url] } };
};
const { AdminDashboardPage } = await import('../src/pages/admin/AdminDashboardPage.tsx');
beforeEach(() => {
  failures = {}; gates = {}; calls = [];
  rows = {
    [stats]: { totalUsers: 100, totalCampaigns: 8, totalFunded: 250 },
    [campaigns]: { data: [{ id: 'campaign', title: 'Propuesta confirmada', goal_amount: 1000 }], meta: { totalItems: 8 } },
    [kyc]: [{ id: 'first' }, { id: 'second' }],
    [audit]: { pendingCount: 4, flaggedCount: 3 },
  };
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const mount = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(AdminDashboardPage))));
const region = group => container.querySelector(`[aria-label="${group.region}"]`);
const retry = group => act(async () => {
  const button = region(group).querySelector('button');
  assert.equal(button.textContent, 'Reintentar');
  button.click();
});
const checkOtherGroups = failed => {
  for (const group of groups.filter(group => group.url !== failed.url)) assert.match(region(group).textContent, group.expected);
};

for (const group of groups) {
  for (const status of [0, 500, 401, 403]) {
    test(`${group.url}: ${status} affects only its indicators and offers recovery`, async () => {
      failures[group.url] = status;
      await mount();
      assert.ok(region(group).querySelector('[role="alert"]'));
      assert.doesNotMatch(region(group).textContent, group.forbidden);
      assert.doesNotMatch(region(group).textContent, /INTERNAL DETAILS/);
      checkOtherGroups(group);
      if (group.url === campaigns) assert.match(container.textContent, /Cantidad de propuestas no disponible/);
      if (status === 401) {
        assert.ok(region(group).querySelector('a[href="/login"]'));
      } else {
        if (status === 403) assert.match(region(group).textContent, /No tienes permisos/);
        const before = calls.filter(call => call.url !== group.url).length;
        failures[group.url] = null;
        await retry(group);
        assert.match(region(group).textContent, group.expected);
        assert.equal(container.querySelector('[role="alert"]'), null);
        assert.equal(calls.filter(call => call.url !== group.url).length, before);
        if (group.url === campaigns) assert.match(container.textContent, /Hay 8 propuestas/);
      }
    });
  }
  test(`${group.url}: a pending request never implies zero or an empty inbox`, async () => {
    let release;
    gates[group.url] = { promise: new Promise(resolve => { release = resolve; }) };
    await mount();
    assert.ok(region(group).querySelector('[role="status"]'));
    assert.doesNotMatch(region(group).textContent, group.forbidden);
    checkOtherGroups(group);
    await act(async () => release());
    assert.match(region(group).textContent, group.expected);
  });
}

test('successful zero indicators and an empty inbox remain valid server results', async () => {
  rows[stats] = { totalUsers: 0, totalCampaigns: 0, totalFunded: 0 };
  rows[campaigns] = { data: [], meta: { totalItems: 0 } };
  rows[kyc] = [];
  rows[audit] = { pendingCount: 0, flaggedCount: 0 };
  await mount();
  assert.match(region(groups[0]).textContent, /Usuarios totales0.*Campañas totales0.*Total donado\s*Bs\. 0/);
  assert.match(container.textContent, /Hay 0 propuestas/);
  assert.match(region(groups[1]).textContent, /No hay propuestas/);
  assert.match(region(groups[2]).textContent, /Hay 0 solicitudes/);
  assert.match(region(groups[3]).textContent, /Hay 0 movimientos/);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

test('all four failures remain independent when one retry succeeds and another fails again', async () => {
  for (const group of groups) failures[group.url] = 500;
  await mount();
  assert.equal(container.querySelectorAll('[role="alert"]').length, 4);
  await retry(groups[0]);
  assert.equal(container.querySelectorAll('[role="alert"]').length, 4);
  failures[stats] = null;
  await retry(groups[0]);
  assert.match(region(groups[0]).textContent, groups[0].expected);
  assert.equal(container.querySelectorAll('[role="alert"]').length, 3);
  assert.equal(calls.filter(call => call.url === campaigns).length, 1);
});

test('campaign retry keeps its pending status and preview pagination parameters', async () => {
  failures[campaigns] = 500;
  await mount();
  failures[campaigns] = null;
  await retry(groups[1]);
  assert.deepEqual(calls.filter(call => call.url === campaigns).map(call => call.params), [
    { page: 1, limit: 3, q: undefined, status: 'pending_review' },
    { page: 1, limit: 3, q: undefined, status: 'pending_review' },
  ]);
});
