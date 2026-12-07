import type {Page,APIRequestContext} from '@playwright/test';
import {test,expect,fixtures as f,headers,data} from './fixtures';

const reason='Documento ilegible: vuelve a enviar una imagen nítida de ambos lados.';
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',route=>route.request().url().startsWith(baseURL!)?route.continue():route.abort());
  await page.addInitScript(user=>{
    localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);
    localStorage.setItem('userEmail',user.email);localStorage.setItem('userRole','admin');localStorage.setItem('adminAccessLevel','admin');
  },f.accounts.admin);
  page.on('dialog',dialog=>dialog.accept());
});
async function open(page:Page,request:APIRequestContext) {
  const pending=await data(await request.get('/api/v1/admin/kyc/pending',{headers:headers('admin')}));
  const profile=pending.find((row:{email:string})=>row.email===f.accounts.otherOwner.email);expect(profile).toBeTruthy();
  await page.goto('/admin/kyc');
  await page.getByRole('row').filter({has:page.getByText(profile.email,{exact:true})}).getByRole('button',{name:'Revisar',exact:true}).click();
  return {editor:page.getByRole('dialog',{name:'Revisión KYC',exact:true}),url:`/api/v1/admin/kyc/${profile.id}/review`,profile};
}

for(const action of ['approve','reject'] as const)for(const failure of [0,500])test(`${action} ${failure} retains the review and retries the same decision exactly once`,async({page,request})=>{
  const {editor,url,profile}=await open(page,request);
  let fail=true,calls=0,release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+url,async route=>{
    calls++;if(!fail)return route.continue();await gate;
    return failure?route.fulfill({status:failure,json:{message:'INTERNAL DETAILS'}}):route.abort('connectionrefused');
  });
  if(action==='reject'){await editor.getByRole('button',{name:'Rechazar',exact:true}).click();await editor.getByLabel('Motivo del rechazo',{exact:true}).fill(reason);}
  const save=editor.getByRole('button',{name:action==='approve'?'Aprobar KYC':'Confirmar rechazo',exact:true});
  await save.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect.poll(()=>calls).toBe(1);await expect(save).toBeDisabled();await expect(editor.getByRole('button',{name:'Cerrar revisión KYC',exact:true})).toBeDisabled();
  release();await expect(editor.getByRole('alert')).toBeVisible();await expect(editor.getByRole('alert')).not.toContainText('INTERNAL DETAILS');
  if(action==='reject')await expect(editor.getByLabel('Motivo del rechazo',{exact:true})).toHaveValue(reason);
  expect((await data(await request.get('/api/v1/entrepreneurs/me/profile',{headers:headers('otherOwner')}))).kycStatus).toBe('pending');
  fail=false;await save.click();await expect(editor).toHaveCount(0);expect(calls).toBe(2);
  const stored=await data(await request.get('/api/v1/entrepreneurs/me/profile',{headers:headers('otherOwner')}));
  expect(stored.kycStatus).toBe(action==='approve'?'approved':'rejected');expect(stored.identityVerified).toBe(action==='approve');
  if(action==='reject')expect(stored.kycRejectionReason).toBe(reason);
  await expect(page.getByRole('table').getByText(profile.email,{exact:true})).toHaveCount(0);
});

for(const otherDecision of ['approve','reject'] as const)test(`another administrator's ${otherDecision} cannot be replaced by an open review`,async({page,request})=>{
  const {editor,url,profile}=await open(page,request);
  await editor.getByRole('button',{name:'Rechazar',exact:true}).click();await editor.getByLabel('Motivo del rechazo',{exact:true}).fill(reason);
  await data(await request.post(url,{headers:headers('superadmin'),data:{action:otherDecision,reason:'Motivo del primer revisor.'}}));
  await editor.getByRole('button',{name:'Confirmar rechazo',exact:true}).click();
  await expect(editor.getByRole('alert')).toContainText('ya no está pendiente');await expect(editor.getByLabel('Motivo del rechazo',{exact:true})).toHaveValue(reason);
  await expect(editor.getByRole('button',{name:'Confirmar rechazo',exact:true})).toBeDisabled();await expect(editor.getByRole('button',{name:'Aprobar KYC',exact:true})).toBeDisabled();
  const stored=await data(await request.get('/api/v1/entrepreneurs/me/profile',{headers:headers('otherOwner')}));
  expect(stored.kycStatus).toBe(otherDecision==='approve'?'approved':'rejected');expect(stored.kycRejectionReason).toBe(otherDecision==='approve'?null:'Motivo del primer revisor.');
  await editor.getByRole('button',{name:'Cerrar revisión KYC',exact:true}).click();await expect(editor).toHaveCount(0);
  await expect(page.getByRole('table').getByText(profile.email,{exact:true})).toHaveCount(0);
});

test('a lost successful response retains the reason and retry cannot overwrite the saved decision',async({page,request})=>{
  const {editor,url}=await open(page,request);let calls=0;
  await page.route('**'+url,async route=>{calls++;if(calls>1)return route.continue();await route.fetch();return route.abort('connectionreset');});
  await editor.getByRole('button',{name:'Rechazar',exact:true}).click();await editor.getByLabel('Motivo del rechazo',{exact:true}).fill(reason);
  await editor.getByRole('button',{name:'Confirmar rechazo',exact:true}).click();await expect(editor.getByRole('alert')).toBeVisible();await expect(editor.getByLabel('Motivo del rechazo',{exact:true})).toHaveValue(reason);
  await editor.getByRole('button',{name:'Confirmar rechazo',exact:true}).click();await expect(editor.getByRole('alert')).toContainText('ya no está pendiente');
  const stored=await data(await request.get('/api/v1/entrepreneurs/me/profile',{headers:headers('otherOwner')}));expect(stored.kycStatus).toBe('rejected');expect(stored.kycRejectionReason).toBe(reason);expect(calls).toBe(2);
});
