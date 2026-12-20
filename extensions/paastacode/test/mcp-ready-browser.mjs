
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {mcpPresets,skillPresets} from '../src/integration-catalog.mjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/workspace-pages-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'حساب آزمایشی'};
const account={origin:'https://synthetic.test',credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:owner,models:[{id:'fixture',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:30}]};}};
const runtime={url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(path){return path.includes('/status')?{}:[];}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[],writes=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/api/state',async route=>{
  const response=await route.fetch(),json=await response.json();json.features={...json.features,integrations:true};
  await route.fulfill({response,json});
 });
 let servers=[];
 const render=()=>({catalog:{mcp:mcpPresets,skills:skillPresets},proxy:{enabled:false,url:'http://127.0.0.1:2080'},servers,skills:[],browser:{enabled:false,status:'disabled'}});
 await page.route('**/api/integrations',async route=>{
  const data=route.request().postDataJSON();if(data)writes.push(data);
  await route.fulfill({json:render()});
 });
 await page.route('**/api/integrations/messenger',async route=>{
  const data=route.request().postDataJSON();writes.push(data);
  if(data.action==='save')servers=[{type:'messenger',name:data.provider,status:'configured',hasSecrets:true,destinations:data.destinations}];
  await route.fulfill({json:{verified:data.action==='test'}});
 });
 await page.goto(app.launchUrl);
 await page.waitForFunction(()=>!document.querySelector('#mcp-open').disabled);
 await mkdir('.artifacts',{recursive:true});
 for(const width of [1440,320]){
  await page.setViewportSize({width,height:840});
  if(width<640)await page.locator('#menu').click();
  await page.locator('#sidebar-settings-open').click();
  const settings=page.locator('#sidebar-settings');
  await settings.getByRole('tab',{name:'اتصال‌های MCP',exact:true}).click();
  const mcp=settings.locator('#mcp-page');
  const catalogue=mcp.locator('.integration-discover');
  await catalogue.locator('summary').first().click();
  const search=catalogue.getByRole('searchbox');
  assert(await search.evaluate(el=>getComputedStyle(el).direction==='rtl'&&getComputedStyle(el).textAlign==='right'));
  assert(await catalogue.locator('summary').first().evaluate(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'&&el.offsetWidth<el.parentElement.clientWidth));

  for(const id of ['telegram','bale','rubika','eitaa','github','microsoft-learn']){
    const logo=catalogue.locator('img[data-brand='+id+']');
    await logo.waitFor({state:'attached'});
    assert(await logo.evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
  }
  await search.fill('telegram');
  assert.equal(await catalogue.locator('.mcp-preset:visible').count(),1);
  const card=catalogue.locator('.mcp-preset:visible');
  await card.getByText('راهنمای راه‌اندازی',{exact:true}).click();
  assert(await card.locator('.mcp-guide-steps li').count()>1);
  assert(await card.locator('.mcp-guide-steps bdi').filter({hasText:'@BotFather'}).evaluate(el=>el.dir==='ltr'));
  assert.equal(await card.locator('.mcp-preset-guide').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await page.screenshot({path:'.artifacts/mcp-flat-guide-'+width+'.png',animations:'disabled'});

  assert.equal(await card.getByRole('link',{name:'مستندات رسمی'}).getAttribute('href'),'https://core.telegram.org/bots/api');
  await card.getByRole('button',{name:/تنظیم/}).click();
  const form=mcp.locator('[data-mcp-setup]');
  const fields=form.locator('input[type=password]');
  assert.equal(await fields.inputValue(),'');
  await fields.fill('fixture-token-only');
  await form.locator('textarea').fill('1234\\n-123456');
  assert(await mcp.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.screenshot({path:'.artifacts/guided-mcp-'+width+'.png'});
  if(width===320)await form.getByRole('button',{name:'انصراف'}).click();
  else{
   await form.getByRole('button',{name:'ذخیرهٔ اتصال'}).click();
   await mcp.getByRole('button',{name:'آزمایش اتصال'}).click();
   await mcp.getByText('ارتباط API تأیید شد.',{exact:true}).waitFor();
   assert.deepEqual(writes.slice(-2),[{provider:'telegram',action:'save',token:'fixture-token-only',destinations:['1234','-123456']},{provider:'telegram',action:'test'}]);
   assert.equal(await mcp.locator('input[value="fixture-token-only"]').count(),0);
   servers=[];
  }
  await settings.locator('#sidebar-settings-back').click();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: independent settings MCP search, six first-party local logos, official guide, fixture-only save and identity test at 1440/320.');
}finally{await browser.close();await app.close();}
