import {test,expect,fixtures as f,headers,data} from './fixtures';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';

const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
const endpoint=`/api/v1/entrepreneurs/me/campaigns/${f.campaigns.published}/updates`;

test('private upload is outside public storage and copied links require an authorized session',async({request})=>{
  const update=await data(await request.post(endpoint,{headers:headers('owner'),multipart:{title:'Informe reservado',content:'Contenido privado del proyecto',isPublic:'0',file:{name:'reserved.pdf',mimeType:'application/pdf',buffer:pdf}}}),201);
  const url=update.attachments[0].url;
  expect(url).toMatch(new RegExp(`/campaigns/${f.campaigns.published}/updates/${update.id}/attachments/`));
  expect(url).not.toContain('signature=');
  const file=url.split('/').at(-1)!;
  expect(readFileSync(resolve(process.env.UFM_E2E_RUNTIME!,'storage/app/private/updates',update.id,file))).toEqual(pdf);
  expect(existsSync(resolve(process.env.UFM_E2E_RUNTIME!,'storage/app/public/updates',file))).toBe(false);
  for(const account of ['owner','admin','superadmin']) {
    const download=await request.get(url,{headers:headers(account)});
    expect(download.status()).toBe(200);expect(await download.body()).toEqual(pdf);
    expect(download.headers()['cache-control']).toContain('no-store');
  }
  for(const account of ['otherOwner','donor'])expect((await request.get(url,{headers:headers(account)})).status()).toBe(403);
  expect((await request.get(url,{headers:{Accept:'application/json'}})).status()).toBe(401);
  for(const path of [`/api/v1/campaigns/${f.campaigns.published}/updates`,'/api/v1/campaigns/public/updates/recent']) {
    const response=await request.get(path);expect(response.status()).toBe(200);
    expect(await response.text()).not.toContain('Informe reservado');
  }
});

test('browser requests download the private bytes only with the owner bearer credential',async({page,request,baseURL})=>{
  await page.route('**/*',r=>r.request().url().startsWith(baseURL!)?r.continue():r.abort());
  const update=await data(await request.post(endpoint,{headers:headers('owner'),multipart:{title:'Informe para descargar',content:'Informe del propietario',isPublic:'0',file:{name:'reserved.pdf',mimeType:'application/pdf',buffer:pdf}}}),201);
  await page.goto('/');
  const responses=await page.evaluate(async({url,owner,other})=>{
    const results=[];
    for(const token of [owner,other,null]) {
      const response=await fetch(url,{headers:token?{Authorization:`Bearer ${token}`,Accept:'application/json'}:{Accept:'application/json'}});
      results.push({status:response.status,body:await response.text()});
    }
    return results;
  },{url:update.attachments[0].url,owner:f.accounts.owner.token,other:f.accounts.otherOwner.token});
  expect(responses[0]).toEqual({status:200,body:pdf.toString()});
  expect(responses[1].status).toBe(403);expect(responses[2].status).toBe(401);
  expect(responses[1].body).not.toContain('%PDF');expect(responses[2].body).not.toContain('%PDF');
});

test('public uploads retain their public links in the log and recent stories',async({request})=>{
  const update=await data(await request.post(endpoint,{headers:headers('owner'),multipart:{title:'Informe público',content:'Contenido público del proyecto',isPublic:'1',file:{name:'public.pdf',mimeType:'application/pdf',buffer:pdf}}}),201);
  const url=update.attachments[0].url;expect(url).toMatch(/^\/storage\/updates\//);
  expect(readFileSync(resolve(process.env.UFM_E2E_RUNTIME!,'storage/app/public',url.slice('/storage/'.length)))).toEqual(pdf);
  const log=await data(await request.get(`/api/v1/campaigns/${f.campaigns.published}/updates`));
  expect(log.find((entry:{id:string})=>entry.id===update.id).attachments[0].url).toBe(url);
  const stories=await data(await request.get('/api/v1/campaigns/public/updates/recent'));
  expect(stories[0].stories[0].attachments[0].url).toBe(url);
});
