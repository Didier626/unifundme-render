import test, { beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {url:'http://localhost'});
for (const name of ['window','document','navigator','HTMLElement','Node','Event','MouseEvent']) Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {createRoot} = await import('react-dom/client');
const shells = ['Navbar','ProfileHeader','ProfileSidebar','ProfileTabs','EditProfileModal','NewCampaignFAB','CampaignForm','KYCUploadModal'];
const virtual = name => new URL('./__donor_'+name+'.mjs',import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    const shell = shells.find(name=>specifier.endsWith('/'+name));
    if (shell) return {url:virtual(shell),shortCircuit:true};
    if (specifier.startsWith('.') && context.parentURL?.includes('/frontend/src/')) for (const extension of ['.ts','.tsx']) {
      const url = new URL(specifier+extension,context.parentURL);
      if (existsSync(url)) return {url:url.href,shortCircuit:true};
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    const name = shells.find(shell=>url===virtual(shell));
    if (name) {
      return {format:'module',shortCircuit:true,source: name === 'EditProfileModal'
        ? "import {createElement} from 'react'; export function EditProfileModal({type}) {return type?createElement('div',{role:'dialog'},'Editor de perfil'):null;}"
        : name === 'ProfileHeader' ? "import {createElement} from 'react'; export function ProfileHeader({profile}) {return createElement('p',null,profile?.firstName);}"
        : name === 'NewCampaignFAB' ? "import {createElement} from 'react'; export function NewCampaignFAB() {return createElement('button',null,'Lanzar campaña');}"
        : `export function ${name}(){return null;}`};
    }
    if (!url.endsWith('.tsx') || !url.includes('/frontend/src/')) return next(url,context);
    return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2023}}).outputText};
  },
});
const originalAdapter=axios.defaults.adapter;
const endpoint='/entrepreneurs/me/profile';
let root,container,status,gate,calls,latest,campaign,actionStatus,actionGate,listFailure,listGate;
const profile={id:'profile',firstName:'Emprendedor recuperado',lastName:'Prueba',bio:'Una biografía suficientemente larga para este perfil.',identityVerified:true};
axios.defaults.adapter=async config=>{
  calls.push({url:config.url,method:config.method});
  if(config.url===endpoint) {
    if(gate)await gate.promise;
    if(status!==null)throw new axios.AxiosError('Synthetic failure','ERR_BAD_RESPONSE',config,null,status?{status,data:{message:'INTERNAL DETAILS'}}:undefined);
    return {config,status:200,statusText:'OK',headers:{},data:{data:profile}};
  }
  const campaignEndpoint = '/entrepreneurs/me/campaigns';
  if (config.url?.startsWith(campaignEndpoint) && config.method === 'post') {
    if (actionGate) await actionGate.promise;
    if (actionStatus !== null) throw new axios.AxiosError('Action rejected','ERR_BAD_RESPONSE',config,null,actionStatus ? {status:actionStatus,data:{message:'No se pudo completar la acción de campaña.'}} : undefined);
    campaign = {...campaign,status:config.url.endsWith('/publish') ? 'published' : 'pending_review'};
    return {config,status:200,statusText:'OK',headers:{},data:{data:campaign}};
  }
  if (config.url === campaignEndpoint) {
    if (listGate) await listGate.promise;
    if (listFailure !== null) throw new axios.AxiosError('List rejected','ERR_BAD_RESPONSE',config,null,listFailure ? {status:listFailure,data:{}} : undefined);
    const data = campaign ? [campaign] : [];
    return {config,status:200,statusText:'OK',headers:{},data:{data:{data,meta:{totalItems:data.length,itemCount:data.length,itemsPerPage:100,totalPages:1,currentPage:1}}}};
  }
  if (campaign && config.url === campaignEndpoint + '/' + campaign.id)
    return {config,status:200,statusText:'OK',headers:{},data:{data:campaign}};
  if (config.url?.endsWith('/history'))
    return {config,status:200,statusText:'OK',headers:{},data:{data:[]}};
  return {config,status:200,statusText:'OK',headers:{},data:{data:{data:[],meta:{totalItems:0,itemCount:0,itemsPerPage:100,totalPages:0,currentPage:1}}}};
};
const {EntrepreneurProfilePage}=await import('../src/pages/EntrepreneurProfilePage.tsx');
const {useEntrepreneurProfile}=await import('../src/hooks/useEntrepreneurProfile.ts');
beforeEach(()=>{
  campaign=null;actionStatus=null;actionGate=null;listFailure=null;listGate=null;
  status=null;gate=null;calls=[];container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
after(()=>{axios.defaults.adapter=originalAdapter;dom.window.close();});
const mount=()=>act(async()=>root.render(createElement(MemoryRouter,null,createElement(EntrepreneurProfilePage))));
const waitOnboarding=()=>act(async()=>new Promise(resolve=>setTimeout(resolve,850)));
const retry=()=>act(async()=>{const button=[...container.querySelectorAll('button')].find(node=>node.textContent==='Reintentar');assert.ok(button);button.click();});
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
for(const failure of [0,500,401,403])test(`profile query ${failure} never claims absence or opens onboarding`,async()=>{
  status=failure;await mount();await waitOnboarding();
  assert.ok(container.querySelector('[role="alert"]'));assert.equal(container.querySelector('[role="dialog"]'),null);
  assert.doesNotMatch(container.textContent,/¡Casi listo|Completar ahora|Lanzar campaña|INTERNAL DETAILS|Emprendedor recuperado/);
  assert.equal(calls.filter(call=>call.url===endpoint).length,1);
  assert.equal(calls.filter(call=>call.method==='post').length,0);
  if(failure===401) {
    const link=container.querySelector('a[href="/login"]');assert.ok(link);assert.equal(link.textContent,'Iniciar sesión');
    assert.equal([...container.querySelectorAll('button')].some(node=>node.textContent==='Reintentar'),false);
  }else if(failure!==403) {
    status=null;await retry();assert.match(container.textContent,/Emprendedor recuperado/);
    assert.equal(container.querySelector('[role="alert"]'),null);await waitOnboarding();assert.equal(container.querySelector('[role="dialog"]'),null);
  }
});
test('pending initial and retry queries show loading and never offer creation',async()=>{
  gate=deferred();await mount();assert.ok(container.querySelector('[role="status"]'));await waitOnboarding();
  assert.equal(container.querySelector('[role="dialog"]'),null);assert.doesNotMatch(container.textContent,/Completar ahora|Lanzar campaña/);
  status=500;await act(async()=>gate.resolve());gate=deferred();await retry();
  assert.ok(container.querySelector('[role="status"]'));assert.equal(container.querySelector('[role="alert"]'),null);await waitOnboarding();assert.equal(container.querySelector('[role="dialog"]'),null);
  status=null;await act(async()=>gate.resolve());assert.match(container.textContent,/Emprendedor recuperado/);
});
test('a confirmed missing profile offers onboarding, including after a failed query is retried',async()=>{
  status=500;await mount();await waitOnboarding();assert.equal(container.querySelector('[role="dialog"]'),null);
  status=404;await retry();assert.match(container.textContent,/¡Casi listo para emprender!|Completar ahora/);
  await waitOnboarding();assert.ok(container.querySelector('[role="dialog"]'));assert.equal(container.querySelector('[role="alert"]'),null);
});
test('an initially confirmed missing profile starts onboarding only once',async()=>{
  status=404;await mount();await waitOnboarding();assert.ok(container.querySelector('[role="dialog"]'));assert.match(container.textContent,/Completar ahora/);
  assert.equal(calls.filter(call=>call.url===endpoint).length,1);
});
for (const failedStatus of [0,500]) {
  test(`campaign list ${failedStatus}: failure hides empty state, pending retry blocks duplicate reads and recovers campaigns`,async()=>{
    listFailure=failedStatus;
    await mount();
    assert.match(container.textContent,/Emprendedor recuperado/);
    assert.ok(container.querySelector('[role="alert"]'));
    assert.doesNotMatch(container.textContent,/Sin campañas en esta categoría/);
    listGate=deferred();
    await act(async()=>{
      const button=[...container.querySelectorAll('button')].find(node=>node.textContent==='Reintentar');
      button.click();
      button.click();
    });
    assert.ok(container.querySelector('[role="status"][aria-label="Cargando campañas"]'));
    assert.equal(container.querySelector('[role="alert"]'),null);
    assert.doesNotMatch(container.textContent,/Sin campañas en esta categoría/);
    assert.equal(calls.filter(call=>call.url==='/entrepreneurs/me/campaigns').length,2);
    campaign={id:'recovered',title:'Campaña recuperada',status:'draft',campaignType:'donation',goalAmount:1000,currentAmount:0,investorCount:0};
    listFailure=null;
    await act(async()=>listGate.resolve());
    assert.match(container.textContent,/Campaña recuperada/);
    assert.equal(container.querySelector('[role="alert"]'),null);
    assert.equal(container.querySelector('[aria-label="Cargando campañas"]'),null);
    assert.equal(calls.filter(call=>call.method!=='get').length,0);
  });
}
test('only a successful campaign list can show an empty state, including after retry',async()=>{
  listFailure=500;
  await mount();
  assert.doesNotMatch(container.textContent,/Sin campañas en esta categoría/);
  await retry();
  assert.ok(container.querySelector('[role="alert"]'));
  assert.doesNotMatch(container.textContent,/Sin campañas en esta categoría/);
  listFailure=null;
  await retry();
  assert.equal(container.querySelector('[role="alert"]'),null);
  assert.match(container.textContent,/Sin campañas en esta categoría/);
});
test('a successful initial empty campaign list shows the empty state',async()=>{
  await mount();
  assert.match(container.textContent,/Sin campañas en esta categoría/);
  assert.equal(container.querySelector('[role="alert"]'),null);
});
for (const failedStatus of [401,403]) {
  test(`campaign list ${failedStatus}: access error preserves the profile and hides empty state`,async()=>{
    listFailure=failedStatus;
    await mount();
    assert.match(container.textContent,/Emprendedor recuperado/);
    const alert=container.querySelector('[role="alert"]');
    assert.ok(alert);
    assert.doesNotMatch(container.textContent,/Sin campañas en esta categoría/);
    if (failedStatus===401) assert.ok(alert.querySelector('a[href="/login"]'));
    else assert.match(alert.textContent,/No tienes permisos/);
  });
}

const previewButton = text => [...document.querySelectorAll('[role="dialog"] button')]
  .find(node => node.textContent.trim() === text || node.getAttribute('aria-label') === text);
const clickPreview = text => act(async () => {
  const button = previewButton(text);
  assert.ok(button, text);
  button.click();
});
async function openCampaign(initialStatus) {
  campaign = {
    id:'campaign',title:'Campaña para revisión',status:initialStatus,campaignType:'donation',
    description:'Descripción de la campaña',shortDescription:'Resumen',goalAmount:1000,
    currentAmount:0,investorCount:0,createdAt:'2026-11-01T12:00:00Z',rewardTiers:[],
  };
  await mount();
  await act(async () => {
    const button = [...container.querySelectorAll('div')].find(node => node.textContent === campaign.title);
    assert.ok(button);
    button.click();
  });
  assert.ok(document.querySelector('[role="dialog"]'));
}
for (const action of [
  {initial:'draft',button:'Enviar revisión',endpoint:'submit-for-review',confirmed:'pending_review'},
  {initial:'approved',button:'Lanzar',endpoint:'publish',confirmed:'published'},
]) {
  for (const rejectedStatus of [0,409,422,500]) {
    test(`${action.endpoint}: rejection ${rejectedStatus} keeps preview and campaign, retry succeeds`,async context => {
      context.mock.method(console,'error',()=>{});
      await openCampaign(action.initial);
      actionStatus=rejectedStatus;
      await clickPreview(action.button);
      const dialog=document.querySelector('[role="dialog"]');
      assert.ok(dialog);
      assert.match(dialog.textContent,/Campaña para revisión/);
      assert.ok(dialog.querySelector('[role="alert"]'));
      assert.equal(previewButton(action.button).disabled,false);
      assert.equal(campaign.status,action.initial);
      actionStatus=null;
      await clickPreview(action.button);
      assert.equal(document.querySelector('[role="dialog"]'),null);
      assert.equal(campaign.status,action.confirmed);
      assert.equal(calls.filter(call=>call.method==='post' && call.url.endsWith('/'+action.endpoint)).length,2);
    });
  }
  test(`${action.endpoint}: pending clicks and close are blocked; confirmed write survives failed list`,async()=>{
    await openCampaign(action.initial);
    actionGate=deferred();
    await act(async()=>{
      const button=previewButton(action.button);
      // Dispatch twice before React commits the disabled state.
      button.dispatchEvent(new MouseEvent('click',{bubbles:true}));
      button.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    });
    assert.equal(previewButton(action.button).disabled,true);
    assert.equal(previewButton('Cerrar vista previa').disabled,true);
    await clickPreview('Cerrar vista previa');
    assert.ok(document.querySelector('[role="dialog"]'));
    assert.equal(calls.filter(call=>call.method==='post').length,1);
    listFailure=500;
    await act(async()=>actionGate.resolve());
    assert.equal(document.querySelector('[role="dialog"]'),null);
    assert.equal(campaign.status,action.confirmed);
    assert.match(container.querySelector('[role="alert"]').textContent,/No se pudo actualizar el listado/);
    listFailure=null;
    await retry();
    assert.equal(container.querySelector('[role="alert"]'),null);
    assert.equal(calls.filter(call=>call.method==='post').length,1);
  });
}
test('closing a failed preview and opening it again clears the previous action error',async context=>{
  context.mock.method(console,'error',()=>{});
  await openCampaign('draft');
  actionStatus=422;
  await clickPreview('Enviar revisión');
  assert.ok(document.querySelector('[role="dialog"] [role="alert"]'));
  await clickPreview('Cerrar vista previa');
  assert.equal(document.querySelector('[role="dialog"]'),null);
  await act(async()=>[...container.querySelectorAll('div')].find(node=>node.textContent===campaign.title).click());
  assert.ok(document.querySelector('[role="dialog"]'));
  assert.equal(document.querySelector('[role="dialog"] [role="alert"]'),null);
});
function Probe() {latest=useEntrepreneurProfile();return null;}
test('a save cannot create a profile while its existence is unknown or the query failed',async()=>{
  gate=deferred();await act(async()=>root.render(createElement(Probe)));
  let ok;await act(async()=>{ok=await latest.submitProfile(profile);});assert.equal(ok,false);assert.equal(latest.isNewProfile,false);
  status=500;await act(async()=>gate.resolve());assert.ok(latest.loadError);assert.equal(latest.isNewProfile,false);
  await act(async()=>{ok=await latest.submitProfile(profile);});assert.equal(ok,false);
  assert.equal(calls.filter(call=>call.method==='post'||call.method==='put').length,0);
});
