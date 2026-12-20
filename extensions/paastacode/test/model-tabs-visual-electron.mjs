import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const phase=process.argv.includes("--before")?"before":"after";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-model-visual-")));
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
 await page.locator("#model option[value=visual-0]").waitFor({state:"attached"});
 await page.locator("#new").click();
 await page.locator("#model").click();
 const modal=page.locator("dialog.pa-model-shell[open]");
 const nav=modal.locator(".pa-model-original-tabs");
 await nav.waitFor();
 await nav.locator("[data-panel=rates]").click();
 await modal.locator("[data-screen=rates]").waitFor();
 const widths=phase==="before"?[1200]:[1200,390,320];
 for(const width of widths){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,800),width);
  await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
  await nav.locator('[data-panel=rates][aria-pressed="true"]').waitFor();
  await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
  await page.waitForTimeout(400);
  const metrics=await nav.locator("button").evaluateAll(items=>items.map(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,y:r.top,gap:getComputedStyle(e).columnGap};}));
  assert.equal(metrics.length,3);
  assert(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  if(phase==="after"){
   assert(Math.max(...metrics.map(x=>x.h))-Math.min(...metrics.map(x=>x.h))<2,JSON.stringify(metrics));
   assert(Math.max(...metrics.map(x=>x.w))-Math.min(...metrics.map(x=>x.w))<2,JSON.stringify(metrics));
   assert(metrics.every(x=>x.h>=34&&x.h<=46),JSON.stringify(metrics));
  }
  const areas=[["strip",await nav.boundingBox()],["modal",await modal.boundingBox()]];
  const pictures=await app.evaluate(async({BrowserWindow},areas)=>{
   const win=BrowserWindow.getAllWindows()[0];
   const image=await win.webContents.capturePage(undefined,{stayHidden:true});
   const size=image.getSize(),bounds=win.getContentBounds();
   const sx=size.width/bounds.width,sy=size.height/bounds.height;
   return areas.map(([name,box])=>[name,image.crop({x:Math.floor(box.x*sx),y:Math.floor(box.y*sy),width:Math.floor(box.width*sx),height:Math.floor(box.height*sy)}).toPNG().toString("base64")]);
  },areas);
  for(const [name,data] of pictures){assert(data.length>100);await writeFile(resolve(".artifacts/model-"+name+"-"+phase+"-"+width+".png"),Buffer.from(data,"base64"));}
 }
 if(phase==="after"){
  const effects=await nav.locator("[data-panel=models]").evaluate(tab=>{
   tab.click();
   const shell=tab.closest("dialog");
   return [...shell.querySelector('[data-screen=models]').getAnimations()].map(a=>a.animationName);
  });
  assert(effects.includes("pa-picker-pane-in"),JSON.stringify(effects));
  const reduced=await nav.locator("[data-panel=rates]").evaluate(tab=>{
   document.documentElement.dataset.prefMotion="reduce";tab.click();
   const shell=tab.closest("dialog");
   return [...shell.querySelector('[data-screen=rates]').getAnimations()].map(a=>a.animationName);
  });
  assert(!reduced.includes("pa-picker-pane-in"),JSON.stringify(reduced));
  const rates=nav.locator("[data-panel=rates]");await rates.focus();await rates.press("ArrowLeft");
  await modal.locator("[data-screen=estimate]").waitFor();
  await nav.locator("[data-panel=models]").click();
  await modal.locator("[data-screen=models] input[type=search]").fill("Atlas");
  assert.equal(await modal.locator(".pa-model-option").count(),1);
 }
 console.log("Electron model-strip visual fixture:",phase,"widths",widths.join(","));
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-model-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
