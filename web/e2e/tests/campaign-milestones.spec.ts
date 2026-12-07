import type {Page} from '@playwright/test';
import {test,expect,fixtures as f,headers,data} from './fixtures';
import {readFileSync} from 'node:fs';

const base=`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.published}/milestones`;
const publicBase=`/api/v1/campaigns/${f.campaigns.published}/milestones`;
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',r=>r.request().url().startsWith(baseURL!)?r.continue():r.abort());
});
async function session(page:Page,account:'owner'|'admin'='owner') {
  await page.addInitScript(({user,account})=>{
    localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);localStorage.setItem('userEmail',user.email);
    localStorage.setItem('userRole',account==='owner'?'entrepreneur':'admin');if(account==='admin')localStorage.setItem('adminAccessLevel','admin');
  },{user:f.accounts[account],account});
}
async function openManager(page:Page,entry='/entrepreneur-campaigns') {
  await page.goto(entry);
  if(entry==='/entrepreneur-profile')await page.getByText('QA published',{exact:true}).click();
  else await page.locator('article').filter({has:page.getByText('QA published',{exact:true})}).getByRole('button',{name:'Vista previa',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'QA published',exact:true});
  await modal.getByRole('button',{name:'Hitos',exact:true}).click();return modal;
}

for(const entry of ['/entrepreneur-campaigns','/entrepreneur-profile'])test(`${entry}: manage real stages, evidence and public progress across reloads`,async({page,request})=>{
  await session(page);let modal=await openManager(page,entry);
  await expect(modal.getByText('Todavía no se han registrado hitos para esta campaña.',{exact:true})).toBeVisible();
  await modal.getByRole('button',{name:'Nuevo hito',exact:true}).click();
  await modal.getByLabel('Título del hito',{exact:true}).fill('Validación real del prototipo');
  await modal.getByLabel('Descripción del hito',{exact:true}).fill('Ensayos de laboratorio registrados por el emprendedor');
  await modal.getByLabel('Fecha objetivo',{exact:true}).fill('2027-01-15');
  await modal.getByRole('combobox',{name:'Estado del hito',exact:true}).selectOption('in_progress');
  await modal.getByLabel('Avance del hito (%)',{exact:true}).fill('35');
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('form',{name:'Crear hito',exact:true})).toHaveCount(0);
  await expect(modal.getByRole('article',{name:'Validación real del prototipo',exact:true})).toContainText('Avance: 35%');
  modal=await openManager(page,entry);
  await modal.getByRole('button',{name:'Editar hito',exact:true}).click();
  await modal.getByRole('combobox',{name:'Estado del hito',exact:true}).selectOption('completed');
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('article')).toContainText('Avance: 100%');
  let [stored]=await data(await request.get(base,{headers:headers('owner')}));expect(stored.completedDate).toBeTruthy();
  await modal.getByRole('button',{name:'Editar hito',exact:true}).click();
  await modal.getByRole('combobox',{name:'Estado del hito',exact:true}).selectOption('delayed');
  await modal.getByLabel('Avance del hito (%)',{exact:true}).fill('45');
  await modal.getByLabel('Fecha objetivo',{exact:true}).fill('');
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('article')).toContainText('Retrasado');
  await modal.getByRole('button',{name:'Adjuntar evidencia',exact:true}).click();
  await modal.getByLabel('Título de la evidencia',{exact:true}).fill('Acta de laboratorio');
  await modal.getByLabel('Archivo de evidencia',{exact:true}).setInputFiles({name:'report.pdf',mimeType:'application/pdf',buffer:pdf});
  await modal.getByRole('button',{name:'Subir evidencia',exact:true}).click();
  await expect(modal.getByRole('form',{name:'Adjuntar evidencia al hito',exact:true})).toHaveCount(0);
  const download=page.waitForEvent('download');
  await modal.getByRole('button',{name:'Descargar evidencia: Acta de laboratorio',exact:true}).click();
  const file=await download;expect(file.suggestedFilename()).toBe('report.pdf');expect(readFileSync((await file.path())!)).toEqual(pdf);
  await page.goto(`/campaign/${f.campaigns.published}?tab=actualizaciones`);
  const article=page.getByRole('article',{name:'Validación real del prototipo',exact:true});
  await expect(article).toContainText('Avance: 45%');await expect(article).toContainText('Finalización: Sin fecha');await expect(article).toContainText('Fecha objetivo: Sin fecha');
  await expect(page.getByText('Hito 1: Inicio de Operaciones y Adquisición de Insumos',{exact:true})).toHaveCount(0);
  const publicDownload=page.waitForEvent('download');await article.getByRole('link',{name:'Descargar evidencia: Acta de laboratorio',exact:true}).click();expect(readFileSync((await (await publicDownload).path())!)).toEqual(pdf);
  [stored]=await data(await request.get(base,{headers:headers('owner')}));expect(stored.status).toBe('delayed');expect(stored.completedDate).toBeNull();expect(stored.evidenceUrls).toHaveLength(1);
  modal=await openManager(page,entry);await modal.getByRole('button',{name:'Eliminar hito',exact:true}).click();
  await modal.getByRole('button',{name:'Confirmar eliminación',exact:true}).click();
  await expect(modal.getByRole('article')).toHaveCount(0);
  expect(await data(await request.get(publicBase))).toHaveLength(0);
});

for(const tab of ['actualizaciones','transparencia'])test(`${tab}: a failed public query offers retry and never invents an empty roadmap`,async({page,request})=>{
  await data(await request.post(base,{headers:headers('owner'),data:{title:'Hito consultado realmente'}}),201);
  let fail=true;
  await page.route('**'+publicBase,r=>fail?r.fulfill({status:500,json:{message:'INTERNAL DETAILS'}}):r.continue());
  await page.goto(`/campaign/${f.campaigns.published}?tab=${tab}`);
  if(tab==='transparencia')await page.getByRole('button',{name:'Hitos del proyecto',exact:true}).click();
  const alert=page.getByRole('alert');await expect(alert).toBeVisible();await expect(alert).not.toContainText('INTERNAL DETAILS');
  await expect(page.getByText('Todavía no se han registrado hitos para esta campaña.',{exact:true})).toHaveCount(0);
  fail=false;await alert.getByRole('button',{name:'Reintentar',exact:true}).click();
  await expect(page.getByRole('article',{name:'Hito consultado realmente',exact:true})).toBeVisible();
});

test('failed owner save preserves fields and blocks repeated submissions before a real retry',async({page,request})=>{
  await session(page);const modal=await openManager(page);
  await modal.getByRole('button',{name:'Nuevo hito',exact:true}).click();
  await modal.getByLabel('Título del hito',{exact:true}).fill('Borrador conservado del hito');
  let fail=true,calls=0,release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+base,async route=>{
    if(route.request().method()!=='POST')return route.continue();calls++;
    if(!fail)return route.continue();await gate;await route.fulfill({status:422,json:{message:'Revisa los datos del hito.'}});
  });
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('button',{name:'Guardar hito',exact:true})).toBeDisabled();
  await expect(modal.getByRole('button',{name:'Cancelar edición',exact:true})).toBeDisabled();expect(calls).toBe(1);
  release();await expect(modal.getByRole('alert')).toContainText('Revisa los datos del hito.');
  await expect(modal.getByLabel('Título del hito',{exact:true})).toHaveValue('Borrador conservado del hito');
  fail=false;await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('article',{name:'Borrador conservado del hito',exact:true})).toBeVisible();
  expect(await data(await request.get(base,{headers:headers('owner')}))).toHaveLength(1);expect(calls).toBe(2);
});

test('a lost evidence response retries the same upload without duplicating files',async({page,request})=>{
  await data(await request.post(base,{headers:headers('owner'),data:{title:'Hito con evidencia recuperable'}}),201);
  await session(page);const modal=await openManager(page);await modal.getByRole('button',{name:'Adjuntar evidencia',exact:true}).click();
  await modal.getByLabel('Título de la evidencia',{exact:true}).fill('Informe persistido');await modal.getByLabel('Archivo de evidencia',{exact:true}).setInputFiles({name:'retained.pdf',mimeType:'application/pdf',buffer:pdf});
  let first=true;
  await page.route('**/milestones/*/evidence',async route=>{const response=await route.fetch();if(first){first=false;expect(response.status()).toBe(200);await route.abort('failed');}else await route.fulfill({response});});
  await modal.getByRole('button',{name:'Subir evidencia',exact:true}).click();await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByLabel('Título de la evidencia',{exact:true})).toHaveValue('Informe persistido');
  expect(await modal.getByLabel('Archivo de evidencia',{exact:true}).evaluate((node:HTMLInputElement)=>node.files?.[0]?.name)).toBe('retained.pdf');
  await modal.getByRole('button',{name:'Subir evidencia',exact:true}).click();await expect(modal.getByRole('form',{name:'Adjuntar evidencia al hito',exact:true})).toHaveCount(0);
  const [stored]=await data(await request.get(base,{headers:headers('owner')}));expect(stored.evidenceUrls).toHaveLength(1);
});

test('a lost creation response retries the same stage without duplicating it',async({page,request})=>{
  await session(page);const modal=await openManager(page);
  await modal.getByRole('button',{name:'Nuevo hito',exact:true}).click();await modal.getByLabel('Título del hito',{exact:true}).fill('Hito guardado una sola vez');
  let first=true;
  await page.route('**'+base,async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const response=await route.fetch();if(first){first=false;expect(response.status()).toBe(201);await route.abort('failed');}else await route.fulfill({response});
  });
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByLabel('Título del hito',{exact:true})).toHaveValue('Hito guardado una sola vez');
  await modal.getByRole('button',{name:'Guardar hito',exact:true}).click();
  await expect(modal.getByRole('form',{name:'Crear hito',exact:true})).toHaveCount(0);
  expect(await data(await request.get(base,{headers:headers('owner')}))).toHaveLength(1);
});

test('administrator consultation reads draft milestones without enabling owner actions',async({page,request})=>{
  const privateBase=`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.draft}/milestones`;
  const milestone=await data(await request.post(privateBase,{headers:headers('owner'),data:{title:'Etapa privada del proyecto'}}),201);
  const saved=await data(await request.post(privateBase+'/'+milestone.id+'/evidence',{headers:headers('owner'),multipart:{title:'Respaldo privado',file:{name:'draft.pdf',mimeType:'application/pdf',buffer:pdf}}}));
  const url=saved.evidenceUrls[0].url;expect((await request.get(url)).status()).toBe(404);
  await session(page,'admin');await page.goto('/admin/campaigns');
  await page.getByRole('row').filter({has:page.getByText('QA draft',{exact:true})}).getByTitle('Previsualizar campaña',{exact:true}).click();
  const modal=page.getByRole('dialog',{name:'QA draft',exact:true});await modal.getByRole('button',{name:'Hitos',exact:true}).click();
  await expect(modal.getByRole('article',{name:'Etapa privada del proyecto',exact:true})).toBeVisible();
  for(const name of ['Nuevo hito','Editar hito','Eliminar hito','Adjuntar evidencia'])await expect(modal.getByRole('button',{name,exact:true})).toHaveCount(0);
  const download=page.waitForEvent('download');await modal.getByRole('button',{name:'Descargar evidencia: Respaldo privado',exact:true}).click();expect(readFileSync((await (await download).path())!)).toEqual(pdf);
});

test('reaching the funding goal does not complete a pending execution milestone',async({page,request})=>{
  await data(await request.post(base,{headers:headers('owner'),data:{title:'Validación pendiente aunque se alcance la meta'}}),201);
  for(const account of ['donor','otherDonor'])for(const amount of [300,200])await data(await request.post('/api/v1/investments',{headers:headers(account),data:{campaignId:f.campaigns.published,amount}}),201);
  expect((await data(await request.get(`/api/v1/campaigns/public/${f.campaigns.published}`))).status).toBe('funded');
  await page.goto(`/campaign/${f.campaigns.published}?tab=actualizaciones`);
  const article=page.getByRole('article',{name:'Validación pendiente aunque se alcance la meta',exact:true});await expect(article).toContainText('Pendiente');await expect(article).toContainText('Avance: 0%');
  await expect(page.getByText('0 de 1 hitos completados · Avance registrado: 0%',{exact:true})).toBeVisible();
});
