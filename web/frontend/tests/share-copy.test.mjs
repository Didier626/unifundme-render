import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement, StrictMode } from 'react';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test' });
for (const name of ['window', 'document', 'navigator']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith('/ShareModal.tsx')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
const { ShareModal } = await import('../src/components/ShareModal.tsx');
const url = 'https://example.test/campaign/campaign-id';
let root, container, writes, fallbacks, write, fallback;
beforeEach(async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  writes = []; fallbacks = [];
  write = async () => {};
  fallback = () => true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: value => { writes.push(value); return write(value); },
  } });
  document.execCommand = command => {
    const input = container.querySelector('input');
    fallbacks.push({ command, selection: input.value.slice(input.selectionStart, input.selectionEnd) });
    return fallback();
  };
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(createElement(StrictMode, null, createElement(ShareModal, {
    campaignId: 'campaign-id', campaignTitle: 'Mi campaña', onClose() {},
  }))));
});
afterEach(async () => { if (root) await act(async () => root.unmount()); container.remove(); });
after(() => dom.window.close());
const copy = () => [...container.querySelectorAll('button')].find(button => button.textContent.includes('Copi'));
const click = () => act(async () => copy().click());
const alert = () => container.querySelector('[role="alert"]');

test('primary clipboard success confirms the exact URL without using fallback', async () => {
  await click();
  assert.deepEqual(writes, [url]);
  assert.deepEqual(fallbacks, []);
  assert.equal(copy().textContent, '¡Copiado!');
  assert.equal(alert(), null);
});

for (const primary of ['rejected', 'missing']) for (const alternate of ['success', 'false', 'throws', 'missing']) {
  test(`${primary} clipboard and ${alternate} fallback report the actual result and retain a selectable URL`, async () => {
    if (primary === 'missing') Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    else write = async () => { throw new Error('Permission denied'); };
    if (alternate === 'missing') document.execCommand = undefined;
    else fallback = () => {
      if (alternate === 'throws') throw new Error('Copy unavailable');
      return alternate === 'success';
    };
    await click();
    if (alternate === 'success') {
      assert.equal(copy().textContent, '¡Copiado!');
      assert.equal(alert(), null);
    } else {
      assert.match(alert().textContent, /No se pudo copiar.*manualmente/);
      assert.equal(copy().textContent, 'Copiar');
    }
    const input = container.querySelector('input');
    assert.equal(input.readOnly, true);
    assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), url);
    assert.equal(document.querySelectorAll('textarea').length, 0);
    if (alternate !== 'missing') assert.deepEqual(fallbacks, [{ command: 'copy', selection: url }]);
    if (alternate !== 'success') {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
      await click();
      assert.equal(alert(), null);
      assert.equal(copy().textContent, '¡Copiado!');
    }
  });
}

test('pending copies cannot run twice and show confirmation only after success', async () => {
  let resolve;
  write = () => new Promise(done => { resolve = done; });
  await act(async () => { copy().click(); copy().click(); });
  assert.deepEqual(writes, [url]);
  assert.equal(copy().disabled, true);
  assert.equal(copy().textContent, 'Copiando...');
  await act(async () => resolve());
  assert.equal(copy().textContent, '¡Copiado!');
  assert.equal(copy().disabled, false);
});

test('a second successful copy gets a full confirmation duration', async t => {
  await click();
  await act(async () => t.mock.timers.tick(1500));
  await click();
  await act(async () => t.mock.timers.tick(500));
  assert.equal(copy().textContent, '¡Copiado!');
  await act(async () => t.mock.timers.tick(1500));
  assert.equal(copy().textContent, 'Copiar');
});

for (const outcome of ['resolve', 'reject']) test(`closing before a late ${outcome} prevents fallback or feedback in another modal`, async () => {
  let finish;
  write = () => new Promise((resolve, reject) => { finish = outcome === 'resolve' ? resolve : reject; });
  await click();
  await act(async () => root.unmount()); root = null;
  await act(async () => finish());
  assert.deepEqual(fallbacks, []);
  assert.equal(document.querySelectorAll('textarea').length, 0);
  assert.equal(container.textContent, '');
});
