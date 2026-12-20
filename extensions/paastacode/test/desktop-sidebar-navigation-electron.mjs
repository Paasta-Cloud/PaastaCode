import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-rail-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
const recent=[workspace,...["PaastaCode UI Fixture","Ledger Review Fixture","Long project display name fixture","Toolbox Fixture"].map(name=>join(root,name))];
for(const dir of recent.slice(1))await mkdir(dir);
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const models=["Atlas","Saffron","Darya","Bahar"].map((name,i)=>({id:"visual-"+i,name,input_modalities:["text"],provider:"Paasta",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:125*(i+1),output_toman_per_million:525*(i+1)}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(path){
 if(/^\/api\/paastacode\/sessions(?:\?|$)/.test(path)){
   const row={id:"abcdef11-1111-4111-8111-111111111111",revision:1,title:"نسخهٔ آزمایشی حساب",snapshot:{version:1,messages:[{role:"user",text:"محتوای خواندنی حساب"}]}};
   return path.includes("?")?row:{sessions:[row,{id:"abcdef22-2222-4222-8222-222222222222",revision:1,title:"نمونهٔ دوم"}]};
 }
 throw Error("unexpected external call");}};
const sessions=["گفتگوی آزمایشی","بازطراحی رابط","ایده‌های پروژه","بررسی نسخهٔ آزمایشی"].map((title,i)=>({id:i?"ses_modelui"+i:"ses_modelui",title,directory:workspace}));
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
 const rail=page.locator("#rail"),folders=rail.locator(".project-rail-project-head>.project-rail-folder");
 await folders.first().waitFor();
 const narrow=async width=>{
  await app.evaluate(({BrowserWindow},w)=>BrowserWindow.getAllWindows()[0].setContentSize(w,760),width);
  await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
  if(width<919&&!await rail.evaluate(el=>el.classList.contains("open")))await page.locator("#desk-rail").click();
 };
 const chrome=page.locator("#desktop-bar"),theme=chrome.locator("#theme-toggle"),settings=chrome.locator("#sidebar-settings-open"),panels=page.locator("#sidebar-settings");
 for(const width of [1200,390,320]){
   await narrow(width);
   await theme.waitFor();await settings.waitFor();
   const geometry=await chrome.evaluate(el=>{
     const native=parseFloat(el.style.getPropertyValue("--native-caption-right-edge"))||innerWidth;
     const controls=[...el.querySelectorAll("button.desktop-preference-button,#desktop-native-menu>summary")].map(e=>e.getBoundingClientRect().toJSON());
     return {native,controls,scroll:el.scrollWidth,inner:innerWidth};
   });
   assert(geometry.controls.every(r=>r.right<=geometry.native+1&&r.width>=25),JSON.stringify({width,...geometry}));
   assert(geometry.scroll<=geometry.inner+1);
   const oldTheme=await page.locator("html").getAttribute("data-theme");
   await theme.press("Enter");assert.notEqual(await page.locator("html").getAttribute("data-theme"),oldTheme);
   await settings.press("Enter");await panels.waitFor();
   for(const id of ["integrations-open","knowledge-open","updates-open"])assert(await panels.locator("#settings-tab-"+id).isVisible());
   await panels.locator("#sidebar-settings-back").click();
   await page.waitForFunction(()=>document.activeElement?.id==="sidebar-settings-open");
   assert(await rail.locator(".rail-shortcuts").isHidden());
   if(width<919&&!await rail.evaluate(el=>el.classList.contains("open")))await page.locator("#desk-rail").click();
   const nested=rail.locator("[data-current-project] .project-rail-chat");
   await nested.first().waitFor();
   assert(await rail.locator("#sessions").isHidden());
   assert.equal(await rail.locator("#sessions .project-rail-heading").count(),0);
 }
 console.log("PASS actual Electron native caption and settings keyboard, one project conversation list, no caption overlap at 320/390/1200px");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-rail-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
