import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement, StrictMode } from 'react';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'MouseEvent', 'Event']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) for (const extension of ['.ts', '.tsx']) {
      const url = new URL(specifier + extension, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return next(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
let requests, readers, root, container, closes, successes;
const originalReader = globalThis.FileReader;
globalThis.FileReader = class {
  static LOADING = 1;
  readyState = 0;
  readAsDataURL(file) { this.file = file; this.readyState = 1; readers.push(this); }
  abort() { this.aborted = true; this.readyState = 2; this.onloadend?.(); }
  complete() { this.result = 'data:image/png;base64,' + this.file.name; this.readyState = 2; this.onloadend?.(); }
};
const originalAdapter = axios.defaults.adapter;
axios.defaults.adapter = config => new Promise((resolve, reject) => {
  requests.push({ config, succeed: () => resolve({ config, status: 200, statusText: 'OK', headers: {},
    data: { data: config.url.endsWith('/capital/add') ? { newMax: 600, availableCapital: 600 } : { id: 'saved-update' } },
  }), fail: () => reject(new axios.AxiosError('Unavailable', 'ERR_NETWORK', config)) });
});
const { PublishUpdateModal } = await import('../src/components/PublishUpdateModal.tsx');
const { AddCapitalModal } = await import('../src/components/AddCapitalModal.tsx');
const types = [
  { name: 'update', Component: PublishUpdateModal, delay: 1500, field: 'input[placeholder^="Ej. ¡Llegamos"]', value: 'Nuevo avance', close: 'Cerrar publicación de novedad' },
  { name: 'capital', Component: AddCapitalModal, delay: 2200, field: 'input[type="number"]', value: '100', close: 'Cerrar aumento de capital' },
];
const render = (type, open = true, campaignId = 'campaign-a', extra = {}) => act(async () => root.render(createElement(StrictMode, null,
  createElement(type.Component, { open, isOpen: open, campaignId, campaignTitle: campaignId, currentAvailable: 500, currentMax: 500,
    onClose: () => { closes++; }, onSuccess: () => { successes++; }, ...extra }))));
const fill = (selector, value) => act(async () => {
  const node = container.querySelector(selector); assert.ok(node, selector);
  const prototype = node.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value);
  node.dispatchEvent(new Event('input', { bubbles: true }));
});
const button = label => [...container.querySelectorAll('button')].find(node => node.textContent.trim() === label || node.getAttribute('aria-label') === label);
const click = label => act(async () => { assert.ok(button(label), label); button(label).click(); });
const completeForm = async type => {
  await fill(type.field, type.value);
  if (type.name === 'update') await fill('textarea', 'Contenido del avance registrado.');
  else await fill('input[placeholder^="Ej:"]', 'Notas conservadas');
};
const submit = (count = 1) => act(async () => {
  for (let index = 0; index < count; index++) container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
const tick = (context, ms) => act(async () => context.mock.timers.tick(ms));
beforeEach(context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  requests = []; readers = []; closes = 0; successes = 0;
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; globalThis.FileReader = originalReader; dom.window.close(); });

for (const type of types) {
  test(`${type.name}: closing a confirmed operation cancels its timer and preserves a reopened draft`, async context => {
    await render(type); await completeForm(type); await submit();
    await act(async () => requests[0].succeed()); assert.equal(successes, 1); assert.equal(closes, 0);
    await click(type.close); assert.equal(closes, 1);
    await render(type, false); await render(type); await completeForm(type);
    await fill(type.field, type.name === 'update' ? 'Otro borrador' : '300');
    await tick(context, type.delay + 1000);
    assert.equal(closes, 1); assert.equal(successes, 1);
    assert.equal(container.querySelector(type.field).value, type.name === 'update' ? 'Otro borrador' : '300');
    assert.equal(container.querySelector('[role="status"]'), null); assert.equal(requests.length, 1);
  });

  test(`${type.name}: the current success closes once and callback rerenders do not restart the timer`, async context => {
    await render(type); await completeForm(type); await submit(); await act(async () => requests[0].succeed());
    assert.equal(successes, 1);
    await tick(context, type.delay - 1);
    await render(type, true, 'campaign-a', { onClose: () => { closes += 10; } });
    await tick(context, 1); assert.equal(closes, 10);
    await tick(context, 5000); assert.equal(closes, 10); assert.equal(successes, 1);
  });

  test(`${type.name}: pending requests block duplicate submissions and all dismissal controls`, async () => {
    await render(type); await completeForm(type); await submit(2);
    assert.equal(requests.length, 1); assert.equal(button(type.close).disabled, true);
    assert.equal(container.querySelector(type.field).disabled, true);
    await click(type.close);
    await act(async () => {
      const dialog = container.querySelector('[role="dialog"]');
      (type.name === 'update' ? dialog : dialog.firstElementChild).click();
    });
    assert.equal(closes, 0);
    await act(async () => requests[0].succeed()); assert.equal(successes, 1);
    if (type.name === 'update') { await submit(); assert.equal(button('Publicar').disabled, true); }
    assert.equal(requests.length, 1);
  });

  test(`${type.name}: failure retains the form and retry schedules only one successful close`, async context => {
    await render(type); await completeForm(type); await submit(); await act(async () => requests[0].fail());
    assert.ok(container.querySelector('[role="alert"]'));
    assert.equal(container.querySelector(type.field).value, type.value);
    assert.equal(container.querySelector(type.field).disabled, false);
    await tick(context, type.delay + 1000); assert.equal(closes, 0); assert.equal(successes, 0);
    await submit(); assert.equal(requests.length, 2); assert.equal(requests[0].config.data, requests[1].config.data);
    await act(async () => requests[1].succeed()); assert.equal(successes, 1);
    await tick(context, type.delay); assert.equal(closes, 1);
  });

  for (const result of ['succeed', 'fail']) {
    test(`${type.name}: a late ${result} cannot modify a new opening or invoke its callbacks`, async context => {
      await render(type); await completeForm(type); await submit();
      await render(type, false); await render(type); await completeForm(type);
      await fill(type.field, type.name === 'update' ? 'Nueva sesión' : '400');
      await act(async () => requests[0][result]()); await tick(context, type.delay + 1000);
      assert.equal(container.querySelector(type.field).value, type.name === 'update' ? 'Nueva sesión' : '400');
      assert.equal(container.querySelector('[role="alert"]'), null); assert.equal(container.querySelector('[role="status"]'), null);
      assert.equal(closes, 0); assert.equal(successes, 0); assert.equal(container.querySelector(type.field).disabled, false);
    });
  }
}

test('switching campaigns invalidates an old response and an old successful timer', async context => {
  const type = types[0];
  await render(type); await completeForm(type); await submit();
  await render(type, true, 'campaign-b'); assert.equal(container.querySelector(type.field).value, '');
  await completeForm(type); await act(async () => requests[0].succeed()); await tick(context, 2000);
  assert.equal(successes, 0); assert.equal(closes, 0); assert.equal(container.querySelector(type.field).value, type.value);
  await submit(); assert.match(requests[1].config.url, /campaign-b\/updates$/);
  await act(async () => requests[1].succeed()); assert.equal(successes, 1);
  await render(type, true, 'campaign-c'); await completeForm(type); await tick(context, 2000);
  assert.equal(closes, 0); assert.equal(container.querySelector(type.field).value, type.value);
});

test('old file reads cannot restore a removed attachment or replace a different campaign preview', async () => {
  const type = types[0];
  const choose = name => act(async () => {
    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], name, { type: 'image/png' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await render(type); await click('Imagen (local)'); await choose('old.png'); const old = readers[0];
  await choose('new.png'); assert.equal(old.aborted, true);
  await act(async () => { readers[1].complete(); old.complete(); });
  assert.match(container.querySelector('img').src, /new.png$/);
  await click('Quitar adjunto'); await act(async () => readers[1].complete()); assert.equal(container.querySelector('img'), null);
  await choose('pending.png'); const pending = readers[2];
  await render(type, true, 'campaign-b'); assert.equal(pending.aborted, true);
  await click('Imagen (local)'); await choose('campaign-b.png');
  await act(async () => { readers[3].complete(); pending.complete(); });
  assert.match(container.querySelector('img').src, /campaign-b.png$/);
});
