import {test,expect,fixtures as f,headers,data} from './fixtures';

for(const role of ['owner','donor'] as const) {
  const entry=role==='owner'?'/entrepreneur-profile':'/profile';
  const endpoint=`/api/v1/${role==='owner'?'entrepreneurs':'investors'}/me/profile`;
  test.describe(role,()=>{
    test.beforeEach(async({page,baseURL})=>{
      await page.route('**/*',route=>route.request().url().startsWith(baseURL!)?route.continue():route.abort());
      await page.addInitScript(({user,role})=>{
        localStorage.setItem('accessToken',user.token);localStorage.setItem('userId',user.id);
        localStorage.setItem('userEmail',user.email);localStorage.setItem('userRole',role==='owner'?'entrepreneur':'investor');
      },{user:f.accounts[role],role});
    });

    test('server validation preserves the draft, correction saves, and reopening reads persisted data',async({page,request})=>{
      const before=await data(await request.get(endpoint,{headers:headers(role)}));
      await page.goto(entry);await page.getByRole('button',{name:'Editar perfil',exact:true}).click();
      const editor=page.getByRole('dialog',{name:'Información principal',exact:true});
      const invalid='X'.repeat(101);
      await editor.locator('[name="firstName"]').fill(invalid);
      await editor.locator('[name="bio"]').fill('Biografía conservada después del rechazo del servidor.');
      const rejected=page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='PUT');
      await editor.getByRole('button',{name:'Confirmar cambios',exact:true}).click();
      expect((await rejected).status()).toBe(422);
      await expect(editor.getByRole('alert')).toBeVisible();await expect(editor.locator('[name="firstName"]')).toHaveValue(invalid);
      await expect(editor.locator('[name="bio"]')).toHaveValue('Biografía conservada después del rechazo del servidor.');
      expect((await data(await request.get(endpoint,{headers:headers(role)}))).firstName).toBe(before.firstName);
      await editor.locator('[name="firstName"]').fill('Nombre corregido');
      await editor.getByRole('button',{name:'Confirmar cambios',exact:true}).click();await expect(editor).toHaveCount(0);
      const stored=await data(await request.get(endpoint,{headers:headers(role)}));
      expect(stored.firstName).toBe('Nombre corregido');expect(stored.bio).toBe('Biografía conservada después del rechazo del servidor.');
      await page.reload();await page.getByRole('button',{name:'Editar perfil',exact:true}).click();
      await expect(editor.locator('[name="firstName"]')).toHaveValue('Nombre corregido');
      await expect(editor.getByRole('alert')).toHaveCount(0);
    });

    for(const failure of ['network','server'] as const)test(`${failure} failure and pending save preserve fields, prevent duplicate requests, and retry`,async({page,request})=>{
      let fail=true,calls=0,release!:()=>void;
      const held=new Promise<void>(resolve=>{release=resolve;});
      await page.route('**'+endpoint,async route=>{
        if(route.request().method()!=='PUT')return route.continue();
        calls++;
        if(!fail)return route.continue();
        await held;
        if(failure==='network')return route.abort('connectionrefused');
        await route.fulfill({status:500,json:{message:'No se pudo completar el guardado.'}});
      });
      await page.goto(entry);await page.getByRole('button',{name:'Editar perfil',exact:true}).click();
      const editor=page.getByRole('dialog',{name:'Información principal',exact:true});
      await editor.locator('[name="firstName"]').fill('Borrador conservado');
      await editor.getByRole('button',{name:'Confirmar cambios',exact:true}).evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
      await expect.poll(()=>calls).toBe(1);
      await expect(editor.getByRole('button',{name:'Descartar',exact:true})).toBeDisabled();
      await expect(editor.getByRole('button',{name:'Cerrar editor',exact:true})).toBeDisabled();
      await expect(editor.locator('[name="firstName"]')).toBeDisabled();
      release();await expect(editor.getByRole('alert')).toBeVisible();
      await expect(editor.locator('[name="firstName"]')).toHaveValue('Borrador conservado');
      fail=false;await editor.getByRole('button',{name:'Confirmar cambios',exact:true}).click();await expect(editor).toHaveCount(0);
      expect(calls).toBe(2);expect((await data(await request.get(endpoint,{headers:headers(role)}))).firstName).toBe('Borrador conservado');
    });
  });
}
