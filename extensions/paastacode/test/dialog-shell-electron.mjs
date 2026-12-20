import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-modal-visual-")));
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
 await page.locator("#model option[value=visual-0]").waitFor({state:"attached"});
 await page.locator("#new").click();
 const pane=page.locator("dialog.pa-model-shell:modal");
 const animations=async(dialog)=>{
  await dialog.waitFor();
  const result=await dialog.evaluate(el=>{
   const a=el.getAnimations().find(x=>x.animationName==="pa-modal-enter");
   if(!a)return null;
   a.pause();a.currentTime=20;const early=Number(getComputedStyle(el).opacity);
   a.currentTime=182;const late=Number(getComputedStyle(el).opacity);
   return [early,late,a.effect.getTiming().duration];
  });
  assert(result&&result[0]<result[1]&&result[1]>.99,JSON.stringify(result));
 };
 for(const width of [1200,390,320]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
  await page.locator("#model").click();await animations(pane);
  const position=await pane.boundingBox();assert(position&&position.x>=-1&&position.x+position.width<=width+2);
  assert(await pane.evaluate(el=>el.contains(document.activeElement)));
  if(width===1200){
   // The hidden fixture needs a native paint before capturing a fresh top layer.
   await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
   await page.waitForTimeout(300);
   const image=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
   await writeFile(resolve(".artifacts/paasta-modal-shell-1200.png"),Buffer.from(image,"base64"));
  }
  await page.keyboard.press("Escape");await pane.waitFor({state:"detached"});
 }
 await page.keyboard.press("Control+k");
 const commands=page.locator("#commands:modal");await animations(commands);
 const close=commands.locator(".pa-modal-dismiss button");await close.waitFor();
 assert(await commands.locator("#commands-close").isHidden());
 assert.equal(await close.getAttribute("aria-label"),"بستن");
 await close.press("Enter");
 const exit=await page.locator("#commands").evaluate(el=>({open:el.open,modal:el.matches(":modal"),pointer:getComputedStyle(el).pointerEvents,transitions:getComputedStyle(el).transitionProperty}));
 assert(!exit.open&&!exit.modal&&exit.pointer==="none"&&exit.transitions.includes("overlay"),JSON.stringify(exit));
 await commands.waitFor({state:"hidden"});
 await page.emulateMedia({reducedMotion:"reduce"});await page.locator("#model").click();await pane.waitFor();
 assert(await pane.evaluate(el=>!el.getAnimations().some(a=>a.animationName==="pa-modal-enter")));
 await page.keyboard.press("Escape");
 await page.emulateMedia({reducedMotion:"no-preference"});
 await page.evaluate(()=>document.documentElement.dataset.prefMotion="reduce");
 await page.locator("#model").click();await pane.waitFor();
 assert(await pane.evaluate(el=>!el.getAnimations().some(a=>a.animationName==="pa-modal-enter")));
 await page.keyboard.press("Escape");
 console.log("PASS native Electron modal entrance, 320/390/1200 bounds, keyboard dismiss, OS and app motion");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-modal-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
