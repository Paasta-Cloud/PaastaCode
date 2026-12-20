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
 await page.screenshot({path:".artifacts/workspace-farsify-main-preview.png",animations:"disabled",scale:"css"});
 await page.locator("#desktop-workspace-tabs .desktop-workspace-close").click();
 await page.evaluate(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
 await page.reload();await page.locator("#prompt").waitFor();
 await page.locator("#sidebar-settings-open").evaluate(el=>el.click());
 await page.locator('[data-wallpaper="branch-orbit"]').click();
 await page.locator(".pc-wallpaper-frost input").check();
 await page.locator("#sidebar-settings-back").click();
 await page.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===3840);
 const actual=page.locator("#workspace-kit .workspace-kit-home");
 const bounds=()=>page.evaluate(()=>{
  const rect=selector=>{const {left,right,top,bottom}=document.querySelector(selector).getBoundingClientRect();return {left,right,top,bottom};};
  return {dock:rect("#desk-slot"),stage:rect(".pc-chat-wallpaper"),chat:rect(".workspace>main"),rail:rect("#rail")};
 });
 for(const width of [1440,1060,800,390]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
  await page.locator("#desktop-workspace-open").click();await actual.waitFor();
  const b=await bounds();
  if(width>=1240){assert(b.chat.right<=b.dock.left+2);assert(b.dock.right<=b.rail.left+2,JSON.stringify(b));assert(b.stage.right>=b.rail.right-1);}
  else if(width>640){assert(b.dock.right<=b.chat.left+2);}
  else assert(b.dock.bottom<=b.chat.top+2);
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
  assert(await actual.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await page.locator("#desk-slot").evaluate(el=>getComputedStyle(el).zIndex),"3");
  const check=page.locator("#workspace-kit-query");
  await check.focus();assert(await check.evaluate(el=>document.activeElement===el));
  if(width===1440){
   const pixelCheck=async()=>await page.evaluate(async ({array,b})=>{
    const bitmap=await createImageBitmap(new Blob([new Uint8Array(array)],{type:"image/png"}));
    const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext("2d");ctx.drawImage(bitmap,0,0);bitmap.close();
    const px=(x,y)=>[...ctx.getImageData(Math.round(x),Math.round(y),1,1).data].slice(0,3);
    const y=b.dock.bottom-35;
    return {dock:[px(b.dock.left+15,y),px((b.dock.left+b.dock.right)/2,y)],chat:px(b.chat.left+13,b.chat.top+180),rail:px(b.rail.right-5,b.rail.top+202)};
   },{array:[...await page.screenshot({scale:"css"})],b});
   const original=await pixelCheck();
   const setProbe=on=>page.locator(".pc-chat-wallpaper").evaluate((el,on)=>{
    if(on)el.style.setProperty("background-color","magenta");else el.style.removeProperty("background-color");
    for(const node of el.children){if(on)node.style.setProperty("visibility","hidden");else node.style.removeProperty("visibility");}
   },on);
   await setProbe(true);
   const marked=await pixelCheck();
   const distance=(a,b)=>a.reduce((n,x,i)=>n+Math.abs(x-b[i]),0);
   assert(marked.dock.every((px,i)=>distance(px,original.dock[i])<=3),"solid marked wallpaper should not paint over any sampled workspace pixel");
   assert(distance(marked.chat,original.chat)>70,"wallpaper still paints under the chat");
   assert(distance(marked.rail,original.rail)>30,"wallpaper still paints through the reserved floating rail");
   await setProbe(false);
   await page.screenshot({path:".artifacts/workspace-split-wallpaper-1440.png",animations:"disabled",scale:"css"});
  }
  await page.locator("#desktop-workspace-tabs .desktop-workspace-close").click();
  await page.locator("#desktop-workspace-tabs").waitFor({state:"hidden"});
 }
 console.log("PASS actual Electron native dock with 4K wallpaper and frosted float rail; no overpaint, geometries and keyboard at 1440/1060/800/390");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
