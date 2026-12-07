import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement, StrictMode } from 'react';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'localStorage']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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

const group = (id, count) => ({
  campaignId: id, campaignTitle: `Campaña ${id}`, entrepreneurName: 'Ana',
  entrepreneurAvatar: null, campaignCoverImageUrl: null,
  stories: Array.from({ length: count }, (_, index) => ({
    id: `${id}-${index}`, title: `${id} historia ${index + 1}`, content: 'Contenido',
    createdAt: '2026-11-29T12:00:00Z', attachments: [],
  })),
});
const originalAdapter = axios.defaults.adapter;
let groups, respond, requests;
axios.defaults.adapter = async config => {
  requests.push(config);
  const data = await respond(config);
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data } };
};
const { StoriesAvatarBar } = await import('../src/components/StoriesAvatarBar.tsx');
let root, container;
beforeEach(async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  localStorage.clear();
  groups = [group('a', 3), group('b', 1), group('c', 2)];
  requests = [];
  respond = async () => groups;
  container = document.createElement('div'); document.body.append(container);
  root = createRoot(container);
  await render();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const click = selector => act(async () => {
  const button = container.querySelector(selector);
  assert.ok(button, selector);
  button.click();
});
const title = () => container.querySelector('#story-viewer-overlay h3')?.textContent;
const tick = (t, ms) => act(async () => t.mock.timers.tick(ms));
const render = () => act(async () => root.render(createElement(StrictMode, null,
  createElement(MemoryRouter, null, createElement(StoriesAvatarBar)))));
const remount = async () => {
  await act(async () => root.unmount());
  root = createRoot(container);
  await render();
};
const isHighlighted = id => container.querySelector(`#story-avatar-${id}`).firstElementChild.style.background.includes('linear-gradient');

for (const stored of ['invalid JSON', 'null', '[]', '"text"', '42', 'true']) {
  test(`invalid seen storage ${stored} keeps stories available and can be replaced on opening`, async () => {
    localStorage.setItem('cf_story_seen', stored);
    await remount();
    assert.equal(container.querySelector('[role="alert"]'), null);
    assert.equal(isHighlighted('a'), true);
    await click('#story-avatar-a');
    assert.equal(title(), 'a historia 1');
    assert.equal(isHighlighted('a'), false);
    assert.deepEqual(JSON.parse(localStorage.getItem('cf_story_seen')), { a: '2026-11-29T12:00:00Z' });
    await remount();
    assert.equal(isHighlighted('a'), false);
  });
}

test('invalid entries are ignored while valid legacy marks survive the next write', async () => {
  localStorage.setItem('cf_story_seen', JSON.stringify({
    a: 'invalid date', b: '2026-11-29T07:00:00-05:00', c: null,
    number: 123, object: {}, array: [], boolean: true,
  }));
  await remount();
  assert.equal(isHighlighted('a'), true);
  assert.equal(isHighlighted('b'), false);
  assert.equal(isHighlighted('c'), true);
  await click('#story-avatar-a');
  assert.deepEqual(JSON.parse(localStorage.getItem('cf_story_seen')), {
    a: '2026-11-29T12:00:00Z', b: '2026-11-29T07:00:00-05:00',
  });
});

for (const blocked of ['read', 'write', 'both']) {
  test(`blocked storage ${blocked} allows navigation and session seen state`, async context => {
    const blockedStorage = () => { throw new window.DOMException('Storage blocked', 'SecurityError'); };
    if (blocked !== 'write') context.mock.method(dom.window.Storage.prototype, 'getItem', blockedStorage);
    if (blocked !== 'read') context.mock.method(dom.window.Storage.prototype, 'setItem', blockedStorage);
    await remount();
    assert.equal(container.querySelector('[role="alert"]'), null);
    await click('#story-avatar-a');
    assert.equal(title(), 'a historia 1');
    assert.equal(isHighlighted('a'), false);
    await click('#story-next-campaign');
    assert.equal(title(), 'b historia 1');
    assert.equal(isHighlighted('b'), false);
    await click('#story-viewer-close');
    await click('#story-avatar-a');
    assert.equal(title(), 'a historia 1');
    assert.equal(isHighlighted('a'), false);
    assert.equal(isHighlighted('b'), false);
  });
}

test('a quota failure preserves stored marks and updates the opened story for the session', async context => {
  const stored = JSON.stringify({ b: '2026-11-29T12:00:00Z' });
  localStorage.setItem('cf_story_seen', stored);
  context.mock.method(dom.window.Storage.prototype, 'setItem', () => {
    throw new window.DOMException('Storage full', 'QuotaExceededError');
  });
  await remount();
  await click('#story-avatar-a');
  assert.equal(title(), 'a historia 1');
  assert.equal(isHighlighted('a'), false);
  assert.equal(isHighlighted('b'), false);
  assert.equal(localStorage.getItem('cf_story_seen'), stored);
});

for (const status of [0, 500, 503]) test(`${status}: failed stories query can fail again then recover through retry`, async () => {
  const fail = () => Promise.reject(new axios.AxiosError('INTERNAL DETAILS', status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK', {}, null,
    status ? { status, data: { message: 'INTERNAL DETAILS' } } : undefined));
  respond = fail;
  await remount();
  assert.ok(container.querySelector('section[aria-label="Novedades"]'));
  assert.ok(container.querySelector('[role="alert"]'));
  assert.doesNotMatch(container.textContent, /INTERNAL DETAILS/);
  assert.equal(container.querySelector('[role="status"]'), null);
  assert.equal(container.querySelector('[id^="story-avatar-"]'), null);
  await click('[role="alert"] button');
  assert.ok(container.querySelector('[role="alert"]'));
  let resolve;
  respond = () => new Promise(done => { resolve = done; });
  const count = requests.length;
  await act(async () => {
    const retry = container.querySelector('[role="alert"] button');
    retry.click(); retry.click();
  });
  assert.equal(requests.length, count + 1);
  assert.ok(container.querySelector('[role="status"][aria-label="Cargando novedades"]'));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.equal(container.querySelector('[role="status"] button'), null);
  await act(async () => resolve(groups));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.equal(container.querySelector('[role="status"]'), null);
  assert.ok(container.querySelector('#story-avatar-a'));
  await click('#story-avatar-a');
  assert.equal(title(), 'a historia 1');
});

test('successful empty queries hide stories both initially and after recovering from a failure', async () => {
  groups = [];
  await remount();
  assert.equal(container.textContent, '');
  respond = async () => { throw new axios.AxiosError('Network Error', 'ERR_NETWORK'); };
  await remount();
  assert.ok(container.querySelector('[role="alert"]'));
  respond = async () => [];
  await click('[role="alert"] button');
  assert.equal(container.textContent, '');
});

for (const dates of [
  ['2026-11-29T12:00:00Z', '2026-11-29T11:00:00Z', '2026-11-29T10:00:00Z'],
  ['2026-11-29T10:00:00Z', '2026-11-29T11:00:00Z', '2026-11-29T12:00:00Z'],
  ['2026-11-29T11:00:00Z', '2026-11-29T07:00:00-05:00', '2026-11-29T10:00:00Z'],
]) test(`seen state follows the newest instant and survives remount for ${dates.join(', ')}`, async () => {
  groups = [group('a', 3)];
  groups[0].stories.forEach((story, index) => { story.createdAt = dates[index]; });
  await remount();
  assert.equal(isHighlighted('a'), true);
  await click('#story-avatar-a');
  assert.equal(isHighlighted('a'), false);
  assert.equal(Date.parse(JSON.parse(localStorage.getItem('cf_story_seen')).a), Date.parse('2026-11-29T12:00:00Z'));
  await remount();
  assert.equal(isHighlighted('a'), false);
  groups[0].stories.unshift({ ...groups[0].stories[0], id: 'new', createdAt: '2026-11-29T13:00:00Z' });
  await remount();
  assert.equal(isHighlighted('a'), true);
  await click('#story-avatar-a');
  await remount();
  assert.equal(isHighlighted('a'), false);
});

test('legacy oldest-date marks detect newer stories and update only the opened campaign', async () => {
  groups[0].stories[0].createdAt = '2026-11-29T13:00:00Z';
  localStorage.setItem('cf_story_seen', JSON.stringify({ a: '2026-11-29T12:00:00Z', b: '2026-11-29T12:00:00Z' }));
  await remount();
  assert.equal(isHighlighted('a'), true);
  assert.equal(isHighlighted('b'), false);
  await click('#story-avatar-a');
  assert.deepEqual(JSON.parse(localStorage.getItem('cf_story_seen')), {
    a: '2026-11-29T13:00:00Z', b: '2026-11-29T12:00:00Z',
  });
  await remount();
  assert.equal(isHighlighted('a'), false);
  assert.equal(isHighlighted('b'), false);
});

test('expiring an old story keeps the campaign seen when the newest publication is unchanged', async () => {
  groups[0].stories[1].createdAt = '2026-11-29T11:00:00Z';
  await remount();
  await click('#story-avatar-a');
  groups[0].stories.splice(1, 1);
  await remount();
  assert.equal(isHighlighted('a'), false);
});

test('campaign arrows reset position in both directions across different story counts', async () => {
  await click('#story-avatar-a');
  await click('[aria-label="Historia siguiente"]');
  await click('[aria-label="Historia siguiente"]');
  assert.equal(title(), 'a historia 3');
  await click('#story-next-campaign');
  assert.equal(title(), 'b historia 1');
  await click('#story-next-campaign');
  await click('[aria-label="Historia siguiente"]');
  assert.equal(title(), 'c historia 2');
  await click('#story-prev-campaign');
  assert.equal(title(), 'b historia 1');
  await click('#story-prev-campaign');
  assert.equal(title(), 'a historia 1');
});

test('automatic advancement starts the next campaign at its first story and closes at the end', async t => {
  await click('#story-avatar-a');
  for (const expected of ['a historia 2', 'a historia 3', 'b historia 1', 'c historia 1', 'c historia 2', undefined]) {
    await tick(t, 6000);
    assert.equal(title(), expected);
  }
});

test('manual campaign changes cancel the old timer and grant a full duration', async t => {
  await click('#story-avatar-a');
  await tick(t, 5500);
  await click('#story-next-campaign');
  const progress = container.querySelector('#story-viewer-overlay').firstElementChild.firstElementChild.firstElementChild.firstElementChild;
  assert.equal(progress.style.width, '0%');
  await tick(t, 500);
  assert.equal(title(), 'b historia 1');
  await tick(t, 5450);
  assert.equal(title(), 'b historia 1');
  await tick(t, 50);
  assert.equal(title(), 'c historia 1');
});

test('story tap zones cross campaign boundaries and reopening resets position and time', async t => {
  await click('#story-avatar-b');
  await click('[aria-label="Historia anterior"]');
  assert.equal(title(), 'a historia 1');
  await click('[aria-label="Historia siguiente"]');
  await click('[aria-label="Historia siguiente"]');
  await click('[aria-label="Historia siguiente"]');
  assert.equal(title(), 'b historia 1');
  await tick(t, 5500);
  await click('#story-viewer-close');
  await tick(t, 10000);
  assert.equal(title(), undefined);
  await click('#story-avatar-a');
  await tick(t, 500);
  assert.equal(title(), 'a historia 1');
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
  assert.equal(title(), undefined);
});
