import type {Page,APIRequestContext} from '@playwright/test';
import {test,expect,fixtures as f,headers,data} from './fixtures';

const campaignId=f.campaigns.draft;
const base=`/api/v1/entrepreneurs/me/campaigns/${campaignId}`;
const planPath=base+'/funding-plan';
const publicPath=`/api/v1/campaigns/${campaignId}/funding-plan`;
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',r=>r.request().url().startsWith(baseURL!)?r.continue():r.abort());
});
async function session(page:Page,account:'owner'|'admin'='owner') {
  await page.addInitScript(({user,account})=>{
    localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);localStorage.setItem('userEmail',user.email);
    localStorage.setItem('userRole',account==='owner'?'entrepreneur':'admin');if(account==='admin')localStorage.setItem('adminAccessLevel','admin');
  },{user:f.accounts[account],account});
}
async function openPlan(page:Page,entry='/entrepreneur-campaigns') {
  await page.goto(entry);
  if(entry==='/entrepreneur-profile')await page.getByText('QA draft',{exact:true}).click();
  else await page.locator('article').filter({has:page.getByText('QA draft',{exact:true})}).getByRole('button',{name:'Vista previa',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'QA draft',exact:true});await modal.getByRole('button',{name:'Plan de fondos',exact:true}).click();return modal;
}
async function publish(request:APIRequestContext) {
  await data(await request.post(base+'/submit-for-review',{headers:headers('owner')}));
  expect((await request.patch(`/api/v1/admin/campaigns/${campaignId}/status`,{headers:headers('admin'),data:{status:'approved'}})).status()).toBe(200);
  await data(await request.post(base+'/publish',{headers:headers('owner')}));
}
async function seedPlan(request:APIRequestContext,amount=100) {
  return data(await request.put(planPath,{headers:headers('owner'),data:{fundingPlan:[{category:'Reactivos reales',description:'Plan original del propietario',amount}]}}));
}

for(const entry of ['/entrepreneur-campaigns','/entrepreneur-profile'])test(`${entry}: create, edit, reorder and publish the actual persisted budget`,async({page,request})=>{
  await session(page);let modal=await openPlan(page,entry);
  await expect(modal.getByText('Todavía no se ha registrado un plan de fondos para esta campaña.',{exact:true})).toBeVisible();
  await modal.getByRole('button',{name:'Definir plan',exact:true}).click();
  await modal.getByLabel('Categoría de la partida 1',{exact:true}).fill('Reactivos de laboratorio');
  await modal.getByLabel('Descripción de la partida 1',{exact:true}).fill('Presupuesto definido por el emprendedor');
  await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('600');
  await modal.getByRole('button',{name:'Añadir partida',exact:true}).click();
  await modal.getByLabel('Categoría de la partida 2',{exact:true}).fill('Transporte de muestras');
  await modal.getByLabel('Monto de la partida 2 (BOB)',{exact:true}).fill('300');
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();
  await expect(modal.getByRole('form',{name:'Editar presupuesto de campaña',exact:true})).toHaveCount(0);
  await expect(modal.getByText('El plan cubre 90% de la meta.',{exact:true})).toBeVisible();
  const original=await data(await request.get(planPath,{headers:headers('owner')}));expect(original).toHaveLength(2);
  modal=await openPlan(page,entry);await modal.getByRole('button',{name:'Editar plan',exact:true}).click();
  await expect(modal.getByLabel('Categoría de la partida 1',{exact:true})).toHaveValue('Reactivos de laboratorio');
  await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('650');
  await modal.getByRole('button',{name:'Subir partida 2',exact:true}).click();
  await expect(modal.getByLabel('Categoría de la partida 1',{exact:true})).toHaveValue('Transporte de muestras');
  await modal.getByRole('button',{name:'Quitar partida 1',exact:true}).click();
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();
  await expect(modal.getByRole('form',{name:'Editar presupuesto de campaña',exact:true})).toHaveCount(0);
  const [stored]=await data(await request.get(planPath,{headers:headers('owner')}));expect(stored.id).toBe(original[0].id);expect(stored.amount).toBe(650);expect(stored.percentage).toBe(65);
  await publish(request);await page.goto(`/campaign/${campaignId}?tab=transparencia`);
  const article=page.getByRole('article',{name:'Reactivos de laboratorio',exact:true});await expect(article).toContainText('65% de la meta');await expect(article).toContainText('Presupuesto definido por el emprendedor');
  await expect(page.getByText('El plan cubre 65% de la meta.',{exact:true})).toBeVisible();
  await expect(page.getByRole('article',{name:'Transporte de muestras',exact:true})).toHaveCount(0);
  await expect(page.getByText('Producción y Desarrollo Técnico',{exact:true})).toHaveCount(0);
  expect((await data(await request.get(publicPath)))[0].id).toBe(stored.id);
});

test('a public campaign without a plan shows an explicit empty state instead of sample categories',async({page})=>{
  await page.goto(`/campaign/${f.campaigns.published}?tab=transparencia`);
  await expect(page.getByText('Todavía no se ha registrado un plan de fondos para esta campaña.',{exact:true})).toBeVisible();
  await expect(page.getByText('Producción y Desarrollo Técnico',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Garantía de Auditoría y Trazabilidad de UniFundMe',{exact:true})).toHaveCount(0);
});

test('a public budget query error is visible and retry recovers the real plan',async({page,request})=>{
  await seedPlan(request,500);await publish(request);let fail=true;
  await page.route('**'+publicPath,r=>fail?r.fulfill({status:500,json:{message:'INTERNAL DETAILS'}}):r.continue());
  await page.goto(`/campaign/${campaignId}?tab=transparencia`);
  const alert=page.getByRole('alert');await expect(alert).toBeVisible();await expect(alert).not.toContainText('INTERNAL DETAILS');
  await expect(page.getByText('Todavía no se ha registrado un plan de fondos para esta campaña.',{exact:true})).toHaveCount(0);
  fail=false;await alert.getByRole('button',{name:'Reintentar',exact:true}).click();await expect(page.getByRole('article',{name:'Reactivos reales',exact:true})).toContainText('50% de la meta');
});

test('a lost budget response retains the draft and reuses the same row identifiers',async({page,request})=>{
  await session(page);const modal=await openPlan(page);await modal.getByRole('button',{name:'Definir plan',exact:true}).click();
  await modal.getByLabel('Categoría de la partida 1',{exact:true}).fill('Partida recuperada');await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('250');
  let first=true;
  await page.route('**'+planPath,async route=>{
    if(route.request().method()!=='PUT')return route.continue();
    const response=await route.fetch();expect(response.status()).toBe(200);
    if(first){first=false;await route.abort('failed');}else await route.fulfill({response});
  });
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByLabel('Categoría de la partida 1',{exact:true})).toHaveValue('Partida recuperada');
  const before=await data(await request.get(planPath,{headers:headers('owner')}));expect(before).toHaveLength(1);
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();await expect(modal.getByRole('form',{name:'Editar presupuesto de campaña',exact:true})).toHaveCount(0);
  const after=await data(await request.get(planPath,{headers:headers('owner')}));expect(after).toEqual(before);
});

test('rejected saves preserve the previous plan and disable repeated submissions while pending',async({page,request})=>{
  await seedPlan(request);await session(page);const modal=await openPlan(page);await modal.getByRole('button',{name:'Editar plan',exact:true}).click();
  await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('200');
  let fail=true,calls=0,release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+planPath,async route=>{
    if(route.request().method()!=='PUT')return route.continue();calls++;
    if(!fail)return route.continue();await gate;await route.fulfill({status:422,json:{message:'Revisa las partidas del plan.'}});
  });
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();
  await expect(modal.getByRole('button',{name:'Guardar plan',exact:true})).toBeDisabled();await expect(modal.getByRole('button',{name:'Cancelar edición del plan',exact:true})).toBeDisabled();expect(calls).toBe(1);
  release();await expect(modal.getByRole('alert')).toContainText('Revisa las partidas del plan.');await expect(modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true})).toHaveValue('200');
  expect((await data(await request.get(planPath,{headers:headers('owner')})))[0].amount).toBe(100);
  fail=false;await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();await expect(modal.getByRole('form',{name:'Editar presupuesto de campaña',exact:true})).toHaveCount(0);
  expect((await data(await request.get(planPath,{headers:headers('owner')})))[0].amount).toBe(200);expect(calls).toBe(2);
});

test('administrators can consult a draft plan without owner controls or anonymous visibility',async({page,request})=>{
  await seedPlan(request);expect((await request.get(publicPath)).status()).toBe(404);
  await session(page,'admin');await page.goto('/admin/campaigns');
  await page.getByRole('row').filter({has:page.getByText('QA draft',{exact:true})}).getByTitle('Previsualizar campaña',{exact:true}).click();
  const modal=page.getByRole('dialog',{name:'QA draft',exact:true});await modal.getByRole('button',{name:'Plan de fondos',exact:true}).click();
  await expect(modal.getByRole('article',{name:'Reactivos reales',exact:true})).toContainText('10% de la meta');
  for(const name of ['Definir plan','Editar plan','Guardar plan'])await expect(modal.getByRole('button',{name,exact:true})).toHaveCount(0);
});

test('refresh uses the current goal and a status change blocks stale editor writes',async({page,request})=>{
  await seedPlan(request);await session(page);const modal=await openPlan(page);
  await expect(modal.getByRole('article',{name:'Reactivos reales',exact:true})).toContainText('10% de la meta');
  await data(await request.patch(base,{headers:headers('owner'),data:{goalAmount:2000}}));await modal.getByRole('button',{name:'Actualizar plan',exact:true}).click();
  await expect(modal.getByRole('article',{name:'Reactivos reales',exact:true})).toContainText('5% de la meta');
  await modal.getByRole('button',{name:'Editar plan',exact:true}).click();await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('200');
  expect((await request.patch(`/api/v1/admin/campaigns/${campaignId}/status`,{headers:headers('admin'),data:{status:'cancelled'}})).status()).toBe(200);
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();await expect(modal.getByRole('alert')).toContainText('Solo se pueden editar');
  expect((await data(await request.get(planPath,{headers:headers('owner')})))[0].amount).toBe(100);
  await modal.getByRole('button',{name:'Cancelar edición del plan',exact:true}).click();await modal.getByRole('button',{name:'Actualizar plan',exact:true}).click();
  await expect(modal.getByText('El plan solo se puede editar cuando la campaña está en borrador o rechazada.',{exact:true})).toBeVisible();await expect(modal.getByRole('button',{name:'Editar plan',exact:true})).toHaveCount(0);
});

test('over-budget drafts show the actual excess and removing all rows clears the saved plan',async({page,request})=>{
  await seedPlan(request);await session(page);const modal=await openPlan(page);await modal.getByRole('button',{name:'Editar plan',exact:true}).click();
  await modal.getByLabel('Monto de la partida 1 (BOB)',{exact:true}).fill('1200');await expect(modal.getByText('El plan supera la meta. Revisa si debes ajustar las partidas o la meta antes de publicar.',{exact:true})).toBeVisible();
  await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();await expect(modal.getByRole('form',{name:'Editar presupuesto de campaña',exact:true})).toHaveCount(0);
  await expect(modal.getByText('El plan cubre 120% de la meta.',{exact:true})).toBeVisible();
  expect((await data(await request.get(planPath,{headers:headers('owner')})))[0].amount).toBe(1200);
  await modal.getByRole('button',{name:'Editar plan',exact:true}).click();
  await modal.getByRole('button',{name:'Quitar partida 1',exact:true}).click();await modal.getByRole('button',{name:'Guardar plan',exact:true}).click();
  await expect(modal.getByText('Todavía no se ha registrado un plan de fondos para esta campaña.',{exact:true})).toBeVisible();expect(await data(await request.get(planPath,{headers:headers('owner')}))).toHaveLength(0);
});
