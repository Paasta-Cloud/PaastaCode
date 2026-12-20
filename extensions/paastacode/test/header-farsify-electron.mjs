import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-shell-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const models=["Atlas","Saffron","Darya","Bahar"].map((name,i)=>({id:"visual-"+i,name,input_modalities:["text"],provider:"Paasta",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:125*(i+1),output_toman_per_million:525*(i+1)}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_modelui",title:"گفتگوی آزمایشی",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route,options){
 if(route==="/session")return options?.method==="POST"?sessions[0]:sessions;
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return [];
 return route==="/session/ses_modelui"?sessions[0]:[];
}};
const service=await startServer({workspace,account,runtime,auraCanary:true,evolutionCanary:true});
let app;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"same fixture launcher workbench");page.setDefaultTimeout(10000);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,580);win.webContents.setBackgroundThrottling(false);});
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.locator("#model option[value=visual-0]").waitFor({state:"attached"});

 const trigger=page.locator('.pa-header-menu button[aria-expanded]');
 await trigger.waitFor();
 assert(await page.locator('#project-actions').isHidden());
 assert.equal(await page.locator('#farsify-catalog-open').count(),0);
 assert.equal((await fetch(new URL('/farsify-catalog/index.js',service.url))).status,404);
 assert.equal((await fetch(new URL('/farsify-catalog/index.css',service.url))).status,404);
 assert.equal(await page.locator('.pa-header-menu').getAttribute('data-farsify'),'pop-menu');
 const dots=trigger.locator('.pa-header-trigger-icon');
 assert.equal(await dots.locator('circle').count(),3);
 assert.equal(await dots.evaluate(el=>getComputedStyle(el).visibility),'visible');
 assert.notEqual(await dots.evaluate(el=>getComputedStyle(el).fill),'none');

 await page.locator('#rail [data-slot=bounce-sidebar]').waitFor();
 assert.equal(await page.locator('#rail .pc-rail-nav-icon').count(),2);

 for(const width of [1200,650,390,320]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
  await trigger.focus();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('.pa-header-menu button[aria-expanded=true]'));
  assert.equal(await page.locator('.pa-header-menu').getByRole('button',{name:'کامپوننت‌های رابط',exact:true}).count(),0);
  await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
  await page.waitForTimeout(360);
  const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString('base64'));await writeFile(resolve('.artifacts/paasta-shell-farsify-'+width+'.png'),Buffer.from(shot,'base64'));
  assert(await page.locator('.pa-header-menu').evaluate(el=>{
    const panel=el.firstElementChild.firstElementChild.getBoundingClientRect();
    return panel.x>=-1&&panel.right<=innerWidth+1&&panel.width>=195&&document.documentElement.scrollWidth<=innerWidth+1;
  }),"header menu stays within viewport at "+width);
  assert(await page.evaluate(()=>Boolean(document.activeElement?.closest('.pa-header-menu li'))));
  await page.keyboard.press('End');
  assert(await page.locator('.pa-header-menu li:last-child button').evaluate(e=>e===document.activeElement));
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.pa-header-menu button[aria-expanded=false]'));
  assert(await trigger.evaluate(e=>document.activeElement===e));
 }
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1200,760));
 await trigger.focus();await page.keyboard.press('Space');
 const command=page.locator('.pa-header-menu').getByRole('button',{name:'فرمان‌ها',exact:true});
 await command.focus();await page.keyboard.press('Enter');
 const commands=page.locator('dialog[open]:has(#command-list)');
 await commands.waitFor();
 await page.keyboard.press('Escape');
 await commands.waitFor({state:'hidden'});
 await trigger.focus();await page.keyboard.press('Enter');await page.waitForTimeout(450);
 const data=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString('base64'));
 await writeFile(resolve('.artifacts/paasta-shell-farsify.png'),Buffer.from(data,'base64'));
 await page.route('**/farsify-header-menu.js',route=>route.abort());
 await page.reload();
 const fallback=page.locator('#project-actions > summary');
 await fallback.waitFor();
 await fallback.focus();await page.keyboard.press('Enter');
 assert(await page.locator('#project-actions').evaluate(e=>e.open));
 assert.equal(await page.locator('#project-actions').getByRole('button',{name:'کامپوننت‌های رابط',exact:true}).count(),0);
 assert(await page.locator('#project-actions').getByRole('button',{name:'فرمان‌ها',exact:true}).isVisible());
 console.log('PASS native Windows: PopMenu, 320/390/650/1200 bounds, keyboard, production menu excludes gallery and still opens Commands; focus restore');
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-shell-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
