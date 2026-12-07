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
for (const name of ['window', 'document', 'navigator']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = { getItem: () => 'bell-filter-token' };
const { createRoot } = await import('react-dom/client');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(specifier + extension, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
const originalAdapter = axios.defaults.adapter;
let records, queries, holdNext, queryFailure, root, container;
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const notice = (id, isRead) => ({ id: String(id), title: `Aviso ${id}`, body: 'Detalle',
  isRead, typeCode: 'new_comment', actionUrl: null, createdAt: '2026-11-29T12:00:00Z' });
axios.defaults.adapter = async config => {
  let data;
  if (config.method === 'get') {
    assert.equal(config.timeout, 15000);
    queries.push(config.params);
    const unread = config.params?.unread;
    const matching = records.filter(row => unread === undefined || row.isRead === !unread);
    data = { notifications: structuredClone(matching.slice(0, 20)),
      unreadCount: records.filter(row => !row.isRead).length, total: matching.length, totalPages: Math.ceil(matching.length / 20) };
    const gate = holdNext; holdNext = null;
    const failure = queryFailure;
    if (gate) await gate.promise;
    if (failure === 'timeout') throw new axios.AxiosError('Timeout', 'ECONNABORTED', config);
    if (failure !== null) throw new axios.AxiosError('INTERNAL DETAILS', failure ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK', config, null,
      failure ? { status: failure, data: { message: 'INTERNAL DETAILS' } } : undefined);
  } else {
    records = records.map(row => config.url.endsWith('/read-all') || config.url.includes('/' + row.id + '/') ? { ...row, isRead: true } : row);
    data = { unreadCount: records.filter(row => !row.isRead).length, updatedCount: 1 };
  }
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data } };
};
const { NotificationBell } = await import('../src/components/NotificationBell.tsx');
const { markAllNotificationsAsRead } = await import('../src/api/notifications.api.ts');
beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  records = [...Array.from({ length: 20 }, (_, index) => notice(index, true)), notice('antiguo', false)];
  queries = []; holdNext = null; queryFailure = null;
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const button = label => [...container.querySelectorAll('button')].find(node => node.textContent.trim() === label);
const click = node => act(async () => { assert.ok(node); node.click(); });
const mount = async () => {
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(NotificationBell))));
  await click(container.querySelector('#notification-bell-btn'));
};
const titles = () => [...container.querySelectorAll('p')].map(node => node.textContent).filter(text => text.startsWith('Aviso '));

for (const status of [0, 500, 503, 'timeout']) test(`${status}: initial failure is visible, retry is locked while pending and recovery uses confirmed data`, async () => {
  queryFailure = status;
  await mount();
  const alert = () => container.querySelector('[role="alert"]');
  assert.ok(alert());
  assert.doesNotMatch(container.textContent, /Sin notificaciones|No tienes notificaciones pendientes|Al día|No leídas \(0\)|INTERNAL DETAILS/);
  assert.match(container.textContent, /Conteo no disponible/);
  await click(button('Reintentar'));
  assert.ok(alert());
  queryFailure = null;
  const gate = deferred(); holdNext = gate;
  const count = queries.length;
  await act(async () => { button('Reintentar').click(); button('Reintentar').click(); });
  assert.equal(queries.length, count + 1);
  assert.equal(button('Reintentar').disabled, true);
  assert.match(container.querySelector('[role="status"]').textContent, /Cargando notificaciones/);
  await act(async () => gate.resolve());
  assert.equal(alert(), null);
  assert.equal(titles().length, 20);
  assert.ok(button('No leídas (1)'));
});

for (const status of [401, 403]) test(`${status}: access failures give the appropriate explanation`, async () => {
  queryFailure = status;
  await mount();
  const alert = container.querySelector('[role="alert"]');
  assert.match(alert.textContent, status === 401 ? /Tu sesión venció/ : /No tienes permisos/);
  if (status === 401) assert.ok(alert.querySelector('a[href="/login"]'));
  assert.doesNotMatch(container.textContent, /Sin notificaciones|Al día|INTERNAL DETAILS/);
});

test('poll failures preserve the last confirmed list and count with a stale notice, then recover automatically', async t => {
  await mount();
  const previous = titles();
  queryFailure = 500;
  await act(async () => t.mock.timers.tick(15000));
  assert.deepEqual(titles(), previous);
  assert.match(container.querySelector('[role="alert"]').textContent, /datos anteriores|desactualizados/);
  assert.ok(button('No leídas (1)'));
  queryFailure = null; records.unshift(notice('nuevo', false));
  await act(async () => t.mock.timers.tick(15000));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.ok(titles().includes('Aviso nuevo'));
  assert.ok(button('No leídas (2)'));
});

test('a previously empty result is marked stale after a poll failure without asserting that the user is up to date', async t => {
  records = [];
  await mount();
  assert.match(container.textContent, /Sin notificaciones/);
  queryFailure = 500;
  await act(async () => t.mock.timers.tick(15000));
  assert.match(container.querySelector('[role="alert"]').textContent, /datos anteriores/);
  assert.doesNotMatch(container.textContent, /Sin notificaciones|Al día/);
  queryFailure = null;
  await click(button('Reintentar'));
  assert.match(container.textContent, /Sin notificaciones/);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

test('filter failures never show data from the previous filter or an empty success and retry keeps the selected filter', async () => {
  await mount();
  queryFailure = 500;
  await click(button('No leídas (1)'));
  assert.deepEqual(titles(), []);
  assert.ok(container.querySelector('[role="alert"]'));
  assert.doesNotMatch(container.textContent, /datos anteriores|No tienes notificaciones pendientes/);
  queryFailure = null;
  await click(button('Reintentar'));
  assert.deepEqual(queries.at(-1), { unread: true });
  assert.deepEqual(titles(), ['Aviso antiguo']);
});

test('late errors and completion from an old filter cannot interrupt the current pending query', async () => {
  await mount();
  queryFailure = 500;
  const old = deferred(); holdNext = old;
  await click(button('No leídas (1)'));
  queryFailure = null;
  const current = deferred(); holdNext = current;
  await click(button('Todas'));
  await act(async () => old.resolve());
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.ok(container.querySelector('[role="status"]'));
  await act(async () => current.resolve());
  assert.equal(titles().length, 20);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

test('polling does not duplicate a pending retry and the query has a finite timeout', async t => {
  queryFailure = 500;
  await mount();
  queryFailure = null;
  const gate = deferred(); holdNext = gate;
  await click(button('Reintentar'));
  const count = queries.length;
  await act(async () => t.mock.timers.tick(15000));
  assert.equal(queries.length, count);
  await act(async () => gate.resolve());
  assert.equal(container.querySelector('[role="alert"]'), null);
});

test('unread query retrieves an old pending notice outside the first twenty and all omits the unread restriction', async () => {
  await mount();
  assert.equal(titles().length, 20);
  assert.ok(!titles().includes('Aviso antiguo'));
  await click(button('No leídas (1)'));
  assert.deepEqual(queries.at(-1), { unread: true });
  assert.deepEqual(titles(), ['Aviso antiguo']);
  await click(button('Todas'));
  assert.equal(queries.at(-1)?.unread, undefined);
  assert.equal(titles().length, 20);
});

test('switching filters shows loading until the matching response without an empty or previous list', async () => {
  await mount();
  const gate = deferred(); holdNext = gate;
  await click(button('No leídas (1)'));
  assert.deepEqual(titles(), []);
  assert.match(container.querySelector('[role="status"]').textContent, /Cargando notificaciones/);
  assert.doesNotMatch(container.textContent, /No tienes notificaciones pendientes/);
  await act(async () => gate.resolve());
  assert.deepEqual(titles(), ['Aviso antiguo']);
});

for (const selected of [false, true]) test(`a late response cannot replace a newer ${selected ? 'unread' : 'all'} selection or its count`, async t => {
  await mount();
  if (selected) await click(button('No leídas (1)'));
  const gate = deferred(); holdNext = gate;
  await click(button(selected ? 'Todas' : 'No leídas (1)'));
  records.push(notice('nuevo', false));
  await click(button(selected ? 'No leídas (1)' : 'Todas'));
  const current = titles();
  await act(async () => gate.resolve());
  assert.deepEqual(titles(), current);
  assert.ok(button('No leídas (2)'));
  await act(async () => t.mock.timers.tick(15000));
  assert.equal(queries.at(-1)?.unread, selected ? true : undefined);
});

test('reading an old pending notice removes it from the unread list and updates the count', async () => {
  await mount();
  await click(button('No leídas (1)'));
  await click([...container.querySelectorAll('p')].find(node => node.textContent === 'Aviso antiguo'));
  assert.equal(records.at(-1).isRead, true);
  assert.deepEqual(queries.at(-1), { unread: true });
  assert.deepEqual(titles(), []);
  assert.ok(button('No leídas (0)'));
  assert.match(container.textContent, /No tienes notificaciones pendientes/);
});

test('mark-all invalidates a delayed unread snapshot and refreshes the selected filter', async t => {
  await mount(); await click(button('No leídas (1)'));
  const gate = deferred(); holdNext = gate;
  await act(async () => t.mock.timers.tick(15000));
  await act(async () => markAllNotificationsAsRead());
  await act(async () => gate.resolve());
  assert.deepEqual(titles(), []);
  assert.ok(button('No leídas (0)'));
  assert.deepEqual(queries.at(-1), { unread: true });
});
