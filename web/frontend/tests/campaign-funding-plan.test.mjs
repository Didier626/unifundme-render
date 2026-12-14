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
let root,container,rows,calls,status,gates,errors,goal,campaignStatus,lostSave;
const item=(id='first',amount=300)=>({id,campaignId:'campaign',category:'Laboratorio '+id,description:'Presupuesto real',amount,percentage:90,sortOrder:0,createdAt:'2026-01-01',updatedAt:'2026-01-01'});
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
axios.defaults.adapter=async config=>{
  if(config.url.endsWith('/disbursements'))return {config,status:200,statusText:'OK',headers:{},data:{data:{stages:[],canRequest:false,previousIncomplete:false}}};
  const operation=config.method==='put'?'save':config.url.endsWith('/funding-plan')?'list':'meta';
  calls.push({operation,url:config.url,body:config.data?JSON.parse(config.data):null});
  const snapshot=structuredClone(rows);
  if(gates[operation])await gates[operation].promise;
  if(status[operation]!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,status[operation]?{status:status[operation],data:{message:status[operation]===422?'Revisa las partidas del plan.':'INTERNAL DETAILS'}}:undefined);
  let data;
  if(operation==='meta')data=config.url.startsWith('/admin/')?{goal_amount:goal,currency:'BOB',status:campaignStatus}:{goalAmount:goal,currency:'BOB',status:campaignStatus};
  else if(operation==='save'){
    rows=JSON.parse(config.data).fundingPlan.map(row=>({...item(row.id,row.amount),...row}));data=structuredClone(rows);
    if(lostSave){lostSave=false;throw new axios.AxiosError('Response lost','ERR_NETWORK',config);}
  }else data=snapshot;
  return {config,status:200,statusText:'OK',headers:{},data:{data}};
};
const {FundAllocationPlan}=await import('../src/components/campaign-detail/transparency/FundAllocationPlan.tsx');
const {CampaignFundingPlanTab}=await import('../src/components/CampaignFundingPlanTab.tsx');
const {formatBudgetMoney,fundingPlanPercentage,fundingPlanTotals}=await import('../src/utils/fundingPlan.ts');
beforeEach(()=>{
  rows=[item()];calls=[];status={list:null,meta:null,save:null};gates={};errors=[];goal=1000;campaignStatus='draft';lostSave=false;
  console.error=(...args)=>errors.push(args);localStorage.setItem('accessToken','owner');
  container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{try{await act(async()=>root.unmount());container.remove();assert.deepEqual(errors,[]);}finally{console.error=originalError;}});
after(()=>{axios.defaults.adapter=originalAdapter;dom.window.close();});
const mount=(component=FundAllocationPlan,props={})=>act(async()=>root.render(createElement(MemoryRouter,null,createElement(component,{campaignId:'campaign',goalAmount:goal,currency:'BOB',...props}))));
const button=text=>[...container.querySelectorAll('button')].find(node=>node.textContent===text||node.getAttribute('aria-label')===text);
const click=node=>act(async()=>{assert.ok(node);node.click();});
const field=label=>{const node=[...container.querySelectorAll('label')].find(item=>[...item.childNodes].filter(child=>child.nodeType===Node.TEXT_NODE).map(child=>child.textContent).join('')===label);assert.ok(node,label);return document.getElementById(node.htmlFor);};
const fill=(label,text)=>act(async()=>{
  const node=field(label);const proto=node.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(node,text);node.dispatchEvent(new Event('input',{bubbles:true}));
});
const submit=()=>act(async()=>container.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));

test('public budget renders actual rows and ratios without invented categories or release guarantees',async()=>{
  rows=[item('actual',100.5)];goal=10000;await mount();
  assert.match(container.textContent,/Laboratorio actual/);assert.match(container.textContent,/1.01% de la meta/);assert.doesNotMatch(container.textContent,/90%|Producción y Desarrollo|Fondos Asegurados|Se liberan|Garantía de Auditoría/);
  assert.match(container.textContent,/presupuesto no representa gastos realizados/);assert.match(container.textContent,/presupuesto registrado es parcial/);
});

test('cent totals and percentage rounding remain consistent at half-cent percentage boundaries',()=>{
  assert.deepEqual(fundingPlanTotals([{amount:0.1},{amount:0.2}],1),{total:0.3,remaining:0.7,totalCents:30n,remainingCents:70n,percentage:30});
  assert.equal(fundingPlanPercentage(100.5,10000),1.01);assert.equal(fundingPlanPercentage(333.33,1000),33.33);
});

test('loading and confirmed empty budgets remain distinct without a default distribution',async()=>{
  rows=[];gates.list=deferred();await mount();assert.ok(container.querySelector('[role="status"]'));assert.doesNotMatch(container.textContent,/Todavía no/);
  await act(async()=>gates.list.resolve());assert.match(container.textContent,/Todavía no se ha registrado un plan/);assert.equal(container.querySelectorAll('article').length,0);
});

for(const failure of [0,500,401])test(`public budget query ${failure} shows an error and can recover`,async()=>{
  status.list=failure;await mount();assert.ok(container.querySelector('[role="alert"]'));assert.doesNotMatch(container.textContent,/Todavía no|INTERNAL DETAILS/);
  if(failure===401)assert.ok(container.querySelector('a[href="/login"]'));
  else{status.list=null;await click(button('Reintentar'));assert.match(container.textContent,/Laboratorio first/);}
});

test('late budget responses cannot replace the currently requested campaign',async()=>{
  gates.list=deferred();const gate=gates.list;await mount();gates.list=null;rows=[item('second')];await mount(FundAllocationPlan,{campaignId:'second'});
  await act(async()=>gate.resolve());assert.match(container.textContent,/Laboratorio second/);assert.doesNotMatch(container.textContent,/Laboratorio first/);
});

test('failed save preserves fields and blocks duplicate submissions before retrying',async()=>{
  await mount(CampaignFundingPlanTab);await click(button('Editar plan'));await fill('Categoría de la partida 1','Borrador conservado');
  status.save=422;gates.save=deferred();await act(async()=>{
    const form=container.querySelector('form');form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  });
  assert.equal(calls.filter(row=>row.operation==='save').length,1);assert.equal(container.querySelector('fieldset').disabled,true);
  await act(async()=>gates.save.resolve());assert.equal(field('Categoría de la partida 1').value,'Borrador conservado');assert.ok(container.querySelector('[role="alert"]'));
  status.save=null;gates.save=null;await submit();assert.equal(container.querySelector('form'),null);assert.match(container.textContent,/Borrador conservado/);
});

test('lost save responses retain item identities and can be confirmed without duplicating rows',async()=>{
  rows=[];await mount(CampaignFundingPlanTab);await click(button('Definir plan'));
  await fill('Categoría de la partida 1','Partida recuperada');await fill('Monto de la partida 1 (BOB)','250');
  lostSave=true;await submit();assert.ok(container.querySelector('[role="alert"]'));assert.equal(field('Categoría de la partida 1').value,'Partida recuperada');
  const first=calls.find(row=>row.operation==='save').body;await submit();const last=calls.filter(row=>row.operation==='save').at(-1).body;
  assert.equal(first.fundingPlan[0].id,last.fundingPlan[0].id);assert.equal(rows.length,1);assert.equal(container.querySelector('form'),null);
});

test('reordering and removal only persist on save and an empty plan can be cleared',async()=>{
  rows=[item('first',100),{...item('second',200),sortOrder:1}];await mount(CampaignFundingPlanTab);await click(button('Editar plan'));
  await click(button('Subir partida 2'));assert.equal(field('Categoría de la partida 1').value,'Laboratorio second');
  await click(button('Quitar partida 2'));assert.equal(calls.filter(row=>row.operation==='save').length,0);
  await submit();assert.equal(rows.length,1);assert.equal(rows[0].id,'second');
  await click(button('Editar plan'));await click(button('Quitar partida 1'));await submit();assert.deepEqual(rows,[]);assert.match(container.textContent,/Todavía no se ha registrado/);
});

test('readonly and failed context queries never enable an editor or fake an empty plan',async()=>{
  status.meta=500;await mount(CampaignFundingPlanTab);assert.ok(container.querySelector('[role="alert"]'));assert.equal(button('Definir plan'),undefined);assert.doesNotMatch(container.textContent,/Todavía no/);
  status.meta=null;campaignStatus='published';await click(button('Reintentar'));assert.equal(button('Editar plan'),undefined);assert.match(container.textContent,/solo se puede editar/);
  campaignStatus='draft';await mount(CampaignFundingPlanTab,{adminView:true});assert.equal(button('Editar plan'),undefined);assert.match(container.textContent,/Consulta administrativa/);
  assert.ok(calls.some(row=>row.url==='/admin/campaigns/campaign/funding-plan'));
});

test('over-budget drafts show the excess without changing planned amounts or inventing coverage',async()=>{
  await mount(CampaignFundingPlanTab);await click(button('Editar plan'));await fill('Monto de la partida 1 (BOB)','1200');
  assert.match(container.textContent,/El plan supera la meta/);await submit();assert.equal(rows[0].amount,1200);
  assert.match(container.textContent,/El plan cubre 120%/);assert.match(container.textContent,/Exceso sobre la meta/);
});

test('budget money preserves cents and the stated currency even in large aggregate totals',()=>{
  assert.equal(formatBudgetMoney(100.5),'Bs. 100,50');assert.equal(formatBudgetMoney(100.5,'USD'),'USD 100,50');
  const totals=fundingPlanTotals(Array.from({length:30},()=>({amount:9999999999999.99})),1000);
  assert.equal(formatBudgetMoney(totals.totalCents),'Bs. 299.999.999.999.999,70');
});
