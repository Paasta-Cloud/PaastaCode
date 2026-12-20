// Real local Electron, V2 broker, static preview lease and WebContentsView.
// Only the test process's OS show/focus methods are suppressed. No paid calls.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import {_electron as electron} from "playwright";

const temp=await realpath(tmpdir());
const root=await realpath(await mkdtemp(join(temp,"paasta-native-preview-fixture-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"project");
const html="<!doctype html><meta charset=utf-8><title>Managed QA fixture</title><h1>Known local preview</h1><button type=button>Local only</button>";
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let providerCalls=0,app;
const mock=createServer((req,res)=>{
 if(req.method==="POST"&&req.url?.startsWith("/api/ai/"))providerCalls++;
 if(req.url!=="/api/paastacode/connection"){res.writeHead(404);res.end("{}");return;}
 res.setHeader("Content-Type","application/json");
 res.end(JSON.stringify({account:{id:"synthetic-preview",tenantId:"synthetic-preview",name:"QA only"},
   coding:{mode:"subscription",active:true},features:{},
   models:[{id:"synthetic",name:"Synthetic",input_toman_per_million:100,output_toman_per_million:200,
     supported_parameters:["tools"],context_length:4096,max_output_tokens:512}]}));
});
async function wait(check,label,ms=12000){
 const end=Date.now()+ms;while(Date.now()<end){const value=await check();if(value)return value;await pause(150);}
 throw Error("Did not observe "+label);
}
try{
 await mkdir(profile);await mkdir(home);await mkdir(join(workspace,"dist"),{recursive:true});
 await writeFile(join(workspace,"dist","index.html"),html);
 await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+mock.address().port;
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";process.env.PAASTACODE_CONSOLE=origin;
 const {writePrivate,readPrivate}=await import("../src/account.mjs");
 await writePrivate(join(home,"account.json"),{origin,token:"paasta_"+"s".repeat(43),aiKey:"paasta_ai_"+"s".repeat(43),dailyLimitToman:100});
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
   args:[".",`--user-data-dir=${profile}`,`--workspace=${workspace}`],
   env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 console.log("isolated Electron process launched");
 await app.evaluate(({BrowserWindow})=>{
   for(const action of ["show","showInactive","focus","restore"])BrowserWindow.prototype[action]=function(){};
 });
 const page=await wait(()=>app.windows().find(w=>/^http:\/\/127\.0\.0\.1:/.test(w.url())),"real local app renderer");
 await page.locator("#composer").waitFor({state:"attached"});
 const skip=page.locator("#first-launch-skip");if(await skip.isVisible())await skip.click();
 const {workspaceKey}=await import("../src/runtime.mjs");
 const conn=await readPrivate(join(home,"workspace-"+workspaceKey(workspace)+".json"));
 assert(conn,"fixture broker writes authenticated connection metadata");
 async function api(route,body,auth=true){
   const response=await fetch(conn.url+"/api/"+route,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",
     ...(auth?{Authorization:"Bearer "+conn.capability}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(22000)});
   return {status:response.status,data:await response.json()};
 }
 const state=await wait(async()=>{const r=await api("state");return r.data?.configured===true&&r.data},"connected synthetic account");
 console.log("native local V2 state configured");
 assert.equal(state.engineVersion,"2.6.6");
 assert.equal(state.features?.projectPreviewLifecycle,true);
 const session=(await api("sessions",{})).data.id, foreign=(await api("sessions",{})).data.id;
 assert.match(session,/^ses_/);assert.match(foreign,/^ses_/);
 const path="v2/qa-preview/lifecycle";
 const action=(operation,id=session)=>api(path,{id,action:operation,confirmed:true});
 assert.equal((await api(path,{id:session,action:"start",confirmed:true},false)).status,401);
 const notReady=await wait(async()=>{const r=await action("show");return r.status!==403&&r},"native browser poll handshake");
 assert.deepEqual(notReady,{status:409,data:{code:"project-preview-no-active"}});
 assert.equal((await api(path,{id:session,action:"start",confirmed:false})).status,400);
 assert.equal((await api(path,{id:session,action:"start",confirmed:true,target:"https://invalid.test"})).status,400);
 const inspect=()=>app.evaluate(async({BrowserWindow})=>{
   for(const window of BrowserWindow.getAllWindows())for(const view of window.contentView.children){
     const web=view.webContents;
     if(!web||web.isDestroyed()||!new URL(web.getURL()||"about:blank").pathname.startsWith("/__paasta_preview/"))continue;
     const tile=await web.executeJavaScript("document.querySelector('h1')?.textContent");
     if(tile)return {tile,url:web.getURL(),width:view.getBounds().width};
   }return null;
 });
 assert.deepEqual(await action("start"),{status:200,data:{code:"project-preview-started"}});
 console.log("managed native preview started");
 const first=await wait(inspect,"managed native view displaying known HTML");
 assert.equal(first.tile,"Known local preview");assert(first.width>0);
 assert.equal((await action("stop",foreign)).status,409);
 assert.equal((await action("restart","ses_unowned")).status,404);
 assert.deepEqual(await action("show"),{status:200,data:{code:"project-preview-shown"}});
 assert.equal((await inspect()).url,first.url);
 const metrics=await action("check");
 assert.equal(metrics.status,200);assert.equal(metrics.data.code,"preview-check-ok");
 assert(metrics.data.viewport?.width>0&&metrics.data.viewport?.height>0&&metrics.data.visibleControls>=1);
 assert(!JSON.stringify(metrics.data).includes("Known local preview"));
 assert.deepEqual(await action("restart"),{status:200,data:{code:"project-preview-restarted"}});
 const second=await wait(async()=>{const p=await inspect();return p&&p.url!==first.url&&p;},"new managed native preview generation");
 assert.equal(second.tile,first.tile);
 await assert.rejects(fetch(first.url,{signal:AbortSignal.timeout(2500)}));
 assert.deepEqual(await action("stop"),{status:200,data:{code:"project-preview-stopped"}});
 await wait(async()=>!await inspect(),"closed managed native preview");
 await assert.rejects(fetch(second.url,{signal:AbortSignal.timeout(2500)}));
 assert.deepEqual(await action("stop"),{status:409,data:{code:"project-preview-no-active"}});
 const recovered=await action("check");
 assert.equal(recovered.status,200);assert.equal(recovered.data.code,"preview-check-ok");assert.equal(recovered.data.attempts,3);
 assert.equal((await wait(inspect,"recovered native preview")).tile,first.tile);
 assert.deepEqual(await action("stop"),{status:200,data:{code:"project-preview-stopped"}});
 assert.equal(providerCalls,0);
 console.log("Windows native V2 lifecycle passed: trusted broker session, start/show, real rendered HTML and structural metrics, foreign and forged actions denied, restart/stop closed listeners, no model calls.");
}finally{
 if(app)await Promise.race([app.close().catch(()=>{}),pause(3500)]);
 const {stopWorkspace}=await import("../src/workspace-service.mjs");await stopWorkspace(workspace).catch(()=>{});
 mock.closeAllConnections();if(mock.listening)await new Promise(r=>mock.close(r));
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-native-preview-fixture-/);
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120});
}
