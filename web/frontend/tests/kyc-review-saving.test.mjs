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
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event']) {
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
const originalConfirm=window.confirm;
const row=id=>({id,first_name:'Persona',last_name:id,email:id+'@example.test',updated_at:'2026-11-27T12:00:00Z',verification_documents:[]});
let root,container,rows,failures,gates,calls,unavailable,confirmResult;
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
axios.defaults.adapter=async config=>{
  const operation=config.method==='post'?'review':config.url.endsWith('/pending')?'list':'refresh';
  calls.push({operation,url:config.url,body:config.data?JSON.parse(config.data):null});
  if(gates[operation])await gates[operation].promise;
  if(failures[operation]!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,failures[operation]?{status:failures[operation],data:{message:failures[operation]===422?'Revisa los datos ingresados.':'INTERNAL DETAILS',...(unavailable?{code:'KYC_ALREADY_REVIEWED'}:{})}}:undefined);
  if(operation==='review')rows=rows.filter(row=>!config.url.includes('/'+row.id+'/review'));
  return {config,status:200,statusText:'OK',headers:{},data:{data:operation==='list'?structuredClone(rows):operation==='refresh'?rows.find(row=>config.url.endsWith('/'+row.id)):{}}};
};
const {AdminKycPage}=await import('../src/pages/admin/AdminKycPage.tsx');
beforeEach(()=>{
  rows=[row('first'),row('second')];failures={list:null,review:null,refresh:null};gates={};calls=[];unavailable=false;confirmResult=true;
  window.confirm=()=>confirmResult;container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
after(()=>{axios.defaults.adapter=originalAdapter;window.confirm=originalConfirm;dom.window.close();});
const buttons=text=>[...container.querySelectorAll('button')].filter(node=>node.textContent.includes(text)||node.getAttribute('aria-label')===text);
const click=node=>act(async()=>{assert.ok(node);node.click();});
const open=async()=>{await act(async()=>root.render(createElement(MemoryRouter,null,createElement(AdminKycPage))));await click(buttons('Revisar')[0]);};
const reason='El documento no permite leer los datos; adjunta una imagen nítida.';
const fill=()=>act(async()=>{const textarea=container.querySelector('textarea');Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(textarea,reason);textarea.dispatchEvent(new Event('input',{bubbles:true}));});
const choose=async action=>{if(action==='reject'){await click(buttons('Rechazar')[0]);await fill();}};
const send=action=>click(buttons(action==='approve'?'Aprobar KYC':'Confirmar rechazo')[0]);
for(const action of ['approve','reject']) {
  for(const status of [0,500,422,401,403])test(`${action} ${status} keeps the dialog and decision draft until successful retry`,async()=>{
    await open();await choose(action);failures.review=status;await send(action);
    assert.ok(container.querySelector('[role="dialog"]'));assert.ok(container.querySelector('[role="alert"]'));assert.equal(rows.length,2);
    assert.doesNotMatch(container.textContent,/INTERNAL DETAILS/);
    if(action==='reject')assert.equal(container.querySelector('textarea').value,reason);
    if(status===401)assert.ok(container.querySelector('a[href="/login"]'));
    failures.review=null;await send(action);assert.equal(container.querySelector('[role="dialog"]'),null);assert.equal(rows.length,1);
    assert.match(container.querySelector('table').textContent,/second@example.test/);assert.doesNotMatch(container.querySelector('table').textContent,/first@example.test/);
    const saves=calls.filter(row=>row.operation==='review');assert.equal(saves.length,2);assert.deepEqual(saves[0].body,saves[1].body);
    assert.equal(saves[0].body.action,action);if(action==='reject')assert.equal(saves[0].body.reason,reason);
  });
  test(`${action}: pending review blocks duplicate submissions, close and the other decision`,async()=>{
    await open();await choose(action);gates.review=deferred();await act(async()=>{const button=buttons(action==='approve'?'Aprobar KYC':'Confirmar rechazo')[0];button.click();button.click();});
    assert.equal(calls.filter(row=>row.operation==='review').length,1);assert.equal(buttons('Cerrar revisión KYC')[0].disabled,true);
    await click(buttons('Cerrar revisión KYC')[0]);assert.ok(container.querySelector('[role="dialog"]'));assert.equal(buttons('Aprobar KYC')[0].disabled,true);
    if(action==='reject'){assert.equal(container.querySelector('textarea').disabled,true);assert.equal(container.querySelector('textarea').value,reason);}
    await act(async()=>gates.review.resolve());assert.equal(container.querySelector('[role="dialog"]'),null);
  });
  test(`${action}: already reviewed conflicts preserve the draft and disable further decisions`,async()=>{
    await open();await choose(action);failures.review=422;unavailable=true;rows=[row('second')];await send(action);
    assert.ok(container.querySelector('[role="dialog"]'));assert.match(container.querySelector('[role="alert"]').textContent,/ya no está pendiente/);
    assert.equal(buttons('Aprobar KYC')[0].disabled,true);assert.equal(buttons(action==='reject'?'Confirmar rechazo':'Rechazar')[0].disabled,true);
    if(action==='reject')assert.equal(container.querySelector('textarea').value,reason);
    await click(buttons('Aprobar KYC')[0]);assert.equal(calls.filter(row=>row.operation==='review').length,1);
    await click(buttons('Cerrar revisión KYC')[0]);assert.equal(container.querySelector('[role="dialog"]'),null);assert.doesNotMatch(container.querySelector('table').textContent,/first@example.test/);
  });
}
test('cancelled approval and blank rejection never submit a decision',async()=>{
  await open();confirmResult=false;await send('approve');assert.equal(calls.filter(row=>row.operation==='review').length,0);
  await click(buttons('Rechazar')[0]);assert.equal(buttons('Confirmar rechazo')[0].disabled,true);assert.equal(container.querySelector('textarea').maxLength,2000);
});
test('a successful review closes even if refreshing the pending list fails',async()=>{
  await open();await choose('reject');failures.list=500;await send('reject');assert.equal(container.querySelector('[role="dialog"]'),null);
  assert.doesNotMatch(container.querySelector('table').textContent,/first@example.test/);assert.match(container.querySelector('table').textContent,/second@example.test/);
  assert.equal(calls.filter(row=>row.operation==='review').length,1);
});
