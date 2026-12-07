import test,{beforeEach,afterEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import ts from 'typescript';
import {JSDOM} from 'jsdom';
import {act,createElement} from 'react';
import {MemoryRouter} from 'react-router-dom';
import axios from 'axios';

const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://localhost'});
for(const name of ['window','document','navigator','HTMLElement','Node','Event','MouseEvent'])Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
globalThis.localStorage=dom.window.localStorage;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createRoot}=await import('react-dom/client');
registerHooks({
  resolve(specifier,context,next){
    if(specifier.startsWith('.')&&context.parentURL?.includes('/frontend/src/'))for(const ext of ['.ts','.tsx']){
      const url=new URL(specifier+ext,context.parentURL);if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return next(specifier,context);
  },
  load(url,context,next){
    if(!url.endsWith('.tsx')||!url.includes('/frontend/src/'))return next(url,context);
    return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2023}}).outputText};
  },
});
const originalAdapter=axios.defaults.adapter,originalError=console.error;
let root,container,rows,calls,status,gates,errors;
const stage=(id='stage',extra={})=>({id,campaignId:'campaign',title:'Validación real '+id,description:'Trabajo real registrado',targetDate:null,completedDate:null,status:'pending',progressPercentage:0,sortOrder:0,evidenceUrls:[],...extra});
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
axios.defaults.adapter=async config=>{
  const operation=config.method==='get'?'list':config.method==='delete'?'delete':config.url.endsWith('/evidence')?'upload':'save';
  calls.push({operation,url:config.url,body:operation==='upload'?config.data:config.data?JSON.parse(config.data):null});
  const snapshot=structuredClone(rows);
  if(gates[operation])await gates[operation].promise;
  if(status[operation]!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,status[operation]?{status:status[operation],data:{message:status[operation]===422?'Revisa los datos del hito.':'INTERNAL DETAILS'}}:undefined);
  let data;
  if(operation==='list')data=snapshot;
  else if(operation==='delete'){rows=[];data=null;}
  else if(operation==='upload'){
    const evidence={id:config.data.get('uploadId'),title:config.data.get('title'),description:config.data.get('description'),url:'/storage/milestones/report.pdf'};
    data={...rows[0],evidenceUrls:[evidence]};rows=[data];
  }else{
    data={...stage('saved'),...JSON.parse(config.data)};rows=[data];
  }
  return {config,status:200,statusText:'OK',headers:{},data:{data}};
};
const {ProjectMilestones}=await import('../src/components/campaign-detail/transparency/ProjectMilestones.tsx');
const {CampaignMilestonesTab}=await import('../src/components/CampaignMilestonesTab.tsx');
beforeEach(()=>{
  rows=[stage()];calls=[];status={list:null,save:null,upload:null,delete:null};gates={};errors=[];
  console.error=(...args)=>errors.push(args);localStorage.setItem('accessToken','owner');
  container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{try{await act(async()=>root.unmount());container.remove();assert.deepEqual(errors,[]);}finally{console.error=originalError;}});
after(()=>{axios.defaults.adapter=originalAdapter;dom.window.close();});
const mount=(component=ProjectMilestones,props={})=>act(async()=>root.render(createElement(MemoryRouter,null,createElement(component,{campaignId:'campaign',...props}))));
const button=text=>[...container.querySelectorAll('button')].find(node=>node.textContent===text);
const click=node=>act(async()=>{assert.ok(node);node.click();});
const field=label=>{const node=[...container.querySelectorAll('label')].find(item=>item.firstChild?.textContent===label);assert.ok(node,label);return document.getElementById(node.htmlFor);};
const fill=(label,text)=>act(async()=>{
  const node=field(label);const proto=node.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(node,text);node.dispatchEvent(new Event('input',{bubbles:true}));
});
const submit=()=>act(async()=>container.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));

test('public stages use actual states, progress and order without invented execution or funding thresholds',async()=>{
  rows=[stage('pending',{sortOrder:2}),stage('complete',{status:'completed',progressPercentage:100,completedDate:'2026-11-15',sortOrder:0}),stage('delayed',{status:'delayed',progressPercentage:20,sortOrder:1})];
  await mount();assert.match(container.textContent,/1 de 3 hitos completados/);assert.match(container.textContent,/Avance registrado: 40%/);
  assert.equal(container.querySelector('article').getAttribute('aria-label'),'Validación real complete');
  assert.match(container.textContent,/Retrasado/);assert.doesNotMatch(container.textContent,/Inicio de Operaciones|Umbral de Financiamiento|Próxima Fase/);
  assert.equal(container.querySelector('article[aria-label="Validación real pending"] progress').value,0);
});

test('loading and empty stages stay distinct and empty campaigns do not get default stages',async()=>{
  rows=[];gates.list=deferred();await mount();assert.ok(container.querySelector('[role="status"]'));assert.doesNotMatch(container.textContent,/Todavía no/);
  await act(async()=>gates.list.resolve());assert.match(container.textContent,/Todavía no se han registrado hitos/);assert.equal(container.querySelectorAll('article').length,0);
});

for(const failure of [0,500,401])test(`public query ${failure} is visible and can recover without pretending the list is empty`,async()=>{
  status.list=failure;await mount();assert.ok(container.querySelector('[role="alert"]'));assert.doesNotMatch(container.textContent,/Todavía no|INTERNAL DETAILS/);
  if(failure===401)assert.ok(container.querySelector('a[href="/login"]'));
  else{status.list=null;await click(button('Reintentar'));assert.match(container.textContent,/Validación real stage/);}
});

test('late data from another campaign cannot replace the currently requested stages',async()=>{
  gates.list=deferred();const gate=gates.list;await mount();gates.list=null;rows=[stage('second')];await mount(ProjectMilestones,{campaignId:'second'});
  await act(async()=>gate.resolve());assert.match(container.textContent,/Validación real second/);assert.doesNotMatch(container.textContent,/Validación real stage/);
});

test('failed save retains the editor and blocks duplicate submissions before a successful retry',async()=>{
  rows=[];await mount(CampaignMilestonesTab);await click(button('Nuevo hito'));await fill('Título del hito','Borrador conservado');
  status.save=422;gates.save=deferred();await act(async()=>{
    const form=container.querySelector('form');form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  });
  assert.equal(calls.filter(item=>item.operation==='save').length,1);assert.equal(container.querySelector('fieldset').disabled,true);
  await act(async()=>gates.save.resolve());assert.equal(field('Título del hito').value,'Borrador conservado');assert.ok(container.querySelector('[role="alert"]'));
  status.save=null;gates.save=null;await submit();assert.equal(container.querySelector('form'),null);assert.match(container.textContent,/Borrador conservado/);
});

test('owner query failures block creation and administrator mode only uses the administrative read endpoint',async()=>{
  status.list=500;await mount(CampaignMilestonesTab);assert.equal(button('Nuevo hito').disabled,true);assert.ok(container.querySelector('[role="alert"]'));assert.doesNotMatch(container.textContent,/Todavía no/);
  status.list=null;await mount(CampaignMilestonesTab,{readOnly:true});assert.equal(calls.at(-1).url,'/admin/campaigns/campaign/milestones');assert.equal(button('Nuevo hito'),undefined);assert.equal(button('Editar hito'),undefined);
});

test('failed evidence upload retains the file and identifier for a safe retry',async()=>{
  await mount(CampaignMilestonesTab);await click(button('Adjuntar evidencia'));await fill('Título de la evidencia','Informe conservado');
  await act(async()=>{const node=field('Archivo de evidencia');Object.defineProperty(node,'files',{value:[new File(['%PDF-1.4 evidence'],'report.pdf',{type:'application/pdf'})],configurable:true});node.dispatchEvent(new Event('change',{bubbles:true}));});
  status.upload=500;await submit();assert.ok(container.querySelector('[role="alert"]'));assert.equal(field('Título de la evidencia').value,'Informe conservado');
  const first=calls.find(item=>item.operation==='upload').body;
  status.upload=null;await submit();const second=calls.filter(item=>item.operation==='upload').at(-1).body;
  assert.equal(first.get('uploadId'),second.get('uploadId'));assert.equal(second.get('file').name,'report.pdf');assert.equal(container.querySelector('form'),null);assert.match(container.textContent,/Informe conservado/);
});

test('failed deletion keeps both the milestone and confirmation until retry succeeds',async()=>{
  await mount(CampaignMilestonesTab);await click(button('Eliminar hito'));status.delete=500;await click(button('Confirmar eliminación'));
  assert.ok(container.querySelector('article'));assert.ok(button('Confirmar eliminación'));assert.ok(container.querySelector('[role="alert"]'));
  status.delete=null;await click(button('Confirmar eliminación'));assert.equal(container.querySelector('article'),null);assert.match(container.textContent,/Todavía no/);
});
