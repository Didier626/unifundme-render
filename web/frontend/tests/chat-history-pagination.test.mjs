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
globalThis.localStorage = { getItem: () => 'token' };
window.HTMLElement.prototype.scrollIntoView = () => {};
let frames;
globalThis.requestAnimationFrame = callback => { frames.push(callback); return frames.length; };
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
let requests, respond, root, container, props;
const message = (id, conversationId = 'a') => ({ id: String(id), conversationId, senderId: 'other', content: `${conversationId} mensaje ${id}`,
  createdAt: `2026-11-29T12:${String(Math.floor(id / 60)).padStart(2, '0')}:${String(id % 60).padStart(2, '0')}Z`, messageType: 'text' });
const batch = (start, count, id = 'a') => Array.from({ length: count }, (_, index) => message(start + index, id));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
axios.defaults.adapter = async config => {
  requests.push(config);
  const result = await respond(config);
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data: result } };
};
const { ChatWindow } = await import('../src/components/chat/ChatWindow.tsx');
const conversation = id => ({ id, otherUser: { id: 'other', firstName: id, fullName: id }, campaignId: null });
beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  requests = []; frames = [];
  respond = async config => config.params.beforeId ? batch(20, 30) : batch(50, 50, config.url.includes('/b/') ? 'b' : 'a');
  props = { conversation: conversation('a'), currentUserId: 'me', typingUsers: new Set(), incomingMessages: [],
    onBack() {}, onSend: async () => {}, onTyping() {}, onMarkAsRead() {}, onIncomingProcessed() {} };
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const render = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(ChatWindow, props))));
const button = label => [...container.querySelectorAll('button')].find(node => node.textContent.trim() === label);
const click = node => act(async () => { assert.ok(node); node.click(); });
const log = () => container.querySelector('[role="log"]');
const contents = () => [...container.querySelectorAll('.whitespace-pre-wrap')].map(node => node.textContent);
const olderRequests = () => requests.filter(config => config.params.beforeId);
const failure = status => new axios.AxiosError('INTERNAL DETAILS', status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK', {}, null,
  status ? { status, data: { message: 'INTERNAL DETAILS' } } : undefined);

for (const status of [0, 500]) test(`${status}: failure retains history and scroll, and retry uses the same cursor once`, async () => {
  await render();
  const visible = contents();
  log().scrollTop = 35;
  Object.defineProperty(log(), 'scrollHeight', { configurable: true, get: () => contents().length * 10 });
  respond = async () => { throw failure(status); };
  await click(button('Ver mensajes anteriores'));
  assert.match(container.querySelector('[role="alert"]').textContent, /No se pudieron cargar los mensajes anteriores/);
  assert.doesNotMatch(container.textContent, /INTERNAL DETAILS/);
  assert.deepEqual(contents(), visible);
  assert.equal(log().scrollTop, 35);
  await act(async () => {
    log().dispatchEvent(new Event('scroll', { bubbles: true }));
    log().dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  assert.equal(olderRequests().length, 1);
  const pending = deferred(); respond = () => pending.promise;
  const retry = button('Reintentar mensajes anteriores');
  await act(async () => { retry.click(); retry.click(); });
  assert.equal(olderRequests().length, 2);
  assert.equal(button('Cargando...').disabled, true);
  assert.equal(olderRequests()[1].params.beforeId, olderRequests()[0].params.beforeId);
  assert.equal(olderRequests()[1].timeout, 15000);
  await act(async () => pending.resolve([...batch(20, 30), message(50)]));
  assert.equal(contents().length, 80);
  assert.equal(new Set(contents()).size, 80);
  await act(async () => frames.splice(0).forEach(callback => callback()));
  assert.equal(log().scrollTop, 335);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

test('a scroll and a click in the same turn share one pending request', async () => {
  await render();
  const pending = deferred(); respond = () => pending.promise;
  const load = button('Ver mensajes anteriores');
  await act(async () => { log().dispatchEvent(new Event('scroll')); load.click(); load.click(); });
  assert.equal(olderRequests().length, 1);
  await act(async () => pending.resolve([]));
  assert.equal(button('Ver mensajes anteriores'), undefined);
  assert.equal(contents().length, 50);
});

test('an error can fail again and later recover without treating the history as exhausted', async () => {
  await render(); respond = async () => { throw failure(500); };
  await click(button('Ver mensajes anteriores'));
  await click(button('Reintentar mensajes anteriores'));
  assert.equal(olderRequests().length, 2);
  respond = async () => batch(45, 5);
  await click(button('Reintentar mensajes anteriores'));
  assert.equal(contents().length, 55);
  assert.equal(button('Ver mensajes anteriores'), undefined);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

for (const outcome of ['success', 'failure']) test(`late ${outcome} cannot change another conversation or release its pending request`, async () => {
  await render(); const old = deferred(); respond = () => old.promise;
  await click(button('Ver mensajes anteriores'));
  respond = async () => batch(50, 50, 'b');
  props = { ...props, conversation: conversation('b') }; await render();
  const current = deferred(); respond = () => current.promise;
  await click(button('Ver mensajes anteriores'));
  await act(async () => outcome === 'success' ? old.resolve(batch(20, 30)) : old.reject(failure(500)));
  assert.equal(button('Cargando...').disabled, true);
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.ok(contents().every(content => content.startsWith('b mensaje')));
  await act(async () => current.resolve(batch(20, 30, 'b')));
  assert.equal(contents().length, 80);
});

test('returning to the same conversation ignores an older request from its previous visit', async () => {
  await render(); const old = deferred(); respond = () => old.promise;
  await click(button('Ver mensajes anteriores'));
  respond = async config => batch(50, 50, config.url.includes('/b/') ? 'b' : 'a');
  props = { ...props, conversation: conversation('b') }; await render();
  props = { ...props, conversation: conversation('a') }; await render();
  await act(async () => old.reject(failure(500)));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.equal(contents().length, 50);
  assert.ok(button('Ver mensajes anteriores'));
});

test('scroll restoration uses committed history even when animation callbacks run before React commits', async () => {
  await render();
  log().scrollTop = 35;
  Object.defineProperty(log(), 'scrollHeight', { configurable: true, get: () => contents().length * 10 });
  const originalAnimationFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = callback => { callback(); return 1; };
  try {
    await click(button('Ver mensajes anteriores'));
    assert.equal(contents().length, 80);
    assert.equal(log().scrollTop, 335);
  } finally {
    globalThis.requestAnimationFrame = originalAnimationFrame;
  }
});

test('scroll restoration is completed with its history and cannot move a later conversation', async () => {
  await render(); await click(button('Ver mensajes anteriores'));
  assert.equal(frames.length, 0);
  respond = async () => batch(50, 50, 'b');
  props = { ...props, conversation: conversation('b') }; await render();
  log().scrollTop = 150;
  await act(async () => frames.splice(0).forEach(callback => callback()));
  assert.equal(log().scrollTop, 150);
});

test('incoming messages during a failed older query remain visible through retry', async () => {
  await render(); respond = async () => { throw failure(500); };
  await click(button('Ver mensajes anteriores'));
  props = { ...props, incomingMessages: [message(100)] }; await render();
  respond = async () => batch(20, 30);
  await click(button('Reintentar mensajes anteriores'));
  assert.equal(contents().length, 81);
  assert.equal(contents().at(-1), 'a mensaje 100');
});
