import {test,expect,fixtures as f,headers,data} from './fixtures';

const endpoint='/api/v1/superadmin/admins';
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',route=>route.request().url().startsWith(baseURL!)?route.continue():route.abort());
  await page.addInitScript(user=>{
    localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);
    localStorage.setItem('userEmail',user.email);localStorage.setItem('userRole','admin');localStorage.setItem('adminAccessLevel','super_admin');
  },f.accounts.superadmin);
});

for(const failure of [0,500])test(`list ${failure} is visible and retry restores actual administrators`,async({page})=>{
  let fail=true;
  await page.route('**'+endpoint,async route=>{
    if(!fail)return route.continue();
    if(!failure)return route.abort('connectionrefused');
    return route.fulfill({status:500,json:{message:'INTERNAL DETAILS'}});
  });
  await page.goto('/superadmin');await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);await expect(page.getByText('No hay administradores registrados.',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('alert')).not.toContainText('INTERNAL DETAILS');
  fail=false;await page.getByRole('button',{name:'Reintentar',exact:true}).click();
  await expect(page.getByRole('table').getByText(f.accounts.admin.email,{exact:true})).toBeVisible();await expect(page.getByRole('alert')).toHaveCount(0);
});

for(const failure of [401,403])test(`list ${failure} explains the access failure without exposing a management form`,async({page})=>{
  await page.route('**'+endpoint,route=>failure===401
    ?route.fulfill({status:401,json:{message:'Unauthenticated'}})
    :route.continue({headers:{...route.request().headers(),authorization:`Bearer ${f.accounts.admin.token}`}}));
  await page.goto('/superadmin');const alert=page.getByRole('alert');
  await expect(alert).toContainText(failure===401?'Tu sesión venció':'No tienes permisos');
  await expect(page.getByRole('table')).toHaveCount(0);await expect(page.getByRole('button',{name:'Crear administrador',exact:true})).toHaveCount(0);
  if(failure===401)await expect(alert.getByRole('link',{name:'Iniciar sesión',exact:true})).toHaveAttribute('href','/login');
});

test('a real forbidden revocation preserves the administrator, blocks duplicates, and can be retried successfully',async({page,request})=>{
  const admins=await data(await request.get(endpoint,{headers:headers('superadmin')}));
  const admin=admins.find((admin:{email:string})=>admin.email===f.accounts.admin.email);expect(admin).toBeTruthy();
  let fail=true,calls=0,release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+endpoint+'/'+admin.id,async route=>{
    calls++;if(!fail)return route.continue();await gate;
    return route.continue({headers:{...route.request().headers(),authorization:`Bearer ${f.accounts.admin.token}`}});
  });
  page.on('dialog',dialog=>dialog.accept());await page.goto('/superadmin');
  const row=page.getByRole('row').filter({has:page.getByText(f.accounts.admin.email,{exact:true})});
  await row.getByRole('button',{name:'Revocar',exact:true}).evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect.poll(()=>calls).toBe(1);await expect(page.getByRole('button',{name:'Crear administrador',exact:true})).toBeDisabled();
  await expect(row.getByRole('button',{name:'Revocando...',exact:true})).toBeDisabled();
  release();await expect(page.getByRole('alert')).toContainText('No tienes permisos');await expect(row).toBeVisible();
  expect((await data(await request.get(endpoint,{headers:headers('superadmin')}))).some((row:{id:string})=>row.id===admin.id)).toBe(true);
  fail=false;await page.getByRole('alert').getByRole('button',{name:'Reintentar',exact:true}).click();
  await expect(row).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.getByRole('status').filter({hasText:'Se revocaron los permisos'})).toBeVisible();
  expect(calls).toBe(2);expect((await request.get('/api/v1/admin/dashboard-stats',{headers:headers('admin')})).status()).toBe(401);
});

test('a failed refresh after confirmed revocation retries the list without repeating the deletion',async({page,request})=>{
  let failRefresh=false,deletes=0;
  await page.route('**'+endpoint,route=>failRefresh?route.fulfill({status:500,json:{message:'INTERNAL DETAILS'}}):route.continue());
  await page.route('**'+endpoint+'/*',async route=>{deletes++;const response=await route.fetch();failRefresh=true;await route.fulfill({response});});
  page.on('dialog',dialog=>dialog.accept());await page.goto('/superadmin');
  const row=page.getByRole('row').filter({has:page.getByText(f.accounts.admin.email,{exact:true})});await row.getByRole('button',{name:'Revocar',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Se revocaron los permisos'})).toBeVisible();await expect(page.getByRole('alert')).toContainText('no se pudo actualizar la lista');
  await expect(row).toHaveCount(0);await expect(page.getByRole('button',{name:'Crear administrador',exact:true})).toBeDisabled();
  failRefresh=false;await page.getByRole('alert').getByRole('button',{name:'Reintentar',exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);
  expect(deletes).toBe(1);expect((await data(await request.get(endpoint,{headers:headers('superadmin')}))).some((row:{email:string})=>row.email===f.accounts.admin.email)).toBe(false);
});

test('creation refresh errors remain visible and retry does not create the account twice',async({page,request})=>{
  let failRefresh=false,creates=0;
  await page.route('**'+endpoint,async route=>{
    if(route.request().method()==='POST'){creates++;const response=await route.fetch();failRefresh=true;return route.fulfill({response});}
    return failRefresh?route.fulfill({status:500,json:{message:'INTERNAL DETAILS'}}):route.continue();
  });
  await page.goto('/superadmin');await page.locator('input[type="email"]').fill('created-admin@example.test');await page.locator('input[type="password"]').fill('Password123');
  await expect(page.getByRole('heading', { name: 'Acceso institucional' }).locator('svg')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Crear administrador', exact: true }).locator('svg')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Minimizar menú administrativo' }).locator('svg')).toBeVisible();
  const logout = page.getByRole('button', { name: 'Cerrar sesión', exact: true });
  await expect(logout.locator('svg')).toHaveCount(0);
  await page.getByRole('button', { name: 'Minimizar menú administrativo' }).click();
  await expect(logout.locator('svg')).toBeVisible();
  await page.getByRole('button', { name: 'Ampliar menú administrativo' }).click();
  await page.getByRole('button',{name:'Crear administrador',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Administrador creado con éxito'})).toBeVisible();await expect(page.getByRole('alert')).toBeVisible();
  failRefresh=false;await page.getByRole('alert').getByRole('button',{name:'Reintentar',exact:true}).click();await expect(page.getByRole('table').getByText('created-admin@example.test',{exact:true})).toBeVisible();
  expect(creates).toBe(1);expect((await data(await request.get(endpoint,{headers:headers('superadmin')}))).filter((row:{email:string})=>row.email==='created-admin@example.test')).toHaveLength(1);
});

test('a new administrator must change the temporary password before opening the panel', async ({ browser, baseURL, request }) => {
  const email = 'first-access-admin@example.test';
  await data(await request.post(endpoint, { headers: headers('superadmin'), data: { email, password: 'Temporary123' } }), 201);
  const context = await browser.newContext({ baseURL });
  try {
    const admin = await context.newPage();
    await admin.goto('/login');
    await admin.getByLabel('Correo electrónico').fill(email);
    await admin.getByLabel('Contraseña', { exact: true }).fill('Temporary123');
    await admin.getByRole('button', { name: 'Ingresar' }).click();
    await expect(admin.getByRole('heading', { name: 'Cambia tu contraseña temporal' })).toBeVisible();
    await admin.goto('/admin/campaigns');
    await expect(admin.getByRole('heading', { name: 'Cambia tu contraseña temporal' })).toBeVisible();
    await expect(admin.getByRole('heading', { name: 'Gestión de campañas' })).toHaveCount(0);
    await admin.getByLabel('Contraseña temporal', { exact: true }).fill('Temporary123');
    await admin.getByLabel('Nueva contraseña', { exact: true }).fill('Permanent456');
    await admin.getByLabel('Confirmar nueva contraseña', { exact: true }).fill('Permanent456');
    await admin.getByRole('button', { name: 'Cambiar contraseña y continuar' }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    await expect(admin.getByText('Módulos de gestión administrativa')).toBeVisible();
  } finally {
    await context.close();
  }
});
