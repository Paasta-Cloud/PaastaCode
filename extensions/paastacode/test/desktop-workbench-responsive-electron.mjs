import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-dock-responsive-")));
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



 const within=(a,b)=>a.x+a.width<=b.x+2||b.x+b.width<=a.x+2||a.y+a.height<=b.y+2||b.y+b.height<=a.y+2;
 const wait=async(fn,label)=>{
  for(let i=0;i<120;i++){try{const x=await fn();if(x)return x;}catch{}await new Promise(r=>setTimeout(r,80));}
  throw Error("Failed: "+label);
 };
 const long="long_build_artifact_abcdef_".repeat(7)+"ui.txt";
 await writeFile(join(workspace,long),"fixture text");
 const box=el=>el.getBoundingClientRect().toJSON();
 const width=async w=>{
  await app.evaluate(({BrowserWindow},n)=>BrowserWindow.getAllWindows()[0].setContentSize(n,760),w);
  await page.waitForFunction(n=>Math.abs(innerWidth-n)<3,w);
 };
 const native=async(source)=>app.evaluate(({BrowserWindow},input)=>{
  const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
  return view?.webContents.executeJavaScript(input);
 },source);
 const tab=id=>page.evaluate(id=>document.getElementById(id)?.click(),id);
 await page.locator("#desktop-workspace-open").waitFor();
 await page.locator("#prompt").waitFor();
 const prompt=page.locator("#prompt");
 await prompt.fill("این پیش‌نویس باید باقی بماند");
 await tab("desktop-workspace-open");await tab("desk-files");
 await wait(()=>native("Boolean(document.querySelector('#tree button[data-desk-row]'))"),"native file tree");
 for(const w of [1200,820,390,320]){
  await width(w);
  const info=await wait(async()=>{const p=await native("(()=>{const el=s=>document.querySelector(s), b=e=>e.getBoundingClientRect().toJSON(), head=el('aside .files-heading'),path=el('#path');return {viewport:innerWidth,head:b(head),path:b(path),file:el('#find')?b(el('#find')):null,up:b(el('#up')),actions:[...el('.files-actions').children].map(b),overflow:head.scrollWidth>head.clientWidth,tree:b(el('#tree')),elided:[...el('#tree').querySelectorAll('button .truncate,button bdi')].some(s=>s.scrollWidth>s.clientWidth),toolbar:b(el('#editor-toolbar')),editor:b(el('#content'))}})()");return p?.viewport>0&&p.tree.height>2&&p;},'file layout at '+w);
  assert(!info.overflow&&info.file.bottom<=info.path.top+1&&info.up.bottom<=info.path.bottom+1,JSON.stringify({w,...info}));
  assert(info.actions.every(r=>r.x>=info.head.x&&r.right<=info.head.right+1&&r.height>22),JSON.stringify({w,...info}));
  assert(info.toolbar.height>20&&info.editor.height>0,JSON.stringify({w,...info}));
  assert(info.elided,"long file uses ellipsis at "+w);
 }
 await native("document.querySelector('#tree button[data-desk-row]').click()");
 await wait(()=>native("Boolean(document.querySelector('.cm-editor'))"),"selecting long native file opens editor");
 await tab("desk-terminal");
 await wait(()=>native("document.querySelectorAll('#terminal-layout [role=radio]').length===2"),"native terminal layout options");
 for(const w of [1200,820,390,320]){
  await width(w);
  const t=await native("(()=>{const bar=document.querySelector('#consoleBar'), terminal=document.querySelector('#terminal'), b=e=>e.getBoundingClientRect().toJSON();const options=[...bar.querySelectorAll('#terminal-layout button')];return {bar:b(bar),cont:b(terminal),option:options.map(b),copy:options.map(x=>[x.textContent.trim(),x.scrollWidth,x.clientWidth]),overflow:bar.scrollWidth>bar.clientWidth,stop:b(bar.querySelector('#stop'))};})()");
  assert(t.cont.height>40&&!t.overflow&&t.stop.width>=26,JSON.stringify({w,...t}));
  assert(t.copy.length===2&&t.copy.every(([label,sc,cl])=>label.length>2&&sc<=cl+1),JSON.stringify({w,...t}));
  assert(t.option.every(r=>r.width>=53&&r.x>=t.bar.x&&r.right<=t.bar.right+1&&r.bottom<=t.bar.bottom+1),JSON.stringify({w,...t}));
 }
 await native("document.querySelector('#terminal-layout [aria-label=\"تمام پنل\"]').click()");
 await wait(()=>native("document.body.classList.contains('shell-focus')"),"native keyboard/click terminal layout toggle");
 const readPanes=()=>page.evaluate(()=>{
  const rect=e=>e.getBoundingClientRect().toJSON(), chat=document.getElementById("workspace-chat"), slot=document.querySelector("#desk-slot");
  return {chat:rect(chat),slot:rect(slot),show:getComputedStyle(chat).visibility,button:getComputedStyle(document.getElementById("desk-chat")).display};
 });
 for(const w of [1360,820,390,320]){
  await width(w);
  await tab("desk-expand");await page.waitForFunction(()=>document.body.classList.contains("dock-expanded"));
  assert.equal((await readPanes()).show,"hidden");
  await tab("desk-chat");
  const shown=await readPanes();
  assert.equal(shown.show,"visible");
  assert(shown.chat.width>=280&&shown.chat.height>=220&&within(shown.chat,shown.slot),JSON.stringify({w,...shown}));
  assert.equal(await prompt.inputValue(),"این پیش‌نویس باید باقی بماند");
  const desk=await app.evaluate(({BrowserWindow})=>{
   const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
   return view?.getBounds();
  });
  assert(desk&&desk.width>280&&within(desk,shown.chat),JSON.stringify({w,desk,...shown}));
  await tab("desk-chat");assert.equal((await readPanes()).show,"hidden");
  await tab("desk-expand");assert.equal((await readPanes()).show,"visible");
 }
 await width(1360);
 const preview=await import("node:http").then(({createServer})=>createServer((req,res)=>{res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>Local test</title><p>Local workspace browser fixture</p>");}));
 await new Promise(r=>preview.listen(0,"127.0.0.1",r));
 try{
  const url="http://127.0.0.1:"+preview.address().port+"/fixture";
  await tab("desk-browser");
  const address=page.locator(".workspace-browser-address input, .workspace-browser-tools>input").first();
  await address.fill(url);await address.press("Enter");
  const browserBounds=()=>app.evaluate(({BrowserWindow},address)=>{
   const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(v=>v.webContents?.getURL()===address&&v.visible===true||v.webContents?.getURL()===address&&v.getBounds().width>0);
   return view?.getBounds();
  },url);
  await wait(async()=>{const r=await browserBounds();return r&&r.width>0},"separate native browser view");
  await tab("desk-expand");await tab("desk-chat");
  const chat=(await readPanes()).chat;
  await wait(async()=>{const r=await browserBounds();return r&&r.width>250&&within(r,chat);},"native browser does not cover live chat");
  assert.equal(await prompt.inputValue(),"این پیش‌نویس باید باقی بماند");
 }finally{preview.closeAllConnections();await new Promise(r=>preview.close(r));}
 console.log("PASS actual Electron native tree toolbar, editor, terminal, same draft in expanded pane and native browser does not overlap (320/390/820/1200/1360)");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-dock-responsive-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
