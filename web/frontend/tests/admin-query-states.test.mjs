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
const layout = new URL('./__admin_query_layout.mjs', import.meta.url).href;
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
const originalAdapter = axios.defaults.adapter;
let failures, rows, calls, gates, container, root;
const deferred = () => {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
};
axios.defaults.adapter = async config => {
  const url = config.url;
  calls.push({ url, params: { ...config.params } });
  const failure = failures[url];
  const payload = structuredClone(rows[url]);
  if (gates[url]) await gates[url].promise;
  if (failure != null) throw new axios.AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, null,
    failure ? { status: failure, data: { message: 'INTERNAL DETAILS' } } : undefined);
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data: payload } };
};
const { AdminCampaignsPage } = await import('../src/pages/admin/AdminCampaignsPage.tsx');
const { AdminKycPage } = await import('../src/pages/admin/AdminKycPage.tsx');
const { AdminExpensesAuditPage } = await import('../src/pages/admin/AdminExpensesAuditPage.tsx');
const campaigns = '/admin/campaigns';
const kyc = '/admin/kyc/pending';
const movements = '/admin/financial-movements';
const summary = '/admin/financial-audit/summary';
const pages = [
  { Component: AdminCampaignsPage, url: campaigns, empty: /Sin campañas/, row: 'Campaña confirmada', refresh: 'Actualizar' },
  { Component: AdminKycPage, url: kyc, empty: /¡Al día!/, row: 'kept@example.test', refresh: 'Actualizar lista' },
  { Component: AdminExpensesAuditPage, url: movements, empty: /No se encontraron movimientos/, row: 'Gasto confirmado', refresh: 'Actualizar' },
];
beforeEach(() => {
  failures = {}; calls = []; gates = {};
  rows = {
    [campaigns]: [{ id: 'campaign', title: 'Campaña confirmada', status: 'draft', created_at: '2026-11-20', goal_amount: '1000', current_amount: '0' }],
    [kyc]: [{ id: 'profile', first_name: 'Emprendedor', email: 'kept@example.test', updated_at: '2026-11-20' }],
    [movements]: { data: [{ id: 'movement', concept: 'Gasto confirmado', type: 'expense', amount: 100, currency: 'BOB', status: 'pending' }], total: 1, perPage: 10 },
    [summary]: { totalExpenses: 100, totalMovements: 1, pendingCount: 1, flaggedCount: 0, campaignsWithIrregularitiesCount: 0, expensesWithoutReceiptCount: 1 },
  };
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const mount = Component => act(async () => root.render(createElement(MemoryRouter, null, createElement(Component))));
const button = text => [...container.querySelectorAll('button')].find(node => (node.getAttribute('aria-label') || node.textContent).trim() === text);
const click = node => act(async () => { assert.ok(node); node.click(); });
const change = (node, value) => act(async () => {
  const prototype = node.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value);
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});

for (const page of pages) {
  for (const status of [0, 500, 401, 403]) {
    test(`${page.url}: initial ${status} failure is visible and recoverable`, async () => {
      failures[page.url] = status;
      await mount(page.Component);
      assert.ok(container.querySelector('[role="alert"]'));
      assert.doesNotMatch(container.textContent, page.empty);
      assert.doesNotMatch(container.textContent, /INTERNAL DETAILS|desactualizados/);
      if (status === 401) {
        assert.ok(container.querySelector('a[href="/login"]'));
      } else {
        if (status === 403) assert.match(container.textContent, /No tienes permisos/);
        failures[page.url] = null;
        await click(button('Reintentar'));
        assert.ok(container.textContent.includes(page.row));
        assert.equal(container.querySelector('[role="alert"]'), null);
      }
    });
  }
  test(`${page.url}: successful empty results have an empty state`, async () => {
    rows[page.url] = page.url === movements ? { data: [], total: 0, perPage: 10 } : [];
    await mount(page.Component);
    assert.match(container.textContent, page.empty);
    assert.equal(container.querySelector('[role="alert"]'), null);
  });
  test(`${page.url}: a failed refresh labels confirmed data and retry preserves filters`, async () => {
    await mount(page.Component);
    const search = container.querySelector('input[type="text"]');
    await change(search, page.row);
    if (page.url === movements) await click(button('Buscar'));
    const select = container.querySelector('select');
    if (select) await change(select, page.url === campaigns ? 'drafts' : 'expense');
    failures[page.url] = 500;
    await click(button(page.refresh));
    assert.match(container.textContent, /Pueden estar desactualizados/);
    assert.ok(container.textContent.includes(page.row));
    const value = select?.value;
    failures[page.url] = null;
    await click(button('Reintentar'));
    assert.equal(search.value, page.row);
    if (select) assert.equal(select.value, value);
    assert.equal(container.querySelector('[role="alert"]'), null);
    if (page.url === movements) assert.equal(calls.filter(call => call.url === movements).at(-1).params.q, page.row);
  });
  test(`${page.url}: a pending retry disables repeats and clears error only on recovery`, async () => {
    failures[page.url] = 500;
    await mount(page.Component);
    failures[page.url] = null;
    gates[page.url] = deferred();
    await click(button('Reintentar'));
    assert.equal(button('Reintentar').disabled, true);
    await act(async () => gates[page.url].resolve());
    assert.equal(container.querySelector('[role="alert"]'), null);
    assert.ok(container.textContent.includes(page.row));
  });
}

test('audit summary failure and retry do not hide movements or reset their filters', async () => {
  failures[summary] = 500;
  await mount(AdminExpensesAuditPage);
  assert.match(container.textContent, /No se pudo cargar el resumen/);
  assert.match(container.textContent, /Gasto confirmado/);
  failures[summary] = null;
  await click(button('Reintentar'));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.match(container.textContent, /Gastos reportados/);
});

test('audit filter changes ignore late failures from the previous query', async () => {
  await mount(AdminExpensesAuditPage);
  failures[movements] = 500;
  gates[movements] = deferred();
  const old = gates[movements];
  await click(button('Actualizar'));
  failures[movements] = null;
  delete gates[movements];
  await change(container.querySelector('select'), 'income');
  await act(async () => old.resolve());
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.match(container.textContent, /Gasto confirmado/);
});
