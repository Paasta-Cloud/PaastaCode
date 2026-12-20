import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-qa-consent-ui-")));
const profile=join(root,"profile"),workspace=join(root,"workspace"),home=join(root,"state");
for(const dir of [profile,workspace,home])await mkdir(dir);
let app,workbench;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".",`--user-data-dir=${profile}`,`--workspace=${workspace}`],env:{...process.env,PAASTACODE_HOME:home}});
 for(let i=0;i<100&&!workbench;i++){workbench=app.windows().find(w=>w.url().startsWith("http://127.0.0.1:"));if(!workbench)await new Promise(r=>setTimeout(r,100));}
 assert.ok(workbench);
 workbench.setDefaultTimeout(7500);
 const questionPath=resolve("desktop/question.cjs");
 async function open(ttl,remember=false){
   await app.evaluate(({BrowserWindow},{modulePath,ttl,remember})=>{
     const nativeQuestion=process.mainModule.require(modulePath).question;
     globalThis.fixtureConsentResult=null;
     const parent=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith("http://127.0.0.1:"));
     if(!parent)throw Error("No test workbench window");
     void nativeQuestion(parent,{title:"Local fixture",message:"QA consent fixture",detail:"One image; fake origin and reviewer",buttons:["Decline","Approve",...(remember?["Approve and remember"]:[])],cancelId:0,defaultId:0,kind:"qa-review",expiresAfterMs:ttl}).then(r=>globalThis.fixtureConsentResult=r);
   },{modulePath:questionPath,ttl,remember});
   const dialogs=app.windows();
   return dialogs.find(w=>w.url().endsWith("question.html"))??await app.waitForEvent("window",{predicate:w=>w!==workbench,timeout:6000});
 }
 const dialog=await open(12000);
 const confirm=dialog.getByRole("button",{name:"Approve"});
 await confirm.waitFor({timeout:6000});
 await confirm.evaluate(node=>node.click());
 assert.equal(await app.evaluate(()=>globalThis.fixtureConsentResult),null);
 await confirm.click();
 for(let i=0;i<20&&await app.evaluate(()=>globalThis.fixtureConsentResult===null);i++)await new Promise(r=>setTimeout(r,25));
 assert.deepEqual(await app.evaluate(()=>globalThis.fixtureConsentResult),{response:1});
 const remembered=await open(12000,true);
 const optIn=remembered.getByRole("button",{name:"Approve and remember"});
 await optIn.waitFor({timeout:6000});
 await optIn.evaluate(node=>node.click());
 assert.equal(await app.evaluate(()=>globalThis.fixtureConsentResult),null);
 await optIn.click();
 for(let i=0;i<20&&await app.evaluate(()=>globalThis.fixtureConsentResult===null);i++)await new Promise(r=>setTimeout(r,25));
 assert.deepEqual(await app.evaluate(()=>globalThis.fixtureConsentResult),{response:2});
 const timeout=await open(1100);
 await timeout.getByRole("button",{name:"Decline"}).waitFor({timeout:6000});
 for(let i=0;i<70&&await app.evaluate(()=>globalThis.fixtureConsentResult===null);i++)await new Promise(r=>setTimeout(r,25));
 assert.deepEqual(await app.evaluate(()=>globalThis.fixtureConsentResult),{response:0,expired:true});
 console.log("Windows native QA consent: scripted click ignored, trusted click approved, timeout auto-dismissed.");
}finally{
 if(workbench)await workbench.evaluate(async()=>{const cap=sessionStorage.getItem("paastacode-cap");if(cap)await fetch("/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+cap}}).catch(()=>{});}).catch(()=>{});
 if(app)await Promise.race([app.close().catch(()=>{}),new Promise(r=>setTimeout(r,4000))]);
 if(await realpath(root).catch(()=>null)===root&&dirname(root)===base)await rm(root,{recursive:true,force:true}).catch(()=>{});
}
