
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
 await mkdir('.artifacts',{recursive:true});

 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:840});
  await page.locator('#integrations-open').evaluate(button=>button.click());
  const nestedTools=page.locator('#tools-page[open]');
  await nestedTools.waitFor();
  const tabs=nestedTools.locator(".pa-settings-original-tabs");
  await tabs.waitFor();
  const skills=tabs.locator('[data-settings-panel="skills"]');
  await skills.press("End");
  assert(await nestedTools.locator('section[data-panel=network]').isVisible());
  await tabs.locator('[data-settings-panel="network"]').press("Home");
  assert(await nestedTools.locator('section[data-panel=skills]').isVisible());
  assert.equal(writes.length,0);
  const summary=nestedTools.locator('.integration-discover > summary');
  const metrics=()=>summary.evaluate(el=>{
    const css=getComputedStyle(el),arrow=getComputedStyle(el,'::after');
    return {radius:css.borderTopLeftRadius,bg:css.backgroundColor,list:css.listStyleType,arrow:arrow.transform,mark:arrow.content,overflow:css.overflow,transition:css.transitionDuration,arrowTransition:arrow.transitionDuration};
  });
  await page.mouse.move(2,2);await page.waitForTimeout(230);
  const closed=await metrics();
  assert.equal(closed.radius,'9px');assert.equal(closed.list,'none');assert.equal(closed.mark,'""');assert.notEqual(closed.overflow,'hidden');
  await summary.hover();await page.waitForTimeout(170);assert.notEqual((await metrics()).bg,closed.bg);
  await summary.focus();await summary.press('Enter');await page.waitForTimeout(170);assert.notEqual((await metrics()).arrow,closed.arrow);
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal((await metrics()).transition,'0s');assert.equal((await metrics()).arrowTransition,'0s');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const customized=nestedTools.locator('.integration-create > summary');
  assert.ok(await customized.locator('svg').count());assert.equal(await customized.evaluate(el=>getComputedStyle(el,'::after').content),'none');
  const skillDetail=nestedTools.locator('.skill-library-details').first();
  await skillDetail.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert(await skillDetail.evaluate(el=>el.open&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await skillDetail.locator('dl dd').count(),2);
  assert.match(await skillDetail.locator('a').getAttribute('href'),/^https:\/\//);
  await page.screenshot({path:'.artifacts/skill-library-settings-'+width+'.png',animations:'disabled'});
  await page.keyboard.press('Space');
  assert(await skillDetail.evaluate(el=>!el.open));


  await nestedTools.locator('[data-close]').evaluate(b=>b.click());
 }
 assert.deepEqual(errors,[]);
 console.log("Ready skills details, licence, source and keyboard controls verified at 1440/390/320");
}finally{await browser.close();await app.close();}
