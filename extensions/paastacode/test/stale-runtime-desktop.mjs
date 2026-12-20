import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
import {_electron as electron} from "playwright";

const work=resolve(".artifacts/runtime-reconnect-"+process.pid);
const workspace=join(work,"project"),home=join(work,"home");
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=home;
const {startServer}=await import("../src/server.mjs");
const {stateHome,writePrivate}=await import("../src/account.mjs");
const {workspaceKey}=await import("../src/runtime.mjs");
const {runtimeRevision}=await import("../src/runtime-revision.mjs");
const {stopWorkspace}=await import("../src/workspace-service.mjs");
let busy=true,calls=[],closed=false;
let notifyClosed;const oldClosed=new Promise(r=>notifyClosed=r);
const old=await startServer({workspace,account:{credentials:null},runtime:{
  url:"http://127.0.0.1:1",async stop(){},async call(path){
    if(path==="/session/status")return busy?{ses_Test:{type:"busy"}}:{};
    if(path==="/permission"||path==="/question")return [];
    throw Error("Unexpected native request in fixture");
  }
},daemon:true,onClosed:()=>{closed=true;notifyClosed();}});
const legacy=createServer(async(req,res)=>{
  try{
    if(req.url.startsWith("/api/")){
      if(req.headers.authorization!=="Bearer "+old.capability){res.writeHead(401).end("{}");return;}
      calls.push(req.url);
    }
    if(req.url==="/api/runtime"){
      res.writeHead(200,{"content-type":"application/json"});
      res.end(JSON.stringify({version:"0.2.0-beta.26",revision:"0".repeat(64),auraCanary:false}));
      return;
    }
    const body=[];for await(const chunk of req)body.push(chunk);
    const upstream=await fetch(old.url+req.url,{method:req.method,headers:{
      ...(req.headers.authorization?{authorization:req.headers.authorization}:{}),
      ...(req.headers["x-paastacode-update"]?{"x-paastacode-update":req.headers["x-paastacode-update"]}:{}),
      ...(req.headers["content-type"]?{"content-type":req.headers["content-type"]}:{}),
    },...(body.length?{body:Buffer.concat(body)}:{})});
    const bytes=Buffer.from(await upstream.arrayBuffer());
    if(req.url==="/api/shutdown"&&upstream.ok)await oldClosed;
    res.writeHead(upstream.status,Object.fromEntries(upstream.headers));
    res.end(bytes);
  }catch{res.writeHead(503).end("{}");}
});
await new Promise(r=>legacy.listen(0,"127.0.0.1",r));
const oldOrigin="http://127.0.0.1:"+legacy.address().port;
await writePrivate(join(stateHome,"workspace-"+workspaceKey(workspace)+".json"),{url:oldOrigin,workspace,capability:old.capability,hosted:false,
 runtimeRoot:fileURLToPath(new URL("../",import.meta.url)),version:"0.2.0-beta.26",daemon:false});
let desktop;
try{
 desktop=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
   timeout:24000,args:[".","--workspace="+workspace,"--user-data-dir="+join(work,"profile")],
   env:{...process.env,PAASTACODE_HOME:home,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;
 for(let i=0;i<150&&!page;i++){
  page=desktop.windows().find(p=>p.url().startsWith(oldOrigin));
  if(!page)await new Promise(r=>setTimeout(r,140));
 }
 assert(page);page.setDefaultTimeout(18000);
 const banner=page.locator("#runtime-upgrade-notice");
 await banner.waitFor({state:"attached"});
 const skip=page.locator("#first-launch-skip");if(await skip.isVisible())await skip.click();
 const replace=banner.getByRole("button",{name:"به‌روزرسانی اجرای پروژه"});
 await replace.click();
 await banner.getByText(/بیکاری آن تأیید نشد/).waitFor();
 assert.equal(closed,false);assert.equal(calls.filter(x=>x==="/api/shutdown").length,0);
 await page.evaluate(()=>document.getElementById("prompt").value="look after this draft");
 await replace.click();
 await banner.getByText(/پیش‌نویس یا پیوست باز است/).waitFor();
 assert.equal(closed,false);assert.equal(calls.filter(x=>x==="/api/shutdown").length,0);
 await page.evaluate(()=>document.getElementById("prompt").value="");
 busy=false;
 await replace.click();
 await page.waitForURL(u=>u.origin!==oldOrigin&&u.origin.startsWith("http://127.0.0.1:"));
 assert(closed);assert.equal(calls.filter(x=>x==="/api/shutdown").length,1);
 assert.equal(await page.locator("#runtime-upgrade-notice").count(),0);
 // The browser removes the hash as it loads, so verify revision through the private record.
 const {connectWorkspace}=await import("../src/workspace-service.mjs");
 const fresh=await connectWorkspace({workspace});
 assert.equal(fresh.url,new URL(page.url()).origin);assert.equal(fresh.revision,await runtimeRevision());assert.equal(fresh.outdated,false);
 console.log("Native Windows launcher: busy and draft protected, idle old daemon exchanged in one click.");
}finally{
 await Promise.race([desktop?.close(),new Promise(r=>setTimeout(r,3000))]);
 if(!closed)await old.close().catch(()=>{});
 else await stopWorkspace(workspace).catch(()=>{});
 legacy.closeAllConnections();await new Promise(r=>legacy.close(r));
}
