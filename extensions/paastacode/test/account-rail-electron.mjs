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
 const composer=page.locator("#composer"),prompt=page.locator("#prompt"),cloud=page.locator("#cloud-tab"),local=page.locator("#local-tab"),archives=page.locator("#account-browse");
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1200,760));
 await page.waitForFunction(()=>innerWidth>=1197);
 await page.evaluate(()=>document.querySelector("#rail-close")?.click());
 await prompt.fill("این پیش‌نویس باید بماند");
 await cloud.click();await archives.waitFor();
 assert(await composer.isVisible());
 assert.equal(await prompt.inputValue(),"این پیش‌نویس باید بماند");
 assert(await rail.locator("#project-rail-group").isHidden());
 assert(await rail.locator("#sessions").isHidden());
 await archives.getByRole("searchbox").fill("آزمایشی");
 const preview=archives.getByRole("button",{name:"نسخهٔ آزمایشی حساب"});
 await preview.waitFor();
 assert(await archives.getByRole("button",{name:"نمونهٔ دوم"}).isHidden());
 await preview.click();
 assert(await composer.isVisible());
 assert.match(await archives.getByRole("status").textContent(),/پیش‌نویس/);
 await local.click();assert(await archives.isHidden());
 assert(await rail.locator("#project-rail-group").isVisible());
 assert.equal(await prompt.inputValue(),"این پیش‌نویس باید بماند");
 await narrow(390);
 await cloud.click();await preview.waitFor();
 const metrics=await rail.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));
 assert(metrics.scroll<=metrics.width+1,JSON.stringify(metrics));
 assert.equal(await archives.evaluate(el=>getComputedStyle(el).overflowY),"visible","rail has one scroller");
 await local.click();await narrow(1200);
 await page.evaluate(()=>document.querySelector("#rail-close")?.click());
 await prompt.fill("");await cloud.click();await preview.click();
 await page.getByText("محتوای خواندنی حساب",{exact:true}).waitFor();
 assert(await composer.isHidden(),"only an explicitly opened archived conversation is read-only");
 assert(await rail.locator("#project-rail-group").isHidden());
 console.log("PASS actual Electron account rail keeps local draft and composer, isolates cloud rows, filters, and explicitly opens a read-only archive");

}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-rail-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
