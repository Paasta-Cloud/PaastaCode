import {openAgents,closeAgents} from "./open-agent-page.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/workflow-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
let busy=false,busySession=null,aborts=0;const sessions=[],messages=new Map(),prompts=[];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){const session={id:"ses_"+(sessions.length+1),title:options.body.title,directory:process.cwd()};sessions.push(session);messages.set(session.id,[]);return session;}return sessions;}
  if(path==="/session/status")return busy?{[busySession]:{type:"busy"}}:{};
  if(path==="/permission")return [];
  const id=path.split("/")[2];
  if(path.endsWith("/message"))return messages.get(id);
  if(path.endsWith("/abort")){busy=false;aborts++;return true;}
  if(path.endsWith("/prompt_async")){prompts.push(options.body);messages.get(id).push({info:{id:"msg_"+prompts.length,role:"user"},parts:options.body.parts});busy=true;busySession=id;return null;}
  return sessions.find(s=>s.id===id);
}};
const account={origin:"https://example.test",credentials:{token:"synthetic",aiKey:"synthetic"},async context(){return {account:{id:"synthetic",tenantId:"synthetic",name:"حساب آزمایشی",balanceToman:1000},models:[{id:"paasta/qwen3.8-27b",name:"Qwen داخلی",supported_parameters:["tools"],input_toman_per_million:20,output_toman_per_million:60},{id:"paasta/deepseek-v4-flash",name:"DeepSeek داخلی",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.env.PAASTACODE_BROWSER_CHANNEL||(process.platform==="win32"?"msedge":undefined)});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on("pageerror",error=>errors.push(error.message));
try{
  await page.goto(app.launchUrl);await page.locator("#agent-page-open").waitFor();
  assert.equal(await page.locator("#workflow-phase").inputValue(),"build");assert.equal(await page.locator("#model").inputValue(),"paasta/qwen3.8-27b");assert.equal(await page.locator("#execution-model").count(),0);assert.equal(await page.locator("#model-settings").getAttribute("open"),null);
  assert.equal(await page.locator("#composer :is(#model-settings,.agent-team-open)").count(),0);
  await openAgents(page);
  await page.locator("#model-settings summary").click();await page.locator("#workflow-phase").selectOption("plan");
  await closeAgents(page);await page.locator("#model").selectOption("paasta/qwen3.8-27b");assert.equal(await page.locator("#execution-model").count(),0);
  await page.locator("#prompt").fill("برنامهٔ بهبود ورود را بنویسید.");await page.locator("#send").click();await page.locator("#activity").waitFor();
  await page.waitForFunction(()=>document.querySelector("#model-restart").hidden);
  await page.locator("#model").selectOption("paasta/deepseek-v4-flash");await page.locator("#model-restart").click();
  for(let i=0;i<50&&prompts.length<2;i++)await page.waitForTimeout(100);assert.equal(aborts,1);assert.equal(prompts.at(-1).model.modelID,"paasta/deepseek-v4-flash");assert.equal(prompts.at(-1).agent,"paasta-plan");
  busy=false;messages.get(sessions[0].id).push({info:{id:"msg_plan",role:"assistant",agent:"paasta-plan",time:{completed:1}},parts:[{type:"text",text:"ابتدا اعتبارسنجی ورود را اصلاح کنید؛ سپس تست ورود ناموفق و موفق را اجرا کنید."}]});
  await page.waitForFunction(()=>!document.querySelector("#execute-plan").disabled);
  await mkdir(".artifacts",{recursive:true});await page.screenshot({path:".artifacts/workflow-desktop.png"});
  for(const width of [390,320]){await page.setViewportSize({width,height:844});await page.waitForTimeout(100);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const composer=await page.locator("#composer").boundingBox();assert(composer.y+composer.height<=844);await page.screenshot({path:`.artifacts/workflow-${width}.png`});}
  await page.locator("#execute-plan").click();for(let i=0;i<30&&prompts.length<3;i++)await page.waitForTimeout(100);assert.equal(prompts.at(-1).agent,"build");assert.equal(prompts.at(-1).model.modelID,"paasta/deepseek-v4-flash");
  busy=false;await page.locator("#activity").waitFor({state:"hidden"});
  const otherClient=await fetch(app.url+"/api/prompt",{method:"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},body:JSON.stringify({id:sessions[0].id,phase:"plan",model:"paasta/qwen3.8-27b",executionModel:"paasta/deepseek-v4-flash",text:"Plan from another client"})});assert.equal(otherClient.status,200);
  await page.waitForFunction(()=>document.querySelector("#workflow-phase").value==="plan",{},{timeout:7000});assert.equal(await page.locator("#model").inputValue(),"paasta/qwen3.8-27b","Another client's model selection must appear without reopening the session");busy=false;
  await page.locator("#switch-build").click();
  assert.equal(await page.locator("#workflow-phase").inputValue(),"build");
  assert.equal(await page.locator("#switch-build").isVisible(),false);
  assert.equal(prompts.at(-1).agent,"paasta-plan","Changing the mode must not submit a paid request");
  await page.setViewportSize({width:1440,height:1000});await page.locator("#sidebar-settings-open").click();await page.locator("#settings-tab-import-open").click();await page.locator("#import-rules").uncheck();await page.locator("#import-source").selectOption("cursor");
  await page.locator("#import-file").setInputFiles({name:"conversation.md",mimeType:"text/markdown",buffer:Buffer.from("# Context\nKeep RTL. <script>window.importExecuted=true</script>")});
  await page.locator("#import-form button").click();await page.locator("#import-review").waitFor();assert.equal(sessions.length,1,"Preview must not create a session");
  await page.setViewportSize({width:320,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:".artifacts/import-320.png"});
  await page.locator("#import-confirm").click();await page.locator("#import-dialog").waitFor({state:"hidden"});await page.locator("#messages").getByText(/Keep RTL/).waitFor();
  assert.equal(await page.evaluate(()=>window.importExecuted),undefined);assert.equal(sessions.length,2);assert.equal(prompts.length,4,"Import cannot run inference or execute old tools");assert.deepEqual(errors,[]);
  await page.setViewportSize({width:1440,height:1000});await page.locator("#new").click();
  assert.equal(await page.locator("#workflow-phase").inputValue(),"build");await openAgents(page);if(await page.locator("#model-settings").getAttribute("open")===null)await page.locator("#model-settings summary").click();await page.locator("#workflow-phase").selectOption("auto");await closeAgents(page);await page.locator("#model").selectOption("paasta/qwen3.8-27b");await page.locator("#prompt").fill("فرم ورود را اصلاح کن");await page.locator("#send").click();
  for(let i=0;i<50&&prompts.length<5;i++)await page.waitForTimeout(100);
  busy=false;messages.get(sessions.at(-1).id).push({info:{id:"msg_auto_plan",role:"assistant",agent:"paasta-plan",time:{created:Date.now(),completed:Date.now()}},parts:[{type:"text",text:"Plan the validation change"}]});
  for(let i=0;i<80&&prompts.length<6;i++)await page.waitForTimeout(100);assert.equal(prompts.length,6);assert.equal(busySession,sessions.at(-1).id);assert.equal(prompts.at(-1).agent,"build");assert.equal(prompts.at(-1).model.modelID,"paasta/qwen3.8-27b");
  assert.equal(prompts.at(-2).model.modelID,prompts.at(-1).model.modelID);
  await page.waitForFunction(()=>document.querySelector("#workflow-summary").textContent.includes("Qwen داخلی"));assert.match(await page.locator("#price").getAttribute("title"),/Qwen داخلی/);
  busy=false;await page.locator("#activity").waitFor({state:"hidden"});
  await page.locator("#new").click();
  const workflowUrl=id=>app.url+"/api/workflow?id="+encodeURIComponent(id);
  const headers={Authorization:"Bearer "+app.capability};
  for(const [prompt,expected] of [["فقط برنامه‌ریزی کن: بهبود فرم ورود","فقط برنامه‌ریزی کن: بهبود فرم ورود"],["/plan بازبینی فرم ورود","بازبینی فرم ورود"]]){
    const before=prompts.length;
    await page.locator("#prompt").fill(prompt);await page.locator("#send").click();
    await page.waitForFunction(()=>document.querySelector("#prompt").value==="");
    assert.equal(prompts.length,before+1);
    assert.equal(prompts.at(-1).agent,"paasta-plan");assert.equal(prompts.at(-1).parts.at(-1).text,expected);
    const persisted=await fetch(workflowUrl(sessions.at(-1).id),{headers}).then(r=>r.json());
    assert.equal(persisted.phase,"plan");assert.equal(persisted.automatic,undefined);assert.equal(persisted.manualPlanView,"build");
    busy=false;messages.get(sessions.at(-1).id).push({info:{id:"msg_manual_"+before,role:"assistant",agent:"paasta-plan",time:{completed:Date.now()}},parts:[{type:"text",text:"طرح بدون ویرایش فایل"}]});
    await page.locator("#execute-plan").waitFor();
    assert.equal(await page.locator("#workflow-phase").inputValue(),"build");
    assert.equal(prompts.length,before+1);
  }
  await page.screenshot({path:".artifacts/workflow-manual-plan.png"});
  await openAgents(page);
  await page.screenshot({path:".artifacts/agent-page-desktop.png"});
  await closeAgents(page);
  console.log("Workflow browser acceptance passed: plan/executor pricing, live model restart, desktop/390/320px, text import preview and no script execution.");
}finally{await browser.close();await app.close();}
