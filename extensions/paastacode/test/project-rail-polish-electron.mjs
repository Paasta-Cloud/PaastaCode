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
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(){throw Error("unexpected external call");}};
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
 for(const width of [1200,390]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
  if(!await rail.isVisible())await page.locator("#desk-rail").click();
  await folders.first().waitFor();
  assert((await folders.count())>=4);
  const current=rail.locator('.project-rail-folder[aria-current=true]');
  assert(await current.locator(".folder-open-shape").isVisible());
  assert(await current.locator(".folder-closed-shape").isHidden());
  const other=rail.locator(".project-rail-project:not([data-current-project])").first();
  const opener=other.locator(".project-rail-open");
  await page.mouse.move(1,1);
  assert.equal(await opener.evaluate(el=>Number(getComputedStyle(el).opacity)),0);
  await opener.focus();
  await page.waitForFunction(el=>Number(getComputedStyle(el).opacity)>.9,await opener.elementHandle());
  assert(await other.locator(".folder-closed-shape").isVisible());
  await page.mouse.move(1,1);
  await rail.locator("#session-search").focus();
  await page.waitForTimeout(210);
  await rail.locator("#project-rail-group").evaluate(e=>e.scrollIntoView({block:"start"}));
  const metrics=await rail.evaluate(el=>{const edge=el.getBoundingClientRect();return {w:el.clientWidth,scroll:el.scrollWidth,items:[...el.querySelectorAll("*")].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>edge.right+2||r.left<edge.left-2);}).map(e=>[e.id,e.className?.baseVal??e.className,e.getBoundingClientRect().toJSON()]).slice(0,12)};});
  assert(metrics.scroll<=metrics.w+1,JSON.stringify({width,...metrics}));
  const box=await rail.locator("#project-rail-group").boundingBox(),visible=await rail.boundingBox();
  const shot=await app.evaluate(async({BrowserWindow},{box,visible})=>{
   const win=BrowserWindow.getAllWindows()[0];
   await win.webContents.capturePage(undefined,{stayHidden:true});
   const image=await win.webContents.capturePage(undefined,{stayHidden:true});
   const bounds=win.getContentBounds(),xRatio=image.getSize().width/bounds.width,yRatio=image.getSize().height/bounds.height;
   const x0=Math.max(0,visible.x),y0=Math.max(0,visible.y,box.y-8);
   const right=Math.min(bounds.width,visible.x+visible.width),bottom=Math.min(bounds.height,visible.y+visible.height,box.y+box.height+8);
   return image.crop({x:Math.floor(x0*xRatio),y:Math.floor(y0*yRatio),width:Math.floor((right-x0)*xRatio),height:Math.floor((bottom-y0)*yRatio)}).toPNG().toString("base64");
  },{box,visible});
  await writeFile(resolve(".artifacts/paasta-project-rail-"+width+".png"),Buffer.from(shot,"base64"));
 }
 console.log("PASS native Electron rail: multiple real folders, distinct icons, focus reveal, 390/1200 no overflow");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-rail-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
