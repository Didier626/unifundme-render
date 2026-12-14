import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import axios from 'axios';
import {MemoryRouter} from 'react-router-dom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = { getItem: () => 'super-admin-token' };
const { createRoot } = await import('react-dom/client');
const layoutModule = new URL('./__admin_email_layout.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/AdminLayout')) return { url: layoutModule, shortCircuit: true };
    if(specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) for(const extension of ['.ts','.tsx']) {
      const url=new URL(specifier+extension,context.parentURL);
      if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === layoutModule) return { format: 'module', shortCircuit: true, source: "export function AdminLayout({children}) { return children; }" };
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
const originalAdapter=axios.defaults.adapter;
HTMLElement.prototype.scrollIntoView=()=>{};
let root,container,calls,status,gate,reply,errorCode;
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
axios.defaults.adapter=async config=>{
  const body=JSON.parse(config.data);calls.push({body,config});
  assert.ok(body.messages.length<=30);assert.ok(body.messages.length>=1);
  for(const row of body.messages){assert.deepEqual(Object.keys(row).sort(),['content','role']);assert.ok(['user','assistant'].includes(row.role));assert.ok(Array.from(row.content).length<=8000);}
  if(gate)await gate.promise;
  if(status==='timeout')throw new axios.AxiosError('Synthetic timeout','ECONNABORTED',config);
  if(status!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,status?{status,data:{message:'INTERNAL DETAILS',code:errorCode},headers:{'retry-after':'1'}}:undefined);
  return {config,status:200,statusText:'OK',headers:{},data:{reply:reply===undefined?'Respuesta '+calls.length:reply}};
};
const {AISupportChat}=await import('../src/components/AISupportChat.tsx');
const {buildSupportContext}=await import('../src/utils/supportChat.ts');
beforeEach(async()=>{
  calls=[];status=null;gate=null;reply=undefined;errorCode=undefined;container=document.createElement('div');document.body.append(container);root=createRoot(container);
  await act(async()=>root.render(createElement(AISupportChat)));await click(container.querySelector('[title="Soporte IA"]'));
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
after(()=>{axios.defaults.adapter=originalAdapter;dom.window.close();});
const button=name=>container.querySelector(`[aria-label="${name}"]`)||[...container.querySelectorAll('button')].find(node=>node.textContent===name);
const click=node=>act(async()=>{assert.ok(node);node.click();});
const fill=value=>act(async()=>{
  const input=container.querySelector('input');Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));
});
const send=async text=>{await fill(text);await click(button('Enviar pregunta'));};
const log=()=>container.querySelector('[role="log"]').textContent;
test('fifty questions continue within the API limit while the complete transcript remains visible',async()=>{
  for(let index=1;index<=50;index++)await send('Pregunta '+index);
  assert.equal(calls.length,50);assert.equal(container.querySelector('[role="alert"]'),null);
  assert.match(log(),/Pregunta 1Respuesta 1/);assert.match(log(),/Pregunta 16Respuesta 16/);assert.match(log(),/Pregunta 50Respuesta 50/);
  const last=calls.at(-1).body.messages;assert.equal(last.length,29);assert.deepEqual(last[0],{role:'user',content:'Pregunta 36'});assert.deepEqual(last.at(-1),{role:'user',content:'Pregunta 50'});
});
for(const failure of [0,422,429,500,502,'timeout'])test(`failure ${failure} is separate from the transcript and retries without duplicating the question`,async()=>{
  await send('Pregunta anterior');status=failure;await send('Pregunta conservada');
  assert.ok(container.querySelector('[role="alert"]'));assert.equal(log().split('Pregunta conservada').length-1,1);assert.match(log(),/Sin respuesta/);
  assert.doesNotMatch(log(),/ocurrió un error|INTERNAL DETAILS/);
  if(failure===429)assert.match(container.querySelector('[role="alert"]').textContent,/límite temporal/);
  if(failure===429) await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1100));});
  status=null;await click(button('Reintentar pregunta'));assert.equal(container.querySelector('[role="alert"]'),null);
  assert.equal(log().split('Pregunta conservada').length-1,1);assert.doesNotMatch(log(),/Sin respuesta/);assert.deepEqual(calls[1].body,calls[2].body);
});
test('a new question can follow a failed one without sending failed questions or error notices as model context',async()=>{
  status=500;await send('Pregunta fallida');status=null;await send('Pregunta nueva');
  assert.match(log(),/Pregunta fallida/);assert.match(log(),/Pregunta nueva/);assert.equal(container.querySelector('[role="alert"]'),null);
  assert.equal(calls[1].body.messages.some(row=>row.content==='Pregunta fallida'),false);
});
test('simultaneous clicks and Enter send only one request until its response arrives',async()=>{
  gate=deferred();await fill('Solicitud única');await act(async()=>{
    const save=button('Enviar pregunta');save.click();save.click();container.querySelector('input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  });
  assert.equal(calls.length,1);assert.equal(container.querySelector('input').disabled,true);assert.ok(container.querySelector('[role="status"]'));
  await act(async()=>gate.resolve());assert.equal(container.querySelector('input').disabled,false);assert.match(log(),/Respuesta 1/);
});
for(const outcome of ['success','failure'])test(`reset during a pending ${outcome} discards late results and starts a clean conversation`,async()=>{
  gate=deferred();const old=gate;if(outcome==='failure')status=500;await send('Conversación anterior');
  await click(button('Nueva conversación'));assert.doesNotMatch(log(),/Conversación anterior/);assert.equal(container.querySelector('input').disabled,false);
  assert.equal(calls[0].config.signal.aborted,true);await act(async()=>old.resolve());
  gate=null;status=null;assert.equal(container.querySelector('[role="alert"]'),null);assert.doesNotMatch(log(),/Respuesta 1|Conversación anterior/);
  await send('Nueva pregunta');assert.equal(calls[1].body.messages.some(row=>row.content==='Conversación anterior'),false);assert.match(log(),/Nueva pregunta/);
});
test('hiding and reopening the chat preserves the pending conversation',async()=>{
  gate=deferred();await send('Pregunta en curso');await click(button('Cerrar soporte'));assert.equal(container.querySelector('[role="dialog"]'),null);
  await act(async()=>gate.resolve());await click(container.querySelector('[title="Soporte IA"]'));assert.match(log(),/Pregunta en cursoRespuesta 1/);
});
test('an invalid response retains the question and permits recovery',async()=>{
  reply='';await send('Pregunta sin respuesta');assert.ok(container.querySelector('[role="alert"]'));assert.doesNotMatch(container.textContent,/Invalid support response/);
  assert.equal(calls[0].config.timeout,100000);assert.equal(container.querySelector('input').maxLength,8000);
  reply='Respuesta válida';await click(button('Reintentar pregunta'));assert.match(log(),/Respuesta válida/);assert.equal(container.querySelector('[role="alert"]'),null);
});
test('missing provider configuration is shown as unavailability instead of a model response',async()=>{
  status=503;errorCode='ai_not_configured';await send('Consulta sin proveedor');
  assert.match(container.querySelector('[role="alert"]').textContent,/no está habilitado/);
  assert.doesNotMatch(log(),/DEEPSEEK_API_KEY|INTERNAL DETAILS/);
  assert.doesNotMatch(container.textContent,/En línea/);
  status=null;await click(button('Reintentar pregunta'));
  assert.equal(container.querySelector('[role="alert"]'),null);
  assert.equal(log().split('Consulta sin proveedor').length-1,1);
});
test('context text respects the character limit without mutating visible messages or splitting Unicode characters',()=>{
  const history=[{role:'assistant',content:'🦙'.repeat(8001)},{role:'user',content:'Hola'}];const result=buildSupportContext(history);
  assert.equal(Array.from(result[0].content).length,8000);assert.equal(Array.from(history[0].content).length,8001);
});

// Exhaustion is distinct from a short throttle, and resetting the transcript cannot bypass it.
test('daily quota preserves the failed question and blocks sends and retries even after reset',async()=>{
  status=429;errorCode='ai_daily_limit';await send('Consulta con cuota agotada');
  assert.match(container.querySelector('[role="alert"]').textContent,/cuota diaria/);
  assert.equal(button('Reintentar pregunta').disabled,true);
  await fill('Otra consulta');assert.equal(button('Enviar pregunta').disabled,true);
  await click(button('Nueva conversación'));await fill('Intento después de limpiar');
  assert.equal(button('Enviar pregunta').disabled,true);assert.equal(calls.length,1);
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1100));});
  status=null;await click(button('Enviar pregunta'));assert.equal(calls.length,2);
});
test('privacy notice identifies the processor and an oversized request gives an actionable safe error',async()=>{
  assert.match(container.textContent,/Cloudflare Workers AI/);assert.doesNotMatch(container.textContent,/DeepSeek/);
  status=422;await send('Texto demasiado largo');assert.match(container.querySelector('[role="alert"]').textContent,/Acorta los textos/);
  assert.doesNotMatch(container.textContent,/INTERNAL DETAILS/);
});
