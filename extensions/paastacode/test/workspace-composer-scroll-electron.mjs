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
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);win.webContents.setBackgroundThrottling(false);});
 await page.locator("#prompt").waitFor();
 await page.evaluate(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
 await page.reload();await page.locator("#prompt").waitFor();
 const form=page.locator("#composer"),draft=page.locator("#prompt");
 const layout=()=>form.evaluate(el=>{
  const p=el.querySelector("#prompt"),f=el.getBoundingClientRect(),t=p.getBoundingClientRect(),fs=getComputedStyle(el),ps=getComputedStyle(p),tools=el.querySelector(".composer-toolbar").getBoundingClientRect();
  return {x:fs.overflowX,y:fs.overflowY,radius:fs.borderTopLeftRadius,
   outerH:el.scrollHeight-el.clientHeight,outerW:el.scrollWidth-el.clientWidth,
   draftH:p.scrollHeight-p.clientHeight,draftW:p.scrollWidth-p.clientWidth,draftY:ps.overflowY,
   top:f.top,bottom:f.bottom,w:innerWidth,h:innerHeight,
   draftLeft:t.left,draftRight:t.right,left:f.left,right:f.right,toolsBottom:tools.bottom};
 });
 for(const [width,height] of [[1440,840],[1024,490],[390,755],[320,475]]){
  await app.evaluate(({BrowserWindow},args)=>BrowserWindow.getAllWindows()[0].setContentSize(...args),[width,height]);
  await page.waitForFunction(([w,h])=>Math.abs(innerWidth-w)<3&&Math.abs(innerHeight-h)<3,[width,height]);
  const checkFrame=data=>{
   assert.deepEqual([data.x,data.y],["clip","clip"]);
   assert(data.outerW<=1&&data.outerH<=1,JSON.stringify(data));
   assert(data.top>=0&&data.bottom<=data.h&&data.left>=0&&data.right<=data.w,JSON.stringify(data));
   assert(data.draftLeft>data.left&&data.draftRight<data.right&&data.toolsBottom<=data.bottom,JSON.stringify(data));
  };
  await draft.fill("");await draft.focus();
  const empty=await layout();checkFrame(empty);assert(empty.draftH<=1&&empty.draftW<=1,JSON.stringify(empty));
  if(width===1440){
   const thumb=page.locator(".pa-rail-glass-thumb:not([hidden])");await thumb.waitFor();
   assert.deepEqual(await thumb.evaluate(el=>{const s=getComputedStyle(el),t=getComputedStyle(el.querySelector(".rubber-segment__thumb"));return [s.overflowX,s.borderTopLeftRadius,t.boxShadow];}),["clip","9px","none"]);
   await page.locator("#local-tab").focus();
   assert(await page.locator("#local-tab").evaluate(el=>document.activeElement===el));
   await page.screenshot({path:".artifacts/workspace-composer-empty-glass.png",animations:"disabled",scale:"css"});
  }
  await draft.fill(Array.from({length:72},(_,i)=>"Fixture line "+i+" "+(i===0?"longidentifier".repeat(90):"input text")).join("\n"));
  const long=await layout();checkFrame(long);assert(long.draftH>20&&long.draftW<=1&&long.draftY==="auto",JSON.stringify(long));
  await draft.evaluate(el=>{el.setSelectionRange(0,0);el.scrollTop=0});
  await draft.press("Control+End");assert(await draft.evaluate(el=>el.scrollTop>20&&el.selectionStart===el.value.length));
  if(width===320)assert(await page.locator("#composer-model-name").evaluate(el=>el.clientWidth>=16),"model name stays visible in the narrow toolbar");
  if(width===320)await page.screenshot({path:".artifacts/workspace-composer-long-320-glass.png",animations:"disabled",scale:"css"});
  await draft.fill("");checkFrame(await layout());
 }
 console.log("PASS actual Windows Electron: no outer composer scrollbars, long drafts retain vertical scroll, rounded rail thumb/focus at 1440/1024-short/390/320-short.");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
