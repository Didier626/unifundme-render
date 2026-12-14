import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = { getItem: () => 'entrepreneur-token' };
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
    return {
      format: 'module',
      shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
      }).outputText,
    };
  },
});

const originalAdapter = axios.defaults.adapter;
HTMLElement.prototype.scrollIntoView = () => {};
let root, container, calls, status, gate, reply, errorCode;
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const campaignContext = {
  title: 'Huerto comunitario',
  shortDescription: 'Alimentos frescos para el barrio',
  description: 'Instalaremos un huerto comunitario para abastecer a las familias cercanas.',
  goalAmount: 25000,
  campaignType: 'donation',
  categoryNames: ['Agricultura'],
};

axios.defaults.adapter = async config => {
  const body = JSON.parse(config.data);
  calls.push({ body, config });
  if (gate) await gate.promise;
  if (status !== null) {
    const data = status === 503
      ? { code: 'ai_not_configured', message: 'El servicio de IA no está configurado.' }
      : { code: errorCode ?? 'ai_unavailable', message: 'No se pudo obtener una sugerencia ahora. Intenta nuevamente.' };
    throw new axios.AxiosError('Synthetic failure', 'ERR_BAD_RESPONSE', config, null, { status, data, headers: { 'retry-after': '1' } });
  }
  return { config, status: 200, statusText: 'OK', headers: {}, data: { reply } };
};

const { AICampaignAssistant } = await import('../src/components/AICampaignAssistant.tsx');
beforeEach(async () => {
  calls = [];
  errorCode = undefined;
  status = null;
  gate = null;
  reply = 'Aclara qué familias se beneficiarán y cómo se usarán los fondos.';
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(AICampaignAssistant, { campaignContext })));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
after(() => { axios.defaults.adapter = originalAdapter; dom.window.close(); });

const button = name => [...container.querySelectorAll('button')].find(node => node.textContent.trim() === name || node.getAttribute('aria-label') === name);
const click = node => act(async () => { assert.ok(node); node.click(); });
const openAssistant = () => click(button('Abrir asistente'));
const fill = value => act(async () => {
  const textarea = container.querySelector('textarea[aria-label="Pregunta para el asistente"]');
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
});
const send = async text => { await fill(text); await click(button('Enviar consulta')); };
const log = () => container.querySelector('[role="log"]')?.textContent ?? '';

test('a 429 keeps the question and blocks sending until Retry-After expires', async () => {
  await openAssistant();
  status = 429;
  await send('Revisar mi campaña');
  const retry = button('Reintentar consulta');
  assert.equal(retry.disabled, true);
  assert.match(container.querySelector('[role="alert"]').textContent, /límite temporal/);
  await fill('Otra pregunta');
  assert.equal(button('Enviar consulta').disabled, true);
  await click(retry);
  assert.equal(calls.length, 1);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
  assert.equal(retry.disabled, false);
  status = null;
  await click(retry);
  assert.deepEqual(calls[1].body, calls[0].body);
  assert.equal(log().split('Revisar mi campaña').length - 1, 1);
});

test('assistant is available beside the draft, opens on explicit action and starts without contacting the provider', async () => {
  assert.equal(calls.length, 0);
  assert.match(container.textContent, /Asistente para tu campaña/);
  await openAssistant();
  assert.match(container.textContent, /Contexto:Huerto comunitario/);
  assert.match(container.textContent, /Las sugerencias no modifican ni guardan tu campaña/);
  assert.equal(calls.length, 0);
});

test('controlled suggestion receives the current draft context and remains a suggestion in the transcript', async () => {
  await openAssistant();
  await send('¿Cómo puedo explicar el beneficio?');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].config.url, '/ai-campaign/chat');
  assert.equal(calls[0].config.timeout, 100000);
  assert.deepEqual(calls[0].body.campaignContext, campaignContext);
  assert.deepEqual(calls[0].body.messages, [{ role: 'user', content: '¿Cómo puedo explicar el beneficio?' }]);
  assert.match(log(), /¿Cómo puedo explicar el beneficio\?/);
  assert.match(log(), /Aclara qué familias se beneficiarán/);
  assert.equal(container.querySelector('[role="alert"]'), null);
});

for (const failure of [503, 502]) test(`provider failure ${failure} is shown separately and retries the same request without duplicating the question`, async () => {
  await openAssistant();
  status = failure;
  await send('Pregunta que debe conservarse');
  const alert = container.querySelector('[role="alert"]');
  assert.ok(alert);
  assert.match(log(), /Pregunta que debe conservarse/);
  assert.doesNotMatch(log(), /No se pudo obtener|no está configurado/);
  assert.equal(log().split('Pregunta que debe conservarse').length - 1, 1);
  if (failure === 503) assert.match(alert.textContent, /Servicio sin configurar/);
  else assert.match(alert.textContent, /No se pudo obtener la sugerencia/);
  status = null;
  await click(button('Reintentar consulta'));
  assert.equal(container.querySelector('[role="alert"]'), null);
  assert.equal(log().split('Pregunta que debe conservarse').length - 1, 1);
  assert.match(log(), /Aclara qué familias se beneficiarán/);
  assert.deepEqual(calls[0].body, calls[1].body);
});

test('a new question after a failed request excludes that failed question from provider conversation context', async () => {
  await openAssistant();
  status = 502;
  await send('Consulta anterior fallida');
  status = null;
  await send('Consulta nueva');
  assert.match(log(), /Consulta anterior fallida/);
  assert.match(log(), /Consulta nueva/);
  assert.deepEqual(calls[1].body.messages, [{ role: 'user', content: 'Consulta nueva' }]);
});

test('long conversations stay within the API message limit while the visible transcript is retained', async () => {
  await openAssistant();
  for (let index = 1; index <= 18; index++) await send(`Pregunta ${index}`);
  assert.equal(calls.length, 18);
  assert.ok(calls.at(-1).body.messages.length <= 30);
  assert.match(calls.at(-1).body.messages.at(-1).content, /Pregunta 18/);
  assert.match(log(), /Pregunta 1/);
  assert.match(log(), /Pregunta 18/);
});

test('pending request exposes loading state and prevents duplicate sends', async () => {
  gate = deferred();
  await openAssistant();
  await fill('Solicitud única');
  await act(async () => {
    button('Enviar consulta').click();
    button('Enviar consulta').click();
  });
  assert.equal(calls.length, 1);
  assert.ok(container.querySelector('[role="status"]'));
  assert.equal(container.querySelector('textarea').disabled, true);
  await act(async () => gate.resolve());
  assert.match(log(), /Aclara qué familias se beneficiarán/);
  assert.equal(container.querySelector('[role="status"]'), null);
});

test('provider response is rendered as text instead of executable markup', async () => {
  reply = '<img src="x" onerror="alert(1)">Respuesta de campaña';
  await openAssistant();
  await send('Consulta segura');
  assert.equal(container.querySelector('img'), null);
  assert.match(log(), /<img src="x" onerror="alert\(1\)">Respuesta de campaña/);
});

test('daily quota explains renewal and a new consultation cannot bypass cooldown', async () => {
  await openAssistant();status=429;errorCode='ai_daily_limit';await send('Consulta que se conserva');
  assert.match(container.querySelector('[role="alert"]').textContent,/cuota diaria/);
  assert.equal(button('Nueva consulta').disabled,true);
  assert.equal(button('Reintentar consulta').disabled,true);
  assert.deepEqual(calls[0].body.campaignContext,campaignContext);
  assert.match(log(),/Consulta que se conserva/);
});
test('new consultation clears the assistant transcript while preserving the campaign context', async()=>{
  await openAssistant();await send('Consulta anterior');await click(button('Nueva consulta'));
  assert.doesNotMatch(log(),/Consulta anterior/);
  await send('Nueva consulta sobre el mismo borrador');
  assert.deepEqual(calls[1].body.campaignContext,campaignContext);
  assert.equal(calls[1].body.messages.length,1);
});
