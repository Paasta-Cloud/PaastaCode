import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-header-align-")));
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
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"actual renderer");page.setDefaultTimeout(7500);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,580);win.webContents.setBackgroundThrottling(false);});
 await page.locator("#prompt").waitFor();
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,820));
 await page.waitForFunction(()=>Math.abs(innerWidth-1440)<3);
 await page.locator("#desktop-workspace-open").click();
 await page.locator("#desktop-workspace-tabs [data-farsify=discrete-tabs] #desk-start").waitFor();
 await page.locator(".pc-workspace-action-card[data-farsify=spotlight-card]").first().waitFor();
 await page.waitForFunction(()=>document.querySelector("#desk-start").getBoundingClientRect().width>=60);

 for(const width of [1440,1060,800,640,390]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
  const header=await page.evaluate(()=>{
    const box=selector=>{const {top,bottom,height}=document.querySelector(selector).getBoundingClientRect();return {top,bottom,height};};
    const controls=[...document.querySelectorAll('#desktop-workspace-tabs button:not([hidden])')].filter(el=>el.getClientRects().length);
    const tabs=document.querySelector('#desktop-workspace-tabs').getBoundingClientRect();
    return {dock:box('#desktop-workspace-tabs'),chat:box('.workspace>main>.topbar'),slot:box('#desk-slot'),
      controlsFit:controls.every(btn=>{const r=btn.getBoundingClientRect();return r.left>=tabs.left-1&&r.right<=tabs.right+1;})};
  });
  assert(Math.abs(header.chat.height-header.dock.height)<=1,JSON.stringify(header));
  assert(Math.abs(header.dock.bottom-header.slot.top)<=1,JSON.stringify(header));
  if(width>640)assert(Math.abs(header.chat.bottom-header.dock.bottom)<=1,JSON.stringify(header));
  assert(header.controlsFit,JSON.stringify(header));

  console.log("Actual Electron width",width,header);
 }
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-header-align-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
