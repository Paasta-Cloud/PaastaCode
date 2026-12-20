import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,readFile,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import assert from "node:assert/strict";
const root=await mkdtemp(join(tmpdir(),"paasta-recent-"));
const workspace=await realpath(root),home=join(root,"state"),profile=join(root,"profile");
await mkdir(home);
await mkdir(profile);
await mkdir(join(workspace,"fixture-folder"));
await writeFile(join(workspace,"fixture-folder","child.txt"),"Nested synthetic content");
await writeFile(join(workspace,"recent-a.txt"),"A example");
await writeFile(join(workspace,"recent-b.txt"),"B example");
await writeFile(join(workspace,"not-opened.txt"),"Do not show automatically");
await writeFile(join(workspace,".env.example"),"EXAMPLE=dummy");
const env={...process.env,PAASTACODE_HOME:home};delete env.PAASTACODE_DESKTOP_SMOKE;
let app,window;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(condition,context){
 for(let trial=0;trial<100;trial++){if(await condition().catch(()=>false))return;await sleep(100);}
 throw Error("Timed out: "+context);
}
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".", "--user-data-dir="+profile,"--workspace="+workspace],env});
 await wait(async()=>Boolean(window=app.windows().find(w=>w.url().startsWith("http://127.0.0.1:"))),"native window");
 window.setDefaultTimeout(10000);
 await window.locator("#first-launch-skip").click();
 const list=()=>window.evaluate(()=>window.paastacodeDesktop.workspaceRecent());
 assert.deepEqual(await list(),{recent:[]});
 await window.locator("#desktop-workspace-open").click();
 await window.locator("#desk-files").click();
 const desk=code=>app.evaluate(({BrowserWindow},source)=>{
   const view=BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
   return view?.webContents.executeJavaScript(source);
 },code);
 async function open(path,value){
   await wait(()=>desk("[...document.querySelectorAll('#tree button')].some(btn=>btn.textContent.trim()==="+JSON.stringify(path)+")"),path+" row");
   await desk("[...document.querySelectorAll('#tree button')].find(btn=>btn.textContent.trim()==="+JSON.stringify(path)+")?.click()");
   await wait(()=>desk("document.querySelector('.cm-content')?.textContent.includes("+JSON.stringify(value)+")"),path+" data");
 }
 await wait(()=>desk("!!document.querySelector('#tree .pc-desk-original-tree')"),"original Farsify workspace tree");
 assert.equal(await desk("getComputedStyle(document.querySelector('#tree .pc-desk-tree-host')).direction"),"ltr");
 await desk("document.querySelector('#tree button[title=fixture-folder]').click()");
 await wait(()=>desk("[...document.querySelectorAll('#tree button')].some(b=>b.title==='fixture-folder/child.txt')"),"folder opens from row");
 await desk("document.querySelector('#up').click()");
 await wait(()=>desk("[...document.querySelectorAll('#tree button')].some(b=>b.title==='recent-a.txt')"),"up returns to project tree");
 await open("recent-a.txt","A example");
 await open(".env.example","EXAMPLE=dummy");
 assert.deepEqual(await list(),{recent:["recent-a.txt"]});
 await open("recent-b.txt","B example");
 await window.evaluate(()=>window.paastacodeDesktop.layout({x:0,y:0,width:500,height:600,recentPath:"not-opened.txt"},"recent"));
 await sleep(300);
 assert.equal(await desk("document.getElementById('filename').textContent"),"recent-b.txt");
 await app.evaluate(async({BrowserWindow})=>{
   const view=BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
   await view.webContents.executeJavaScript("document.querySelector('.cm-content').focus()");
   await view.webContents.insertText("unsaved ");
 });
 await wait(()=>desk("document.querySelector('.cm-content')?.textContent.includes('unsaved')"),"dirty editor");
 await window.locator("#desk-start").click();
 assert.deepEqual(await list(),{recent:["recent-b.txt","recent-a.txt"]});
 if(process.env.PAASTACODE_WORKSPACE_SHOTS==="1"){
   await window.getByRole("button",{name:/recent-a\.txt/}).waitFor();
   await window.locator(".workspace-kit-home").screenshot({path:".artifacts/workspace-overview-recent.png",animations:"disabled"});
 }
 const reopen=async()=>{
   if(process.env.PAASTACODE_WORKSPACE_RECENT_NATIVE==="1")
     await window.evaluate(()=>window.paastacodeDesktop.layout({x:0,y:0,width:500,height:600,recentPath:"recent-a.txt"},"recent"));
   else
     await window.getByRole("button",{name:/recent-a\.txt/}).click();
 };
 await reopen();
 let question;
 await wait(async()=>Boolean(question=app.windows().find(w=>w.url().endsWith("/question.html"))),"native dirty confirmation before switch");
 await question.getByRole("button",{name:"انصراف",exact:true}).click();
 assert.equal(await desk("document.getElementById('filename').textContent.replace(/^● /,'')"),"recent-b.txt");
 assert.match(await desk("document.querySelector('.cm-content').textContent"),/unsaved/);
 if(process.env.PAASTACODE_WORKSPACE_RECENT_NATIVE!=="1")await window.locator("#desk-start").click();
 await reopen();
 await wait(async()=>Boolean(question=app.windows().find(w=>w.url().endsWith("/question.html"))),"native second confirmation");
 await question.getByRole("button",{name:"کنار گذاشتن",exact:true}).click();
 await wait(()=>desk("document.querySelector('.cm-content')?.textContent.includes('A example')"),"real editor reopens file from overview");
 assert.equal(await readFile(join(workspace,"recent-b.txt"),"utf8"),"B example");
 assert.deepEqual(await list(),{recent:["recent-a.txt","recent-b.txt"]});
 console.log("Actual Electron workspace recent: real opens, private/unknown excludes, validated one-click reopen.");
}finally{
 if(window)await window.evaluate(async()=>{const cap=sessionStorage.getItem("paastacode-cap");if(cap)await fetch("/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+cap}}).catch(()=>{});}).catch(()=>{});
 if(app)await Promise.race([app.close(),sleep(4000)]);
 await rm(root,{recursive:true,force:true}).catch(()=>{});
}
