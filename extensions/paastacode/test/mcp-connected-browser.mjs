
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
 let reads=0;
 const servers=['primary','secondary'].map(name=>({name,type:'remote',endpoint:'https://synthetic.test/mcp',status:'needs_auth',enabled:true}));
 await page.route('**/api/integrations',async route=>{
  const data=route.request().postDataJSON();if(data)writes.push(data);else reads++;
  await route.fulfill({json:{catalog:{mcp:mcpPresets,skills:[]},servers,skills:[],browser:{enabled:false},proxy:{enabled:false}}});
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

  const rows=mcp.locator('[data-servers]>.integration-row');
  await rows.first().waitFor();
  assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).borderBottomWidth),'1px');
  assert.equal(await rows.last().evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px');
  const controls=rows.first().locator('.integration-icon-control');
  assert.equal(await controls.count(),3);
  assert(await controls.evaluateAll(items=>new Set(items.map(el=>el.querySelector('path').getAttribute('d'))).size===3&&items.every(el=>el.title===el.getAttribute('aria-label'))));
  const refresh=mcp.locator('[data-refresh]');
  const before=reads;await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/integrations')&&r.request().method()==='GET'),refresh.click()]);
  assert(reads>before);
  page.once('dialog',d=>d.dismiss());await rows.first().locator('[data-integration-action=remove]').click();
  assert.equal(writes.length,0);
  await page.screenshot({path:'.artifacts/mcp-connected-'+width+'.png'});
  await settings.locator('#sidebar-settings-back').evaluate(el=>el.click());
 }
 assert.deepEqual(errors,[]);
 console.log('Connected MCP row icons, separators, refresh and remove cancellation verified.');
}finally{await browser.close();await app.close();}
