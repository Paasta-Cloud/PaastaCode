import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-context-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
await mkdir(join(workspace,"fixtureFolder"));
await writeFile(join(workspace,"alpha.txt"),"alpha native file");
await writeFile(join(workspace,"beta.txt"),"beta native file");
await writeFile(join(workspace,"code.ts"),'// fixture note\nconst greeting: string = "hello";\nconst count = 42;');
await writeFile(join(workspace,".gitignore"),"# Ignore note\n*.session\n!important.session\n.venv/");
await writeFile(join(workspace,"config.json"),'{"number":42,"ready":true}');
await writeFile(join(workspace,"pixel.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==","base64"));
await writeFile(join(workspace,"movie.webm"),Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIvEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggE0TbuMU6uEHFO7a1OsggIZ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjMuMTYuMTAwV0GNTGF2ZjYzLjE2LjEwMESJiEBeAAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYjoeSq+i+hYM5yBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAJiWgDgkLCBELqBEJqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNnQIBzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYzLjE2LjEwMHNz2mPAi2PFiOh5Kr6L6FgzZ8ilRaOHRU5DT0RFUkSHmExhdmM2My4yNC4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuMTIwMDAwMDAwAB9DtnXa54EAo6uBAACAgkmDQgAA8AD2ADgkHBhKAAAwYAAAEL///BCx/////yKs///+f8AAo5OBACgAhgBAkpwAUAAAAyAAAEJAo5OBAFAAhgBAkpwATuAAAyAAAEJAHFO7a5G7j7OBALeK94EB8YIBuvCBAw==","base64"));
await writeFile(join(workspace,"mislabelled.png"),"This is not a PNG image.");
await writeFile(join(workspace,"unsupported.bin"),Buffer.from([255,0,9,3]));

await writeFile(join(workspace,"fixtureFolder","nested.txt"),"nested native file");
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
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);});
 const run=code=>app.evaluate(({BrowserWindow},code)=>{
  const panel=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
  return panel?panel.webContents.executeJavaScript(code):null;
 },code);
 async function wait(code,label=code){
  for(let tries=0;tries<70;tries++){if(await run(code).catch(()=>false))return;await new Promise(r=>setTimeout(r,100));}
  const detail=await run('JSON.stringify({cwd:document.querySelector("#cwd")?.textContent,note:document.querySelector("#notice")?.textContent,files:Array.from(document.querySelectorAll("#tree button")).map(b=>[b.title,b.dataset.deskRow,b.closest("[data-value]")?.dataset.value])})').catch(()=>null);
  throw Error("Native component check: "+label+" "+detail);
 }
 async function screen(name){
  await new Promise(resolve=>setTimeout(resolve,300));
  const shot=await app.evaluate(async({BrowserWindow})=>{
   const panel=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
   return (await panel.webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64");
  });
  if(shot)await writeFile(resolve(".artifacts/"+name+".png"),Buffer.from(shot,"base64"));
 }
 const findFile=(name)=>'Array.from(document.querySelectorAll("#tree button")).find(b=>b.title==='+JSON.stringify(name)+')';
 await page.locator("#desktop-workspace-open").click();
 await page.locator("#desk-files").click();
 await wait("!!document.querySelector('#tree .pc-desk-original-tree')","actual FileTree");
 await run(findFile("fixtureFolder")+".click()");
 await wait("!!"+findFile("fixtureFolder/nested.txt"),"folder opens native directory");
 await run(findFile("fixtureFolder/nested.txt")+".click()");
 await wait("document.querySelector('.cm-content')?.textContent==='nested native file'","FileTree original file callback");
 await run("document.getElementById('up').click()");
 await wait("!!"+findFile("alpha.txt"),"up to root");
 await run(findFile("alpha.txt")+".click()");
 await wait("document.querySelector('.cm-content')?.textContent==='alpha native file'","open alpha");
 await run(findFile("beta.txt")+".click()");
 await wait("document.querySelector('.cm-content')?.textContent==='beta native file'","open beta");
 await wait("document.querySelector('#recent-files-farsify[data-farsify=rubber-segment] button[aria-current=true]')?.title==='beta.txt'","actual RubberSegment editor tabs");
 await run("document.querySelector('#recent-files-farsify button[title=\"alpha.txt\"]').click()");
 await wait("document.querySelector('.cm-content')?.textContent==='alpha native file'","editor tab opens actual file");
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(390,760));
 await wait("document.body.scrollWidth<=innerWidth+1&&getComputedStyle(document.getElementById('content')).direction==='ltr'","narrow native file/editor");
 await screen("workspace-native-farsify-files");
 await run(findFile("code.ts")+".click()");
 await wait(`document.querySelector("#language").textContent==="TypeScript"&&[
  [".pc-code-comment","fixture note"],[".pc-code-keyword","const"],[".pc-code-string","hello"],[".pc-code-literal","42"]
 ].every(([selector,text])=>[...document.querySelectorAll(selector)].some(x=>x.textContent.includes(text)))`,"TypeScript semantic syntax highlighting");
 const treeVisuals=await run(`(()=>{const row=document.querySelector('#tree button[aria-current=true]'),dir=document.querySelector('#tree button.dir svg');
 return {radius:getComputedStyle(row).borderRadius,folder:getComputedStyle(dir).fill,active:getComputedStyle(row).boxShadow};
 })()`);
 assert.equal(treeVisuals.radius,"9px");assert.equal(treeVisuals.folder,"none");assert.equal(treeVisuals.active,"none");
 await screen("workspace-native-editor-highlight");
 await run(findFile("config.json")+".click()");
 await wait(`document.querySelector("#language").textContent==="JSON"&&[...document.querySelectorAll(".pc-code-literal")].some(x=>x.textContent==="true")`,"JSON semantic syntax highlighting");

 await run(findFile(".gitignore")+".click()");
 await wait(`document.querySelector("#language").textContent==="Ignore patterns"&&
   [...document.querySelectorAll(".pc-code-comment")].some(x=>x.textContent==="# Ignore note")&&
   [...document.querySelectorAll(".pc-code-punctuation")].some(x=>x.textContent==="*")&&
   [...document.querySelectorAll(".pc-code-keyword")].some(x=>x.textContent==="!")`,"actual ignore patterns syntax highlighting");


 const priorEditor=await run("document.querySelector('.cm-content').textContent");
 const mediaTestFile=async name=>{
   await wait("!!"+findFile(name));
   await run(findFile(name)+".click()");
 };
 await mediaTestFile("pixel.png");
 await wait("document.querySelector('#media-preview').open&&document.querySelector('#preview-media img')?.naturalWidth===1","actual PNG preview");
 assert(await run(`(()=>{const t=document.querySelector("#treeTitle");return t.scrollWidth<=t.clientWidth+1&&t.getBoundingClientRect().width>0})()`));
 await run("document.querySelector('#preview-close').click()");
 await wait("!document.querySelector('#media-preview').open&&!document.querySelector('#preview-media img')","close and release image");
 await mediaTestFile("movie.webm");
 await wait("document.querySelector('#media-preview').open&&document.querySelector('#preview-media video')?.videoWidth===16","actual WebM preview");
 await app.evaluate(({BrowserWindow})=>{
  const panel=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
  panel.webContents.send("desk:action","hide-preview");
 });
 await wait("!document.querySelector('#media-preview').open&&!document.querySelector('#preview-media video')","release local video on pane switch");
 for(const bad of ["mislabelled.png","unsupported.bin"]){
   await mediaTestFile(bad);
   await wait("!document.querySelector('#notice').hidden&&document.querySelector('#notice-text').textContent.length>0","readable warning for "+bad);
   assert.equal(await run("document.querySelector('#notice-text').textContent.includes('Error invoking remote method')"),false);
   await run("document.querySelector('#notice-dismiss').click()");
   assert(await run("document.querySelector('#notice').hidden"));
 }
 assert.equal(await run("document.querySelector('.cm-content').textContent"),priorEditor);
 await page.locator("#desk-terminal").click();
 await wait("!!document.querySelector('.xterm')&&!!document.querySelector('#terminal-layout[data-farsify=rubber-segment] button[role=radio]')","actual RubberSegment terminal");
 assert(await run("getComputedStyle(document.querySelector('#terminal')).direction==='ltr'"));
 await app.evaluate(({BrowserWindow})=>{
  const panel=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
  panel.webContents.send("desk:output","\r\n\x1b[31mPAASTA_ANSI_RED\x1b[0m \x1b[92mPAASTA_ANSI_GREEN\x1b[0m\r\n");
 });
 await wait(`[...document.querySelectorAll(".xterm-rows span")].some(e=>e.textContent.includes("PAASTA_ANSI_RED")&&getComputedStyle(e).color==="rgb(242, 137, 147)")&&[...document.querySelectorAll(".xterm-rows span")].some(e=>e.textContent.includes("PAASTA_ANSI_GREEN")&&getComputedStyle(e).color==="rgb(187, 239, 181)")`,"actual ANSI red and bright green");

 await run("document.querySelector('#terminal-layout button').click()");
 await wait("!document.body.classList.contains('shell-focus')&&!document.querySelector('#terminal').hidden","select split terminal");
 await run("document.querySelectorAll('#terminal-layout button')[1].click()");
 await wait("document.body.classList.contains('shell-focus')&&!document.querySelector('#terminal').hidden&&getComputedStyle(document.querySelector('#recent-files')).display==='none'","select full terminal");
 await screen("workspace-native-farsify-terminal");
 await run("document.querySelector('#stop').click()");
 await wait("document.querySelector('#terminal').hidden","stop test shell without sending any command");
 await page.evaluate(async()=>{(await import("/locale.js")).setLocale("en");});
 await wait('document.documentElement.lang==="en"&&document.querySelector("#file").getAttribute("aria-label")==="New file"&&document.querySelector("body > aside").dir==="ltr"',"English native file manager");
 assert(await run("document.querySelector('.cm-content').textContent=== "+JSON.stringify(priorEditor)));
 await page.evaluate(async()=>{(await import("/locale.js")).setLocale("fa");});
 await wait('document.documentElement.lang==="fa"&&document.querySelector("#file").getAttribute("aria-label")==="فایل جدید"',"Persian native file manager restoration");
 console.log("PASS actual Windows native FileTree, file selection, Farsify editor and terminal layout, syntax colors, ANSI palette, narrow fit, local media preview and dismissible warnings, LTR editor/terminal");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
