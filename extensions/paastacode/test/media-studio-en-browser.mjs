import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

process.env.PAASTACODE_HOME=resolve('.artifacts/media-studio-en-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'Studio fixture'};
const account={origin:'https://console.paasta.cloud',credentials:{token:'fixture-no-network'},async context(){return {account:owner,models:[]};}};
const app=await startServer({account,runtime:{url:null,async stop(){}}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const model='fixture/video-1', display='مدل آزمایشی';
  const prompt='متن فارسی بدون تغییر';
  let jobsPosted=0;
  await page.addInitScript(()=>localStorage.setItem('paastacode-locale','en'));
  await page.route('**/api/media-studio/**',async route=>{
    const action=new URL(route.request().url()).pathname.split('/').slice(3).join('/');
    const method=route.request().method();
    if(action==='key')return route.fulfill({json:{configured:true,source:'account'}});
    if(action==='projects')return route.fulfill({json:{revision:1,projects:[{id:'p1',title:'پروژهٔ فارسی کاربر',kind:'video',prompt,model,params:{duration:5},job:null}]}});
    if(action==='catalog')return route.fulfill({json:{authenticated:true,models:[{id:model,name:display,provider:'نمونه',kind:'video',params:{durations:[5],audioControl:true,seed:true},pricing:{known:true,unit:'second',tomanPerUnit:30}}]}});
    if(action==='quote'){
      const input=route.request().postDataJSON();assert.equal(input.model,model);assert.equal(input.prompt,prompt);assert.equal(input.duration,5);
      return route.fulfill({json:{known:true,source:'official-api',currency:'TOMAN',kind:'video',model,totalToman:150,components:[{code:'video',quantity:5,unit:'second',unitPriceToman:30,subtotalToman:150}]}});
    }
    if(action==='jobs'&&method==='POST')jobsPosted++;
    return route.fulfill({json:{jobs:[]}});
  });
  const preview=new URL(app.launchUrl);preview.searchParams.set('preview','1');await page.goto(preview.href);
  await page.waitForFunction(()=>!document.querySelector('#billing-open').hidden);
  assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  await page.locator('#studio-start').click();
  const view=page.locator('#media-studio-page');
  await view.getByRole('heading',{name:'Studio',exact:true}).waitFor();
  await view.getByRole('button',{name:'Video',exact:true,pressed:true}).waitFor();
  await view.getByText('Paasta account',{exact:true}).waitFor();
  assert.equal(await view.getByLabel('Prompt').inputValue(),prompt);
  assert.equal(await view.getByLabel('Current project name').inputValue(),'پروژهٔ فارسی کاربر');
  await view.getByText(/Estimated total: 150 Toman/).waitFor();
  await view.locator('select[data-model-picker]').click();
  const picker=page.locator('dialog.media-model-menu[open]');
  await picker.getByRole('heading',{name:'Select a model: Video'}).waitFor();
  await picker.getByRole('heading',{name:'Text to video'}).waitFor();
  await picker.getByRole('group',{name:'Model filters'}).waitFor();
  assert.match(await picker.innerText(),/مدل آزمایشی/);
  assert.match(await picker.innerText(),/1 model\b/);
  await picker.getByRole('searchbox',{name:'Search'}).fill(model);
  assert.equal(await picker.locator('button[data-media-choice]').count(),1);
  await picker.getByRole('button',{name:'Close',exact:true}).click();
  await view.getByRole('button',{name:'Pricing and usage details'}).click();
  const detail=page.locator('dialog.media-studio-rate-dialog[open]');
  await detail.getByRole('heading',{name:'Pricing and usage'}).waitFor();
  assert.match(await detail.innerText(),/150 Toman/);
  await detail.getByRole('button',{name:'Close pricing details'}).click();
  await view.getByRole('button',{name:'Review and generate',exact:true}).click();
  const confirm=page.locator('dialog.media-studio-confirm[open]');
  await confirm.getByRole('heading',{name:'Confirm generation'}).waitFor();
  assert.match(await confirm.innerText(),/may charge your API balance/);
  await confirm.getByRole('button',{name:'Cancel'}).click();
  assert.equal(jobsPosted,0);
  assert.equal(await view.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  console.log('PASS English Studio: 360px, account, model picker, pricing, confirmation, unchanged model and prompt, no generation');
}finally{await browser.close();await app.close();}
