import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-inline-switch-")));
const profile=join(root,"profile"),home=join(root,"state"),a=join(root,"First Project"),b=join(root,"Second Project");
for(const dir of [profile,home,a,b])await mkdir(dir);
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace:a,recent:[a,b]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;
delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
let ownerB="fixture";
const account=owner=>({origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:owner(),tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};},async request(){throw Error("unexpected external call");}});
const runtime=rows=>({url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){
 if(route==="/session")return structuredClone(rows);
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return [];
 return rows.find(item=>route==="/session/"+item.id)||[];
}});
const start=(workspace,who,rows)=>startServer({workspace,account:account(who),runtime:runtime(rows),auraCanary:true,evolutionCanary:true});
const first=await start(a,()=>"fixture",[{id:"ses_first",title:"First local chat",directory:a}]);
const second=await start(b,()=>ownerB,[
 {id:"ses_wrong",title:"Forbidden other project chat",directory:a},
 ...Array.from({length:20},(_,i)=>({id:"ses_sample"+i,title:"Fixture chat "+i,directory:b,time:{updated:Date.now()-i}})),
 {id:"ses_second",title:"Second local chat",directory:b,time:{updated:1}}
]);
let app;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+a],env:{...process.env,PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(first.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"same fixture launcher workbench");page.setDefaultTimeout(16000);
 await page.locator("#project-rail-folders button").first().waitFor({state:"attached"});
 if(!await page.getByRole("button",{name:"Second Project",exact:true}).isVisible())await page.evaluate(()=>document.getElementById("desk-rail")?.click());
 await page.getByRole("button",{name:"Second Project",exact:true}).waitFor();
 const pinFirst=page.locator('[data-current-project] .project-rail-pin-action[data-pin-session="ses_first"]');
 await pinFirst.click();
 await page.locator('[data-pin-session="ses_first"][aria-pressed=true]').waitFor();
 const nativeId=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].id);
 const metadata=await page.evaluate(folder=>window.paastacodeDesktop.projectChats(folder),b);
 assert.equal(metadata.length,20);assert(!metadata.some(item=>item.id==="ses_wrong"||item.id==="ses_second"));
 assert.deepEqual(await page.evaluate(folder=>window.paastacodeDesktop.projectChats(folder,20),b),[{id:"ses_second",title:"Second local chat",pinned:false}]);
 assert.deepEqual(await page.evaluate(()=>window.paastacodeDesktop.projectChats("C:/")),[]);
 ownerB="different";
 await fetch(second.url+"/api/state",{headers:{Authorization:"Bearer "+second.capability}});
 assert.deepEqual(await page.evaluate(folder=>window.paastacodeDesktop.projectChats(folder),b),[]);
 ownerB="fixture";
 await fetch(second.url+"/api/state",{headers:{Authorization:"Bearer "+second.capability}});
 await page.getByRole("button",{name:"Second Project",exact:true}).click();
 await page.getByRole("button",{name:"نمایش گفتگوهای بیشتر",exact:true}).click();
 await page.getByText("Second local chat",{exact:true}).first().click();
 await page.waitForURL(u=>u.origin===second.url,{timeout:16000});
 await page.locator('#sessions button[data-session="ses_second"][aria-current="true"]').waitFor({state:"attached"});
 assert.equal(await page.locator('[data-pin-session="ses_first"]').count(),0);
 const pinSecond=page.locator('[data-current-project] .project-rail-pin-action[data-pin-session="ses_second"]');
 await pinSecond.waitFor({state:"attached"});
 if(!await pinSecond.isVisible())await page.evaluate(()=>document.getElementById("desk-rail")?.click());
 await pinSecond.waitFor();
 assert.equal(await pinSecond.getAttribute("aria-pressed"),"false");
 await pinSecond.press("Enter");
 await page.locator('[data-pin-session="ses_second"][aria-pressed=true]').waitFor();
 const oldMetadata=await page.evaluate(folder=>window.paastacodeDesktop.projectChats(folder),a);
 assert.deepEqual(oldMetadata,[{id:"ses_first",title:"First local chat",pinned:true}]);
 assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1);
 assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].id),nativeId);
 for(let i=0;i<30&&JSON.parse(await readFile(join(profile,"workspace.json"),"utf8")).workspace!==b;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(JSON.parse(await readFile(join(profile,"workspace.json"),"utf8")).workspace,b);
 assert.equal((await fetch(first.url+"/api/runtime",{headers:{Authorization:"Bearer "+first.capability}})).status,200);
 console.log("PASS actual Electron, private chat groups, account isolation, same native window, selected chat and previous broker retained");
}finally{
 await app?.close().catch(()=>{});
 await Promise.all([first.close(),second.close()]);
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-inline-switch-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
