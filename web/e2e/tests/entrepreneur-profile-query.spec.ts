import type {Page} from '@playwright/test';
import {test,expect,fixtures as f,headers,data} from './fixtures';

const endpoint='/api/v1/entrepreneurs/me/profile';
async function session(page:Page,user=f.accounts.owner) {
  await page.addInitScript(user=>{
    localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);
    localStorage.setItem('userEmail',user.email);localStorage.setItem('userRole','entrepreneur');
  },user);
}
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',route=>route.request().url().startsWith(baseURL!)?route.continue():route.abort());
});

for (const failure of [0,500]) {
  test(`campaign list ${failure}: initial failure and pending retry hide empty state, recovery shows persisted campaigns`, async ({page,request}) => {
    await session(page);
    const campaignEndpoint='/api/v1/entrepreneurs/me/campaigns';
    const original=await data(await request.get(campaignEndpoint,{headers:headers('owner')}));
    expect(original.data.length).toBeGreaterThan(0);
    let fail=true,calls=0,release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    await page.route('**'+campaignEndpoint+'?*',async route=>{
      calls++;
      if(fail) {
        if(!failure)return route.abort('connectionrefused');
        return route.fulfill({status:500,json:{message:'Internal details'}});
      }
      await held;
      return route.continue();
    });
    await page.goto('/entrepreneur-profile');
    const alert=page.getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(page.getByText('Sin campañas en esta categoría',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Editar perfil',exact:true})).toBeVisible();
    fail=false;
    await alert.getByRole('button',{name:'Reintentar',exact:true}).click();
    await expect(page.getByRole('status',{name:'Cargando campañas',exact:true})).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(page.getByText('Sin campañas en esta categoría',{exact:true})).toHaveCount(0);
    expect(calls).toBe(2);
    release();
    await expect(page.getByText('QA draft',{exact:true})).toBeVisible();
    await expect(page.getByRole('status',{name:'Cargando campañas',exact:true})).toHaveCount(0);
    await expect(alert).toHaveCount(0);
    expect(calls).toBe(2);
  });
}

for(const failure of [0,500])test(`profile ${failure}: pending queries and failures never offer creation, retry restores real data`,async({page,request})=>{
  await session(page);
  const original=await data(await request.get(endpoint,{headers:headers('owner')}));
  let fail=true,calls=0,writes=0,release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+endpoint,async route=>{
    if(route.request().method()!=='GET'){writes++;return route.continue();}
    calls++;
    if(!fail)return route.continue();
    await held;
    if(!failure)return route.abort('connectionrefused');
    return route.fulfill({status:failure,json:{message:'Synthetic internal details'}});
  });
  await page.goto('/entrepreneur-profile');
  await expect(page.getByRole('status')).toContainText('Sincronizando perfil');
  // The former onboarding timer fired 800 ms after a failed load.
  await page.waitForTimeout(900);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  release();await expect(page.getByRole('alert')).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Completar ahora',{exact:true})).toHaveCount(0);
  await expect(page.getByText('¡Casi listo para emprender!',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Editar perfil',exact:true})).toHaveCount(0);
  await expect(page.getByRole('alert')).not.toContainText('Synthetic internal details');
  expect(writes).toBe(0);expect(calls).toBe(1);
  fail=false;await page.getByRole('button',{name:'Reintentar',exact:true}).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button',{name:'Editar perfil',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Información principal',exact:true});
  await expect(editor.locator('[name="firstName"]')).toHaveValue(original.firstName);
  await expect(editor.locator('[name="bio"]')).toHaveValue(original.bio);
  expect(calls).toBe(2);expect(writes).toBe(0);
});

test('an expired profile session offers login and cannot start profile creation',async({page})=>{
  await session(page);
  await page.route('**'+endpoint,route=>route.fulfill({status:401,json:{message:'Unauthenticated'}}));
  await page.goto('/entrepreneur-profile');
  const alert=page.getByRole('alert');await expect(alert).toContainText('Tu sesión venció');
  await expect(alert.getByRole('link',{name:'Iniciar sesión',exact:true})).toHaveAttribute('href','/login');
  await expect(page.getByRole('button',{name:'Reintentar',exact:true})).toHaveCount(0);
  await page.waitForTimeout(900);await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Completar ahora',{exact:true})).toHaveCount(0);
});

test('only a real missing profile starts onboarding and can be created successfully',async({page,request})=>{
  const email='missing-profile@example.test',password='Password123';
  await data(await request.post('/api/v1/users/register',{data:{email,password,signupRole:'entrepreneur'}}),201);
  const login=await data(await request.post('/api/v1/auth/login',{data:{email,password}}));
  const auth={Authorization:`Bearer ${login.accessToken}`,Accept:'application/json'};
  expect((await request.get(endpoint,{headers:auth})).status()).toBe(404);
  await session(page,{id:login.user.id,email,token:login.accessToken});
  await page.goto('/entrepreneur-profile');
  await expect(page.getByText('Completar ahora',{exact:true})).toBeVisible();
  const editor=page.getByRole('dialog',{name:'Información principal',exact:true});await expect(editor).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await editor.locator('[name="firstName"]').fill('Perfil nuevo');
  await editor.locator('[name="lastName"]').fill('Prueba');
  await editor.locator('[name="bio"]').fill('Esta es una biografía de prueba para crear el perfil del emprendedor.');
  await editor.getByRole('button',{name:'Confirmar cambios',exact:true}).click();await expect(editor).toHaveCount(0);
  expect((await data(await request.get(endpoint,{headers:auth}))).firstName).toBe('Perfil nuevo');
  await page.reload();await expect(page.getByRole('button',{name:'Editar perfil',exact:true})).toBeVisible();
  await page.waitForTimeout(900);await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Completar ahora',{exact:true})).toHaveCount(0);
});
