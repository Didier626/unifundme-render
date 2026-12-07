import test, {beforeEach, afterEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync, existsSync} from 'node:fs';
import ts from 'typescript';
import {JSDOM} from 'jsdom';
import {act, createElement, useState} from 'react';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {url:'http://localhost'});
for (const name of ['window','document','navigator','HTMLElement','Node','Event','MouseEvent']) Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
globalThis.localStorage=dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createRoot}=await import('react-dom/client');
registerHooks({
  resolve(specifier,context,next) {
    if(specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) for(const ext of ['.ts','.tsx']) {
      const url=new URL(specifier+ext,context.parentURL);if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if(!url.endsWith('.tsx') || !url.includes('/frontend/src/'))return next(url,context);
    return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2023}}).outputText};
  },
});
const originalAdapter=axios.defaults.adapter;
const profile={id:'profile',firstName:'Nombre',lastName:'Prueba',bio:'Una biografía de prueba con más de treinta caracteres.',displayName:'nombre',investorType:'individual'};
let root,container,failure,gate,saved,calls,creating,latest;
axios.defaults.adapter=async config=>{
  if(config.method==='get') {
    if(creating)throw new axios.AxiosError('Missing','ERR_BAD_RESPONSE',config,null,{status:404,data:{message:'Not found'}});
    return {config,status:200,statusText:'OK',headers:{},data:{data:saved}};
  }
  calls.push({method:config.method,data:JSON.parse(config.data)});
  if(gate)await gate.promise;
  if(failure!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,failure?{status:failure,data:{message:'Revisa los datos ingresados.'}}:undefined);
  saved={...profile,...JSON.parse(config.data)};creating=false;
  return {config,status:200,statusText:'OK',headers:{},data:{data:saved}};
};
const {useEntrepreneurProfile}=await import('../src/hooks/useEntrepreneurProfile.ts');
const {useInvestorProfile}=await import('../src/hooks/useInvestorProfile.ts');
const {EditProfileModal:EntrepreneurEditor}=await import('../src/components/entrepreneur-profile/EditProfileModal.tsx');
const {EditProfileModal:InvestorEditor}=await import('../src/components/investor-profile/EditProfileModal.tsx');
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
function Harness({useProfile,Editor}) {
  const state=useProfile();latest=state;
  const [open,setOpen]=useState(true);
  return createElement(Editor,{type:open?'profile':null,profile:state.profile,saving:state.saving,error:state.error,
    onClose:()=>setOpen(false),onSave:async(_section,data)=>{
      const ok=await state.submitProfile(data);if(ok)setOpen(false);return ok;
    }});
}
beforeEach(()=>{
  failure=null;gate=null;saved={...profile};calls=[];creating=false;
  localStorage.setItem('accessToken','test');container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
after(()=>{axios.defaults.adapter=originalAdapter;dom.window.close();});
const click=node=>act(async()=>{assert.ok(node);node.click();});
const button=text=>[...container.querySelectorAll('button')].find(node=>node.textContent.includes(text));
const fill=(name,text)=>act(async()=>{
  const node=container.querySelector(`[name="${name}"]`);assert.ok(node);
  const proto=node.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(node,text);node.dispatchEvent(new Event('input',{bubbles:true}));
});
for(const [name,useProfile,Editor] of [['entrepreneur',useEntrepreneurProfile,EntrepreneurEditor],['donor',useInvestorProfile,InvestorEditor]]) {
  const mount=()=>act(async()=>root.render(createElement(Harness,{useProfile,Editor})));
  for(const create of [false,true]) for(const status of [409,422,500,0])test(`${name}: ${create?'create':'update'} ${status} retains fields and retries successfully`,async()=>{
    creating=create;failure=status;await mount();
    await fill('firstName','Cambio conservado');await fill('lastName','Apellido modificado');await fill('bio','Una biografía modificada que debe conservarse tras un error.');
    await click(button('Confirmar cambios'));
    assert.ok(container.querySelector('[role="dialog"]'));assert.ok(container.querySelector('[role="alert"]'));
    assert.equal(container.querySelector('[name="firstName"]').value,'Cambio conservado');
    assert.equal(container.querySelector('[name="lastName"]').value,'Apellido modificado');
    assert.match(container.querySelector('[name="bio"]').value,/debe conservarse/);
    assert.equal(saved.firstName,'Nombre');assert.equal(latest.successMessage,null);
    if(status===409)assert.match(container.querySelector('[role="alert"]').textContent,/nombre público ya está en uso/);
    if(status===0)assert.match(container.querySelector('[role="alert"]').textContent,/conexión/);
    failure=null;await click(button('Confirmar cambios'));
    assert.equal(container.querySelector('[role="dialog"]'),null);assert.equal(saved.firstName,'Cambio conservado');
    assert.equal(latest.profile.firstName,'Cambio conservado');assert.match(latest.successMessage,/exitosamente/);
    assert.equal(calls.length,2);assert.equal(calls[0].method,create?'post':'put');assert.deepEqual(calls[0].data,calls[1].data);
  });
  test(`${name}: simultaneous clicks and dismissal are blocked while saving`,async()=>{
    await mount();await fill('firstName','Guardado único');gate=deferred();
    await act(async()=>{const save=button('Confirmar cambios');save.click();save.click();});
    assert.equal(calls.length,1);assert.equal(container.querySelector('fieldset').disabled,true);
    assert.equal(button('Descartar').disabled,true);assert.equal(container.querySelector('[aria-label="Cerrar editor"]').disabled,true);
    await click(button('Descartar'));await click(container.firstElementChild);
    assert.ok(container.querySelector('[role="dialog"]'));assert.equal(calls.length,1);
    await act(async()=>gate.resolve());assert.equal(container.querySelector('[role="dialog"]'),null);assert.equal(saved.firstName,'Guardado único');
  });
  test(`${name}: local validation and explicit discard do not send changes`,async()=>{
    await mount();await fill('firstName','A');await click(button('Confirmar cambios'));assert.equal(calls.length,0);
    assert.ok(container.querySelector('[role="dialog"]'));await click(button('Descartar'));
    assert.equal(container.querySelector('[role="dialog"]'),null);assert.equal(saved.firstName,'Nombre');
  });
  test(`${name}: unexpected save rejection stays visible and permits retry`,async()=>{
    let attempts=0;
    await act(async()=>root.render(createElement(Editor,{type:'profile',profile,saving:false,onClose:()=>{},onSave:async()=>{attempts++;throw new Error('Unexpected');}})));
    await fill('firstName','Cambio conservado');await click(button('Confirmar cambios'));
    assert.ok(container.querySelector('[role="alert"]'));assert.equal(container.querySelector('[name="firstName"]').value,'Cambio conservado');
    await click(button('Confirmar cambios'));assert.equal(attempts,2);
  });
}
