import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'MouseEvent']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { createRoot } = await import('react-dom/client');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('/Navbar') || specifier.endsWith('/PitchVideoPlayer'))
      return { url: 'data:text/javascript,export function Navbar(){return null;} export function PitchVideoPlayer(){return null;}', shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(specifier + extension, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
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
const originalAdapter = axios.defaults.adapter;
let root, container, requests, respond;
axios.defaults.adapter = async config => {
  const params = new URL(config.url, 'http://localhost').searchParams;
  requests.push(params);
  return { config, status: 200, statusText: 'OK', headers: {}, data: { data: await respond(Number(params.get('page') || 1)) } };
};
const { PitchFeedPage } = await import('../src/pages/PitchFeedPage.tsx');
const { fetchPublicCampaigns } = await import('../src/api/public-campaigns.api.ts');
const campaign = id => ({ id, title: `Video ${id}`, videoUrl: 'https://example.test/pitch.mp4', goalAmount: 100, currentAmount: 0, investorCount: 0, entrepreneurName: 'Autor', categoryName: 'Tecnología' });
const page = (ids, currentPage = 1, totalPages = 1) => ({
  data: ids.map(campaign), meta: { currentPage, totalPages, totalItems: ids.length, itemCount: ids.length, itemsPerPage: 50 },
});
beforeEach(() => {
  requests = [];
  respond = async () => page([]);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });
const mount = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(PitchFeedPage))));

test('DonaTok requests video-filtered pages and renders every unique campaign', async () => {
  respond = async number => number === 1 ? page(['first', 'second'], 1, 2) : page(['second', 'last'], 2, 2);
  await mount();
  assert.deepEqual(requests.map(params => params.get('page')), ['1', '2']);
  assert.ok(requests.every(params => params.get('hasVideo') === '1'));
  assert.equal(container.querySelectorAll('h2').length, 3);
  assert.match(container.textContent, /Video last/);
});

for (const failure of ['network', 'server']) {
  test(`a later-page ${failure} failure stays recoverable and never claims an empty feed`, async () => {
    respond = async number => {
      if (number === 1) return page(['first'], 1, 2);
      throw failure === 'network' ? new Error('Offline') : new axios.AxiosError('Server failed', 'ERR_BAD_RESPONSE', {}, null, { status: 500, data: {} });
    };
    await mount();
    assert.match(container.textContent, /No se pudo cargar/);
    assert.doesNotMatch(container.textContent, /Sin pitches disponibles|Video first/);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    respond = async number => { await held; return page(number === 1 ? ['first'] : ['last'], number, 2); };
    await act(async () => container.querySelector('button').click());
    assert.match(container.textContent, /Cargando pitches/);
    assert.doesNotMatch(container.textContent, /Sin pitches disponibles/);
    await act(async () => release());
    assert.match(container.textContent, /Video first/);
    assert.match(container.textContent, /Video last/);
    assert.deepEqual(requests.map(params => params.get('page')), ['1', '2', '1', '2']);
  });
}

test('a successful empty query shows the empty feed', async () => {
  await mount();
  assert.match(container.textContent, /Sin pitches disponibles/);
  assert.equal(requests.length, 1);
});

test('general catalog requests retain their existing filters and omit the video constraint', async () => {
  await fetchPublicCampaigns({ categoryId: 'category', campaignType: 'reward', page: 2 });
  assert.equal(requests[0].has('hasVideo'), false);
  assert.equal(requests[0].get('campaignType'), 'reward');
  assert.equal(requests[0].get('categoryId'), 'category');
});
