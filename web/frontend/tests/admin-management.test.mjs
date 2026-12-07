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
const row=(id='admin')=>({id,email:id+'@example.test',access_level:'admin',is_active:true});
let root,container,rows,failures,gates,calls,confirmResult,confirmCalls;
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
axios.defaults.adapter=async config=>{
  const operation=config.method==='delete'?'revoke':config.method==='post'?'create':'list';
  calls.push({operation,url:config.url});
  if(gates[operation])await gates[operation].promise;
  if(failures[operation]!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,failures[operation]?{status:failures[operation],data:{message:failures[operation]===422?'No se puede eliminar este administrador.':'INTERNAL DETAILS'}}:undefined);
  if(operation==='revoke')rows=rows.filter(row=>!config.url.endsWith('/'+row.id));
  if(operation==='create')rows.push(row('created'));
  return {config,status:200,statusText:'OK',headers:{},data:{data:operation==='list'?structuredClone(rows):{}}};
};
const {SuperAdminDashboardPage}=await import('../src/pages/admin/SuperAdminDashboardPage.tsx');
beforeEach(()=>{
  rows=[row(),row('second'),{...row('super'),access_level:'super_admin'}];failures={list:null,revoke:null,create:null};gates={};calls=[];confirmResult=true;confirmCalls=0;
  window.confirm=()=>{confirmCalls++;return confirmResult;};
  container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
after(()=>{axios.defaults.adapter=originalAdapter;window.confirm=originalConfirm;dom.window.close();});
const mount=()=>act(async()=>root.render(createElement(MemoryRouter,null,createElement(SuperAdminDashboardPage))));
const buttons=text=>[...container.querySelectorAll('button')].filter(node=>node.textContent.includes(text));
const click=node=>act(async()=>{assert.ok(node);node.click();});
const revoke=()=>click(buttons('Revocar')[0]);
const fill=(type,value)=>act(async()=>{
  const input=container.querySelector(`input[type="${type}"]`);Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));
});
const submit=()=>act(async()=>container.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
for(const status of [0,500,401,403])test(`list ${status} is a visible failure rather than an empty list`,async()=>{
  failures.list=status;await mount();assert.ok(container.querySelector('[role="alert"]'));assert.equal(container.querySelector('table'),null);assert.equal(container.querySelector('form'),null);
  assert.doesNotMatch(container.textContent,/No hay administradores|INTERNAL DETAILS/);
  if(status===401)assert.ok(container.querySelector('a[href="/login"]'));
  else{failures.list=null;await click(buttons('Reintentar')[0]);assert.match(container.textContent,/second@example.test/);assert.equal(container.querySelector('[role="alert"]'),null);}
});
test('confirmed empty results show an explicit empty state',async()=>{
  rows=[];await mount();assert.match(container.textContent,/No hay administradores registrados/);assert.equal(container.querySelector('[role="alert"]'),null);
});
test('initial and retry queries have a distinct loading state',async()=>{
  gates.list=deferred();await mount();assert.ok(container.querySelector('[role="status"]'));assert.equal(container.querySelector('table'),null);
  failures.list=500;await act(async()=>gates.list.resolve());gates.list=deferred();await click(buttons('Reintentar')[0]);assert.equal(container.querySelector('[role="alert"]'),null);assert.equal(container.querySelector('table'),null);
  failures.list=null;await act(async()=>gates.list.resolve());assert.match(container.textContent,/admin@example.test/);
});
for(const status of [0,500,422,401,403])test(`revocation ${status} preserves the confirmed administrator and can be retried`,async()=>{
  await mount();failures.revoke=status;await revoke();assert.ok(container.querySelector('[role="alert"]'));assert.match(container.querySelector('table').textContent,/admin@example.test/);
  assert.equal(rows.length,3);assert.doesNotMatch(container.textContent,/Se revocaron|INTERNAL DETAILS/);assert.equal(calls.filter(row=>row.operation==='list').length,1);
  if(status===401)assert.ok(container.querySelector('a[href="/login"]'));
  else{failures.revoke=null;await click(buttons('Reintentar')[0]);assert.equal(container.querySelector('[role="alert"]'),null);assert.match(container.textContent,/Se revocaron los permisos de admin@example.test/);assert.equal(rows.length,2);assert.doesNotMatch(container.querySelector('table').textContent,/(?:^|\s)admin@example.test/);}
});
test('cancelling confirmation sends no request and changes no rows',async()=>{
  await mount();confirmResult=false;await revoke();assert.equal(calls.filter(row=>row.operation==='revoke').length,0);assert.equal(rows.length,3);
});
test('pending revocation blocks duplicate clicks and creation until refresh completes',async()=>{
  await mount();gates.revoke=deferred();await act(async()=>{const button=buttons('Revocar')[0];button.click();button.click();});
  await submit();assert.equal(calls.filter(row=>row.operation==='revoke').length,1);assert.equal(calls.filter(row=>row.operation==='create').length,0);assert.equal(confirmCalls,1);
  assert.equal(buttons('Crear administrador')[0].disabled,true);assert.equal(buttons('Revocar')[0].disabled,true);
  gates.list=deferred();await act(async()=>gates.revoke.resolve());assert.match(container.textContent,/Se revocaron/);assert.match(container.textContent,/Actualizando administradores/);assert.equal(buttons('Revocar')[0].disabled,true);
  await act(async()=>gates.list.resolve());assert.equal(buttons('Revocar')[0].disabled,false);
});
test('refresh failure after revocation keeps success and retries only the list',async()=>{
  await mount();failures.list=500;await revoke();assert.match(container.textContent,/Se revocaron los permisos/);assert.ok(container.querySelector('[role="alert"]'));assert.match(container.textContent,/Pueden estar desactualizados/);
  assert.doesNotMatch(container.querySelector('table').textContent,/(?:^|\s)admin@example.test/);assert.equal(buttons('Revocar')[0].disabled,true);
  failures.list=null;await click(buttons('Reintentar')[0]);assert.equal(container.querySelector('[role="alert"]'),null);assert.equal(calls.filter(row=>row.operation==='revoke').length,1);assert.equal(rows.length,2);
});
test('creation is guarded and a failed refresh never repeats the confirmed creation',async()=>{
  await mount();await fill('email','created@example.test');await fill('password','Password123');gates.create=deferred();
  await act(async()=>{const form=container.querySelector('form');form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
  assert.equal(calls.filter(row=>row.operation==='create').length,1);await revoke();assert.equal(confirmCalls,0);
  failures.list=500;await act(async()=>gates.create.resolve());assert.match(container.textContent,/Administrador creado con éxito/);assert.ok(container.querySelector('[role="alert"]'));assert.equal(container.querySelector('input[type="email"]').value,'');
  failures.list=null;await click(buttons('Reintentar')[0]);assert.match(container.querySelector('table').textContent,/created@example.test/);assert.equal(calls.filter(row=>row.operation==='create').length,1);
});
