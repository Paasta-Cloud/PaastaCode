import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-delete-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Local Fixture Project");
const outside=join(root,"Another Fixture Project");
for(const dir of [profile,home,workspace,outside])await mkdir(dir);
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace,outside]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},
  coding:{mode:"payg"},models:[{id:"fixture",name:"Test Model",input_modalities:["text"],provider:"Paasta",
  supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:1,output_toman_per_million:1}],features:{}};},
 async request(path){if(path==="/api/paastacode/sessions")return {sessions:[]};throw Error("Unexpected account call");}};
const records=new Map(Array.from({length:42},(_,i)=>["ses_dialog"+i,{id:"ses_dialog"+i,title:"گفتگوی آزمایشی "+i,directory:workspace,time:{updated:123+i}}]));
records.set("ses_outside",{id:"ses_outside",title:"گفتگوی پروژهٔ دیگر",directory:outside,time:{updated:999}});
const busyId="ses_dialog41";
let busy=false;
const runtime={url:"http://127.0.0.1:1",async stop(){},async call(route,options){
 if(route==="/session")return [...records.values()];
 if(route==="/session/status")return busy?{[busyId]:{type:"busy"}}:{};
 if(route==="/permission")return [];
 const match=/^\/session\/(ses_[a-z0-9]+)(.*)$/.exec(route);
 if(!match)return [];
 const [,id,path]=match;
 const item=records.get(id);if(!item)throw Object.assign(Error("Not found"),{status:404});
 if(path==="/message")return [];
 if(path==="/children")return [];
 if(options?.method==="DELETE"){records.delete(id);return true;}
 return {...item};
}};
const service=await startServer({workspace,account,runtime});
let app;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
  args:[".","--user-data-dir="+profile,"--workspace="+workspace],
  env:{...process.env,PAASTACODE_AURA:"off",PAASTACODE_AURA_EVOLUTION:"off",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"same fixture launcher workbench");page.setDefaultTimeout(18000);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.webContents.setBackgroundThrottling(false);});
 const requests=[];page.on("request",r=>{if(r.url().endsWith("/api/conversations/manage"))requests.push(r.postDataJSON());});
 const localRows=page.locator("#project-rail-folders [data-current-project] .project-rail-chat");
 const row=id=>localRows.locator("[data-never]").or(page.locator('#project-rail-folders [data-current-project] .project-rail-chat[data-id="'+id+'"]'));
 await localRows.first().waitFor();assert.equal(await localRows.count(),42);
 await row("ses_dialog40").click();
 await page.waitForFunction(()=>document.querySelector('[data-id="ses_dialog40"][aria-current="true"]'));
 busy=true;
 const manage=page.locator("#manage-sessions"),all=page.locator("#session-select-all"),del=page.locator("#session-delete");
 await manage.click();await all.click();
 assert.match(await page.locator("#session-selected-count").textContent(),/^42 /u);
 const modal=page.locator("#session-manage-dialog");
 const firstStale=records.get("ses_dialog40"),secondStale=records.get("ses_dialog39");
 firstStale.time={updated:5000};secondStale.time={updated:5001};
 secondStale.title="Updated before confirmation";
 await del.click();await modal.locator("#session-manage-detail").waitFor();
 assert.equal(await modal.locator("li").count(),42);
 assert.equal(await modal.getByText(secondStale.title,{exact:true}).count(),1);
 await modal.locator("#session-manage-apply").click();
 await row("ses_dialog40").waitFor({state:"detached"});
 await page.waitForFunction(()=>document.querySelector("#session-management-status").textContent.includes("41 "));
 assert.match(await page.locator("#session-management-status").textContent(),/41 گفتگو حذف شد/);
 assert.equal(await localRows.count(),1);
 assert.equal(await row(busyId).getAttribute("aria-pressed"),"true");
 assert.deepEqual(requests.map(input=>input.items.length),[20,20,2]);
 assert.deepEqual([...records.keys()],[busyId,"ses_outside"]);
 busy=false;
 const posted=requests.flatMap(batch=>batch.items);
 assert.equal(posted.find(row=>row.id===firstStale.id).updated,5000);
 assert.equal(posted.find(row=>row.id===secondStale.id).updated,5001);
 await del.click();await modal.locator("#session-manage-detail").waitFor();
 records.get(busyId).time={updated:6000};
 await modal.locator("#session-manage-apply").click();
 await page.waitForFunction(()=>document.querySelector("#session-management-status").textContent.includes("برای تأیید نسخهٔ تازه"));
 assert.equal(await row(busyId).getAttribute("aria-pressed"),"true");
 assert(records.has(busyId),"A real change during confirmation must not delete");
 await del.click();await modal.locator("#session-manage-apply").click();await row(busyId).waitFor({state:"detached"});
 await page.waitForFunction(()=>document.querySelector("#session-management-status").textContent.includes("1 گفتگو حذف شد"));
 assert.deepEqual([...records.keys()],["ses_outside"]);
 assert.equal(await localRows.count(),0);
 assert.deepEqual(requests.map(input=>input.items.length),[20,20,2,1,1]);
 console.log("PASS actual Electron, bulk >30 refreshes stale checked rows, retains busy/changed chats, fresh retry works, other folder unaffected");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-delete-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}

