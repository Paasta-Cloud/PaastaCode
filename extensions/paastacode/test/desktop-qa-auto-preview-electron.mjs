import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,rm,realpath,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join,resolve} from "node:path";
import {createServer} from "node:http";
import assert from "node:assert/strict";
import {createManagedProjectPreview} from "../src/managed-project-preview.mjs";
const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-qa-auto-preview-")));
const profile=join(root,"profile"),workspace=join(root,"workspace"),home=join(root,"state");
for(const dir of [profile,workspace,home])await mkdir(dir);
let blocked=0;const sameOrigin=[];
const remote=createServer((_req,res)=>{blocked++;res.end("must not reach");});
await new Promise(r=>remote.listen(0,"127.0.0.1",r));
const fixture=createServer((req,res)=>{
 sameOrigin.push(req.url);
 if(req.url==="/redirect"){res.writeHead(302,{Location:"/unapproved"}).end();return;}
 res.writeHead(200,{"Content-Type":"text/html"}).end('<title>QA synthetic local tab</title><h1>Fixture</h1><img src="http://127.0.0.1:'+remote.address().port+'/unexpected">');
});
await new Promise(r=>fixture.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+fixture.address().port,preview=origin+"/preview";
let app,workbench;
const manager=createManagedProjectPreview();
try{
 const dist=join(workspace,"web","dist");await mkdir(join(dist,"assets"),{recursive:true});
 await writeFile(join(dist,"index.html"),'<title>Static QA fixture</title><h1>Built fixture</h1><script defer src="./assets/preview.js"></script>');
 await writeFile(join(dist,"assets","preview.js"),'document.title="Managed build asset loaded"');
 const managed=await manager.prepare({workspace,sessionId:"ses_nativeFixture",scopeCurrent:()=>true,approve:async()=>true});
 assert.equal(managed.code,"project-preview-ready");
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".",`--user-data-dir=${profile}`,`--workspace=${workspace}`],env:{...process.env,PAASTACODE_HOME:home}});
 for(let i=0;i<100&&!workbench;i++){workbench=app.windows().find(w=>w.url().startsWith("http://127.0.0.1:"));if(!workbench)await new Promise(r=>setTimeout(r,100));}
 assert.ok(workbench);
 const results=await app.evaluate(async({BrowserWindow},{modulePath,preview,managedUrl})=>{
   const browser=process.mainModule.require(modulePath);
   const parent=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith("http://127.0.0.1:"));
   const kit=browser.createWorkspaceBrowser(parent,{protectedOrigins:()=>[new URL(parent.webContents.getURL()).origin],emit:()=>{}});
   kit.action("bounds",{x:10,y:30,width:320,height:240});kit.action("show");
   const internal=new URL(parent.webContents.getURL()).origin+"/";
   const blocks=[internal,"https://example.invalid:4343/test",preview+"?token=test",preview.replace("/preview","/x/../preview")].map(x=>kit.openQaPreview(x));
   const first=kit.openQaPreview(preview),ready=await kit.waitForReveal(first,{reviewPage:preview});
   const frozen=kit.reviewSnapshot();
   const same=kit.openQaPreview(preview);
   const redirectUrl=new URL("/redirect",preview).href;
   const redirect=kit.openQaPreview(redirectUrl);
   const redirReady=await kit.waitForReveal(redirect,{reviewPage:redirectUrl});
   const managedTab=kit.openQaPreview(managedUrl),managedReady=await kit.waitForReveal(managedTab,{reviewPage:managedUrl});
   const managedTitle=kit.action("state").title;
   const answer={first,ready,frozen,same,redirect,redirReady,blocks,managedReady,managedTitle};
   kit.action("close");return answer;
 },{modulePath:resolve("desktop/workspace-browser.cjs"),preview,managedUrl:managed.url});
 assert.ok(results.first);
 assert.equal(results.ready,true);
 assert.equal(results.frozen.url,preview);
 assert.equal(results.same,results.first);
 assert.equal(results.redirReady,false);
 assert.deepEqual(results.blocks,[null,null,null,null]);
 assert.equal(results.managedReady,true);assert.equal(results.managedTitle,"Managed build asset loaded");
 assert.equal(blocked,0);assert.ok(sameOrigin.includes("/preview"));assert.ok(sameOrigin.includes("/redirect"));assert.ok(!sameOrigin.includes("/unapproved"));
 console.log("Windows native QA auto-open: exact localhost URL loads from a blank browser; reuses only the exact existing tab; off-origin requests and unapproved redirects are blocked.");
}finally{
 manager.close();
 if(workbench)await workbench.evaluate(async()=>{const cap=sessionStorage.getItem("paastacode-cap");if(cap)await fetch("/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+cap}}).catch(()=>{});}).catch(()=>{});
 if(app)await Promise.race([app.close().catch(()=>{}),new Promise(r=>setTimeout(r,4000))]);
 for(const server of [fixture,remote]){server.closeAllConnections();await new Promise(r=>server.close(r));}
 if(await realpath(root).catch(()=>null)===root&&dirname(root)===base)await rm(root,{recursive:true,force:true}).catch(()=>{});
}
