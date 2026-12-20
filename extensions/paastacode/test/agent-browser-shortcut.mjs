
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {mcpPresets,skillPresets} from '../src/integration-catalog.mjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/browser-shortcut-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'حساب آزمایشی'};
const account={origin:'https://synthetic.test',credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:owner,models:[{id:'fixture',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:30}]};}};
const runtime={url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(path){return path.includes('/status')?{}:[];}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[],writes=[];
 await page.addInitScript(()=>{window.paastacodeDesktop={chooseWorkspace:async()=>null};});
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/api/state',async route=>{
  const response=await route.fetch(),json=await response.json();json.features={...json.features,integrations:true,projectImport:true};
  await route.fulfill({response,json});
 });
 let enabled=false,savedSkills=[];
 await page.route('**/api/integrations',async route=>{
  const data=route.request().postDataJSON();if(data){writes.push(data);if(data.kind==='browser')enabled=data.enabled;if(data.kind==='skill'&&data.action==='save')savedSkills.push({...data,enabled:true});}
  await route.fulfill({json:{catalog:{mcp:mcpPresets,skills:skillPresets},proxy:{enabled:false,url:'http://127.0.0.1:2080'},servers:[],skills:savedSkills,browser:{enabled,status:enabled?'connected':'disabled'}}});
 });
 let ready=true;
 await page.route('**/api/remote/workspaces',route=>route.fulfill({json:{account:owner,workspaces:ready?[{id:'workspace-fixture',name:'سایت نمونهٔ من',status:'ready',current_period_end:'2099-01-01'}]:[]}}));
 await page.route('**/api/remote/workspaces/*/runtime/projects',route=>route.fulfill({json:{projects:[{id:'default',name:'نمونهٔ تست پروژه'}],activeProject:'default'}}));
 await page.goto(app.launchUrl);
 await page.locator('#prompt-plus').click();
 await page.getByText('مرورگر ایجنت',{exact:true}).click();
 await page.locator('[data-panel=browser]:visible [data-browser-toggle]').waitFor();
 assert.equal(writes.length,0,'Opening the browser panel does not enable it or run a tool');
 await page.keyboard.press('Escape');
 await page.locator('[data-panel=browser]:visible').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('Browser shortcut opens the isolated browser settings without enabling it.');
}finally{await browser.close();await app.close();}
