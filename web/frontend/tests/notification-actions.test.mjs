import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'MouseEvent', 'Event']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let token = 'initial';
globalThis.localStorage = { getItem: () => token };
const { createRoot } = await import('react-dom/client');
const navbar = new URL('./__notification_actions_navbar.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/Navbar')) return { url: navbar, shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(specifier + extension, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === navbar) return { format: 'module', shortCircuit: true, source: 'export function Navbar() { return null; }' };
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
const originalAdapter = axios.defaults.adapter;
let records, calls, failures, gates, lostDelete, root, container, actions, holdNextGet, delayedGet, forceTimeout;
const deferred = () => {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
};
const fail = (config, status) => {
  throw new axios.AxiosError('Synthetic error', status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK', config, null,
    status ? { status, data: { message: 'INTERNAL DETAILS' } } : undefined);
};
axios.defaults.adapter = async config => {
  let data;
  if (config.method === 'get') {
    const { unread, q, category } = config.params ?? {};
    const matching = records.filter(row => (unread === undefined || row.isRead === !unread)
      && (!q || row.title.includes(q)) && (!category || row.category === category));
    data = { notifications: structuredClone(matching), unreadCount: records.filter(row => !row.isRead).length,
      total: matching.length, totalPages: 1, perPage: 12 };
    if (holdNextGet) { holdNextGet = false; await delayedGet.promise; }
  } else {
    const operation = config.url.endsWith('/read-all') ? 'read-all' : config.url.endsWith('/read') ? 'read'
      : config.url.endsWith('/clear-read') ? 'clear-read' : 'delete';
    calls.push({ operation, url: config.url, method: config.method, timeout: config.timeout });
    if (forceTimeout) throw new axios.AxiosError('Timeout', 'ECONNABORTED', config);
    const failure = failures[operation];
    if (gates[operation]) await gates[operation].promise;
    if (failure != null) fail(config, failure);
    const before = records.length;
    if (operation === 'delete') {
      const id = config.url.split('/').at(-1);
      if (!records.some(row => row.id === id)) fail(config, 404);
      records = records.filter(row => row.id !== id);
    } else if (operation === 'clear-read') records = records.filter(row => !row.isRead);
    else records = records.map(row => operation === 'read-all' || config.url.includes('/' + row.id + '/') ? { ...row, isRead: true } : row);
    if (lostDelete && operation === 'delete') { lostDelete = false; fail(config, 0); }
    data = { deletedCount: before - records.length, updatedCount: 1,
      unreadCount: records.filter(row => !row.isRead).length };
  }
  return { config, headers: {}, status: 200, statusText: 'OK', data: { data } };
};
const { NotificationBell } = await import('../src/components/NotificationBell.tsx');
const { NotificationsPage } = await import('../src/pages/NotificationsPage.tsx');
const { NotificationActionNotice } = await import('../src/components/NotificationActionNotice.tsx');
const { useNotificationActions } = await import('../src/hooks/useNotificationActions.ts');
let session = 0;
beforeEach(t => {
  token = 'session-' + ++session;
  records = [false, true].map((isRead, index) => ({ id: index ? 'read' : 'notice', title: index ? 'Aviso leído' : 'Aviso nuevo',
    body: 'Detalle', category: 'campaign', typeCode: 'campaign_approved', isRead, actionUrl: null, createdAt: '2026-11-29T12:00:00Z' }));
  calls = []; failures = {}; gates = {}; lostDelete = false;
  holdNextGet = false; delayedGet = null; forceTimeout = false;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
function Shell() {
  const location = useLocation();
  actions = useNotificationActions();
  return createElement('div', null,
    createElement(NotificationActionNotice),
    createElement('div', { id: 'bell' }, createElement(NotificationBell, { key: location.pathname })),
    createElement(Routes, null,
      createElement(Route, { path: '/notifications', element: createElement('div', { id: 'page' }, createElement(NotificationsPage)) }),
      createElement(Route, { path: '/target', element: createElement('p', { id: 'destination' }, 'Contenido de destino') })));
}
const click = node => act(async () => { assert.ok(node); node.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const button = (parent, text) => [...parent.querySelectorAll('button')].find(node => node.textContent.trim() === text);
const view = name => container.querySelector('#' + name);
const alert = () => container.querySelector('[role="alert"]');
async function mount() {
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/notifications'] }, createElement(Shell))));
  await click(container.querySelector('#notification-bell-btn'));
}
const trigger = (name, operation) => {
  const parent = view(name);
  if (operation === 'delete') return click(parent.querySelector('button[title="Eliminar notificación"]'));
  if (operation === 'read') return click([...parent.querySelectorAll('p,h4')].find(node => node.textContent === 'Aviso nuevo'));
  return click(button(parent, operation === 'read-all' ? name === 'bell' ? 'Marcar todas' : 'Marcar todas leídas' : 'Limpiar leídas'));
};
const unread = () => container.querySelector('#notification-bell-btn').textContent.trim();

for (const name of ['bell', 'page']) for (const operation of ['read', 'read-all', 'delete', 'clear-read']) {
  for (const status of [0, 500]) {
    test(`${name} ${operation} ${status}: failure preserves confirmed data and retry updates both views`, async () => {
      await mount();
      failures[operation] = status;
      await trigger(name, operation);
      assert.ok(alert());
      assert.doesNotMatch(alert().textContent, /INTERNAL DETAILS/);
      assert.equal(unread(), '1');
      assert.equal(records.length, 2);
      assert.equal(records[0].isRead, false);
      failures[operation] = null;
      await click(button(alert(), 'Reintentar'));
      assert.equal(alert(), null);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, calls[1].url);
      assert.equal(calls[0].timeout, 15000);
      assert.equal(unread(), operation === 'clear-read' ? '1' : '');
      if (operation === 'delete') {
        assert.doesNotMatch(view('bell').textContent, /Aviso nuevo/);
        assert.doesNotMatch(view('page').textContent, /Aviso nuevo/);
      }
      if (operation === 'clear-read') {
        assert.doesNotMatch(view('bell').textContent, /Aviso leído/);
        assert.doesNotMatch(view('page').textContent, /Aviso leído/);
      }
    });
  }
}

for (const name of ['bell', 'page']) test(`${name}: opening a destination does not wait for reading, and failure survives remount`, async () => {
  records[0].actionUrl = '/target';
  gates.read = deferred(); failures.read = 500;
  await mount();
  await trigger(name, 'read');
  assert.ok(container.querySelector('#destination'));
  assert.equal(alert(), null);
  assert.equal(actions.pending, true);
  await act(async () => gates.read.resolve());
  assert.match(alert().textContent, /Aviso nuevo/);
  assert.equal(unread(), '1');
  failures.read = null; delete gates.read;
  await click(button(alert(), 'Reintentar'));
  assert.ok(container.querySelector('#destination'));
  assert.equal(alert(), null);
  assert.equal(unread(), '');
});

test('pending operations block duplicate requests from either view and repeated retries', async () => {
  await mount();
  failures.delete = 500;
  await trigger('bell', 'delete');
  failures.delete = null; gates.delete = deferred();
  const retry = button(alert(), 'Reintentar');
  await act(async () => { retry.click(); retry.click(); });
  await trigger('page', 'delete');
  assert.equal(calls.length, 2);
  assert.equal(button(view('bell'), 'Marcar todas').disabled, true);
  assert.equal(button(view('page'), 'Marcar todas leídas').disabled, true);
  await act(async () => gates.delete.resolve());
  assert.equal(actions.pending, false);
  assert.equal(unread(), '');
});

test('retry after a lost delete response confirms absence without deleting another notice', async () => {
  await mount(); lostDelete = true;
  await trigger('page', 'delete');
  assert.ok(alert()); assert.equal(records.length, 1);
  await click(button(alert(), 'Reintentar'));
  assert.equal(alert(), null);
  assert.deepEqual(records.map(row => row.id), ['read']);
  assert.equal(calls[0].url, calls[1].url);
  assert.equal(unread(), '');
});

test('a late snapshot after an individual read cannot undo a newer mark-all result', async () => {
  records.push({ ...records[0], id: 'extra', title: 'Otro aviso' });
  await mount();
  delayedGet = deferred();
  holdNextGet = true;
  try {
    await trigger('page', 'read');
    assert.equal(holdNextGet, false);
    await trigger('page', 'read-all');
    assert.equal(unread(), '');
    await act(async () => delayedGet.resolve());
    assert.equal(unread(), '');
    assert.equal(records.filter(row => !row.isRead).length, 0);
  } finally { await act(async () => delayedGet.resolve()); }
});

for (const status of [401, 403]) test(`${status} gives an access explanation and keeps counters`, async () => {
  await mount(); failures['read-all'] = status;
  await trigger('bell', 'read-all');
  assert.match(alert().textContent, status === 401 ? /Tu sesión venció/ : /No tienes permisos/);
  if (status === 401) assert.ok(alert().querySelector('a[href="/login"]'));
  assert.equal(unread(), '1');
  await click(button(alert(), 'Cerrar aviso'));
  assert.equal(alert(), null);
});

test('a timed-out mutation releases the pending lock and offers a successful retry', async () => {
  await mount();
  forceTimeout = true;
  try {
    await trigger('page', 'read-all');
    assert.match(alert().textContent, /tardó demasiado/);
    assert.equal(actions.pending, false);
    assert.equal(unread(), '1');
  } finally { forceTimeout = false; }
  await click(button(alert(), 'Reintentar'));
  assert.equal(alert(), null);
  assert.equal(unread(), '');
});

test('a late mark-all response from another session emits no event or error in the new account', async () => {
  await mount(); gates['read-all'] = deferred();
  let events = 0;
  const listener = () => events++;
  window.addEventListener('app:notifications-read', listener);
  try {
    await trigger('bell', 'read-all');
    token = 'another-account';
    await act(async () => gates['read-all'].resolve());
    assert.equal(events, 0);
    assert.equal(alert(), null);
    assert.equal(actions.pending, false);
  } finally { window.removeEventListener('app:notifications-read', listener); }
});
