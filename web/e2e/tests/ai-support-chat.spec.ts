import {test,expect} from './fixtures';

const endpoint='/api/v1/ai-support/chat';
test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',route=>route.request().url().startsWith(baseURL!)?route.continue():route.abort());
  await page.goto('/');await page.getByRole('button',{name:'Soporte IA',exact:true}).click();
});

test('eighteen questions keep the full visible history with controlled provider replies',async({page})=>{
  const bodies:{messages:{role:string;content:string}[]}[]=[];
  await page.route('**'+endpoint,route=>{bodies.push(route.request().postDataJSON());return route.fulfill({json:{reply:'Respuesta controlada de prueba'}});});
  const editor=page.getByRole('dialog',{name:'Asistente de soporte',exact:true});let reply='';
  for(let index=1;index<=18;index++) {
    await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('Consulta '+index);
    const response=page.waitForResponse(response=>response.url().endsWith(endpoint)&&response.request().method()==='POST');
    await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
    const result=await response;expect(result.status()).toBe(200);reply=(await result.json()).reply;
    await expect(editor.getByRole('log').getByText(reply,{exact:true})).toHaveCount(index);
  }
  expect(bodies).toHaveLength(18);expect(bodies.every(body=>body.messages.length<=30)).toBe(true);
  expect(bodies.at(-1)!.messages.at(-1)).toEqual({role:'user',content:'Consulta 18'});
  await expect(editor.getByRole('log').getByText('Consulta 1',{exact:true})).toBeVisible();
  await expect(editor.getByRole('log').getByText('Consulta 16',{exact:true})).toBeVisible();
  await expect(editor.getByRole('log').getByText('Consulta 18',{exact:true})).toBeVisible();
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await editor.getByRole('button',{name:'Nueva conversación',exact:true}).click();
  await expect(editor.getByRole('log').getByText('Consulta 1',{exact:true})).toHaveCount(0);
  await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('Primera consulta nueva');
  await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
  await expect(editor.getByRole('log').getByText(reply,{exact:true})).toHaveCount(1);
  expect(bodies.at(-1)!.messages.some(message=>message.content==='Consulta 18')).toBe(false);
});

for(const failure of [0,500,429])test(`failure ${failure} permits retry without adding duplicate questions or synthetic replies`,async({page})=>{
  const bodies:unknown[]=[];let fail=true;
  await page.route('**'+endpoint,route=>{
    bodies.push(route.request().postDataJSON());if(!fail)return route.fulfill({json:{reply:'Respuesta controlada de prueba'}});
    return failure?route.fulfill({status:failure,json:{message:'INTERNAL DETAILS'}}):route.abort('connectionrefused');
  });
  const editor=page.getByRole('dialog',{name:'Asistente de soporte',exact:true});
  await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('Pregunta para reintentar');
  await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).click();await expect(editor.getByRole('alert')).toBeVisible();
  await expect(editor.getByRole('log').getByText('Pregunta para reintentar',{exact:true})).toHaveCount(1);
  await expect(editor.getByRole('log')).not.toContainText('INTERNAL DETAILS');
  if(failure===429)await expect(editor.getByRole('alert')).toContainText('límite temporal');
  fail=false;await editor.getByRole('button',{name:'Reintentar pregunta',exact:true}).click();
  await expect(editor.getByRole('alert')).toHaveCount(0);await expect(editor.getByRole('status')).toHaveCount(0);
  await expect(editor.getByRole('log').getByText('Pregunta para reintentar',{exact:true})).toHaveCount(1);
  await expect(editor.getByRole('log')).not.toContainText('Sin respuesta');expect(bodies).toHaveLength(2);expect(bodies[0]).toEqual(bodies[1]);
});

test('reset cancels a pending question and prevents late replies from reaching a new conversation',async({page})=>{
  let calls=0,release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+endpoint,async route=>{
    calls++;if(calls>1)return route.fulfill({json:{reply:'Respuesta controlada de prueba'}});await held;
    await route.fulfill({json:{reply:'Respuesta de la conversación anterior'}}).catch(()=>{});
  });
  const editor=page.getByRole('dialog',{name:'Asistente de soporte',exact:true});
  await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('Pregunta anterior');
  await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect.poll(()=>calls).toBe(1);await expect(editor.getByRole('textbox',{name:'Tu pregunta',exact:true})).toBeDisabled();
  await editor.getByRole('button',{name:'Nueva conversación',exact:true}).click();await expect(editor.getByRole('textbox',{name:'Tu pregunta',exact:true})).toBeEnabled();
  release();await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('Nueva consulta');
  await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).click();await expect(editor.getByRole('status')).toHaveCount(0);
  await expect(editor.getByRole('log')).not.toContainText('Pregunta anterior');await expect(editor.getByRole('log')).not.toContainText('Respuesta de la conversación anterior');
  await expect(editor.getByRole('log')).toContainText('Nueva consulta');expect(calls).toBe(2);
});

test('an unconfigured real backend reports unavailability without adding a fake assistant answer',async({page})=>{
  const editor=page.getByRole('dialog',{name:'Asistente de soporte',exact:true});
  await editor.getByRole('textbox',{name:'Tu pregunta',exact:true}).fill('¿Dónde veo mis aportes?');
  const response=page.waitForResponse(response=>response.url().endsWith(endpoint));
  await editor.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
  expect((await response).status()).toBe(503);
  await expect(editor.getByRole('alert')).toContainText('no está habilitado');
  await expect(editor).not.toContainText('En línea');
  await expect(editor.getByRole('log')).not.toContainText('DEEPSEEK_API_KEY');
});
