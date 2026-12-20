import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-context-visual-")));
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
 const draft=page.locator("#prompt"),menu=page.locator(".context-menu:popover-open"),close=()=>page.keyboard.press("Escape");
 await draft.waitFor();
 for(const width of [1200,390,320]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
   await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
   await draft.fill("متن آزمایشی");
   await draft.evaluate(el=>el.select());
   await draft.click({button:"right",position:{x:12,y:12}});
   await menu.locator(".pa-context-original").waitFor();
   assert.equal(await menu.getAttribute("data-farsify"),"pop-menu");
   assert.equal(await menu.getByRole("menuitem").count(),7);
   assert(await menu.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
   if(width===390){
    await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
    await page.waitForTimeout(280);
    const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
    await writeFile(resolve(".artifacts/paasta-context-menu-390.png"),Buffer.from(shot,"base64"));
   }
   await close();await menu.waitFor({state:"detached"});
   await draft.press("Shift+F10");await menu.locator(".pa-context-original").waitFor();
   await page.keyboard.press("End");
   assert(await menu.getByRole("menuitem",{name:"انتخاب همه",exact:true}).evaluate(el=>el===document.activeElement));
   await close();await menu.waitFor({state:"detached"});
   assert(await draft.evaluate(el=>el===document.activeElement));
 }
 await page.route("**/farsify-header-menu.js",r=>r.abort());
 await page.reload();await draft.waitFor();await draft.press("Shift+F10");await menu.waitFor();
 assert(await menu.getByRole("menuitem",{name:"انتخاب همه",exact:true}).isVisible());
 assert.equal(await menu.getAttribute("data-farsify"),null);
 console.log("PASS actual Windows context menu: original PopMenu, 3 widths, RTL, keyboard, fallback");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
