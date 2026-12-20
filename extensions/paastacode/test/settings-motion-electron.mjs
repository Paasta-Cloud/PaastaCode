import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-settings-visual-")));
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


 await page.emulateMedia({reducedMotion:"no-preference"});
 const settings=page.locator("#sidebar-settings[open]");
 const motion=page.locator('.appearance-motion-original [role=switch]');
 const initial=()=>page.locator("#sidebar-settings-open").evaluate(el=>el.click());
 await initial();await settings.waitFor();await motion.waitFor();
 for(const width of [1200,390,320]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
   await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
   await page.locator('#settings-tab-integrations-open').press("Enter");
   const panel=page.locator("#settings-panel-integrations-open");
   assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),"pa-settings-panel-in");
   await page.locator('#settings-tab-appearance').press("Enter");
   await motion.scrollIntoViewIfNeeded();
   assert.equal(await motion.getAttribute("aria-checked"),"true");
   const box=await settings.boundingBox();assert(box&&box.x>=-1&&box.x+box.width<=width+3);
   assert(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(width!==390){
    await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
    await page.waitForTimeout(330);
    const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
    await writeFile(resolve(".artifacts/paasta-settings-motion-"+width+".png"),Buffer.from(shot,"base64"));
   }
 }
 await motion.press("Space");assert.equal(await motion.getAttribute("aria-checked"),"false");
 await page.locator('#settings-tab-integrations-open').press("Enter");
 assert.equal(await page.locator("#settings-panel-integrations-open").evaluate(el=>getComputedStyle(el).animationName),"none");
 await page.locator('#settings-tab-appearance').press("Enter");
 await motion.click();assert.equal(await motion.getAttribute("aria-checked"),"true");
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.locator('#appearance-motion-hint').waitFor();
 await page.locator('#settings-tab-integrations-open').press("Enter");
 assert.equal(await page.locator("#settings-panel-integrations-open").evaluate(el=>getComputedStyle(el).animationName),"none");
 console.log("PASS native Electron settings tab motion, Space/click, 320/390/1200, and reduced motion");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-settings-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
