
import assert from "node:assert/strict";
import {parseBackendPreviewCommand,parseBackendPreviewIntent} from "../web/backend-preview.js";
import {chromium} from "playwright";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-backend-preview-ui-")));
const workspace=join(root,"workspace");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"account");
const {startServer}=await import("../src/server.mjs");let app,browser;
try{
 const glm="z-ai/glm-5.3-flash",id="ses_qaCompose";
 const item={id,directory:workspace,title:"Synthetic"};
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"subscription",active:true},
     models:[{id:glm,name:glm,codingSubscription:true,input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};}};
 const runtime={restricted:true,workspaceReadEnabled:true,engineVersion:"2.6.4",async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options){
  if(path==="/session")return options?.method==="POST"?item:[item];
  if(path==="/session/"+id)return item;
  if(path==="/session/status")return {};
  return [];
 }};
 app=await startServer({workspace,account,runtime,daemon:true,auraCanary:false});
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
 const page=await browser.newPage({viewport:{width:320,height:740}});page.setDefaultTimeout(7500);
 await page.addInitScript(()=>localStorage.setItem("paastacode-locale","en"));
 let calls=[],primary=0,enabled=true;
 const ticket="backend_"+"f".repeat(32);
 const natural="میشه برام تو مروگرش بیاریش بالا الان بک اندش لود نشده";
 assert.equal(parseBackendPreviewIntent(natural)?.kind,"natural");
 assert.equal(parseBackendPreviewIntent("نه تو بیارش بالا دسترسی کامل داری دیگه",{allowFollowUp:true})?.kind,"follow-up");
 for(const phrase of ["چرا بک اند تو مرورگر لود نشده؟","چطور بک‌اند رو بالا بیارم؟","توضیح بده بک اند را در مرورگر بالا بیار","بک اند را در مرورگر بالا نیار","> بک اند را در مرورگر بالا بیار","نام یک ابزار برای بک‌اند"]){
  assert.equal(parseBackendPreviewIntent(phrase),null,phrase);
 }
 assert.equal(parseBackendPreviewCommand(natural),null);
 assert.deepEqual(parseBackendPreviewCommand("/qa-backend show"),{action:"show",invalid:false});
 assert.equal(parseBackendPreviewCommand("/qa-backend https://private.invalid").invalid,true);
 await page.route(app.url+"/api/state",async route=>{
  const response=await route.fetch(),data=await response.json();data.features.projectBackendPreview=enabled;
  await route.fulfill({response,json:data});
 });
 await page.route(app.url+"/api/prompt",route=>{primary++;return route.fulfill({status:400,json:{error:"synthetic prompt blocked from provider"}});});
 await page.route(app.url+"/api/v2/backend-preview/*",async route=>{
  const action=new URL(route.request().url()).pathname.split("/").at(-1);calls.push({action,body:route.request().postDataJSON()});
  return route.fulfill({status:200,json:action==="preview"?{code:"backend-preview-review",ticket,expiresAt:Date.now()+10000,recipe:"windows-venv-asgi-server",entry:"server.py:app",command:"PRIVATE_RAW_DATA",secret:"PRIVATE_RAW_DATA"}:
    action==="start"?{code:"backend-preview-visible",privateUrl:"PRIVATE_RAW_DATA"}:action==="show"?{code:"backend-preview-not-ready"}:{code:"backend-preview-stopped"}});
 });
 await page.goto(app.launchUrl);
 await page.locator('#model option[value="z-ai/glm-5.3-flash"]').waitFor({state:"attached"});
 await page.locator("#model").evaluate((node,id)=>{node.value=id;node.dispatchEvent(new Event("change",{bubbles:true}));},glm);
 const send=async value=>{await page.locator("#prompt").fill(value);await page.locator("#composer").evaluate(node=>node.requestSubmit());};
 const dialog=page.locator("#qa-backend-preview"),close=dialog.getByRole("button",{name:"Close",exact:true});
 await send("/qa-backend https://private.invalid");
 assert.equal(await dialog.count(),0);assert.equal(calls.length,0);assert.equal(primary,0);
 await send("/qa-backend");
 const start=dialog.getByRole("button",{name:"Approve and start backend"});
 await dialog.getByText("The fixed local launch recipe is ready for approval.").waitFor();
 assert.deepEqual(calls,[{action:"preview",body:{id}}]);
 await start.evaluate(node=>node.click());assert.equal(calls.length,1);
 assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
 await start.click();await dialog.getByRole("status").getByText("Backend answered the HTTP readiness check",{exact:false}).waitFor();
 assert.deepEqual(calls.at(-1),{action:"start",body:{id,ticket,confirmed:true}});
 assert.equal(await dialog.getByText("PRIVATE_RAW_DATA",{exact:false}).count(),0);
 await close.click();
 await send("/qa-backend show");await dialog.getByRole("button",{name:"Show preview"}).click();
 await dialog.getByRole("status").getByText("The backend did not confirm HTTP readiness in time.").waitFor();
 await close.click();
 await send("/qa-backend stop");await dialog.getByRole("button",{name:"Stop preview"}).click();
 await dialog.getByRole("status").getByText("Local preview stopped.").waitFor();
 await close.click();
 assert.deepEqual(calls.map(x=>x.action),["preview","start","show","stop"]);assert.equal(primary,0);
 const sent=page.waitForRequest(r=>new URL(r.url()).pathname==="/api/prompt");
 await send(natural);assert.equal((await sent).postDataJSON().text,natural);
 assert.equal(await dialog.count(),0);assert.equal(calls.length,4);assert.equal(primary,1);
 enabled=false;await page.reload();await page.locator('#model option[value="z-ai/glm-5.3-flash"]').waitFor({state:"attached"});
 await send("/qa-backend");assert.equal(await dialog.count(),0);assert.equal(calls.length,4);assert.equal(primary,1);
 console.log("Explicit backend lifecycle (320px), scoped trusted approval and typed readiness, no path disclosure, natural prompt remains model-owned.");
}finally{await browser?.close();await app?.close();if(await realpath(root)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});}
