import {chooseWorkflowPhase} from "./choose-workflow-phase.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
import {openAgents,closeAgents} from "./open-agent-page.mjs";
process.env.PAASTACODE_HOME=resolve(".artifacts/reasoning-ui-"+process.pid);
const {startServer}=await import("../src/server.mjs");
let session,serial=0,transcript=[];
const measured=(id,level,tokens)=>({
  info:{id,sessionID:session.id,role:"assistant",modelID:"supported",providerID:"paasta-responses",variant:"paasta-effort-"+level,time:{completed:1},tokens:{reasoning:tokens*2}},
  parts:[{id:id+"_step",type:"step-finish",tokens:{reasoning:tokens}}]
});
const requests=[];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){session={id:"ses_"+(++serial),title:"گفتگوی آزمایشی",directory:process.cwd()};return session;}return session?[session]:[];}
  if(path==="/session/status")return {};
  if(path==="/permission")return [];
  if(path.endsWith("/message"))return transcript;
  if(path.endsWith("/prompt_async")){requests.push(options.body);
    if(options.body.model?.modelID==="supported"&&options.body.variant==="paasta-effort-high"){
      transcript=[measured("run_low","low",500),measured("run_high","high",2_500)];
    }
    return null;}
  return session;
}};
const base={input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:150000,output_toman_per_million:650000,codingSubscription:true};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},coding:{mode:"subscription",active:true},creditWeights:{weights:{supported:1}},models:[
  {...base,id:"supported",name:"Supported",context_length:131072,max_output_tokens:4096,supported_parameters:["tools","reasoning_effort"],supported_endpoints:["responses"],reasoning_efforts:["low","high"]},
  {...base,id:"chat-confirmed",name:"Explicit Chat effort",context_length:65536,supported_parameters:["tools","reasoning_effort"]},
  {...base,id:"explicit-upper",name:"Explicit upper levels",supported_parameters:["tools","reasoning_effort"],reasoning_efforts:["low","xhigh","max"]},
  {...base,id:"declared-only",name:"No verified levels",supported_parameters:["tools","reasoning"]},
  {...base,id:"unknown",name:"Unknown",context_length:8192}
]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 await mkdir(".artifacts",{recursive:true});
 for(const width of [1440,390,320]){
  transcript=[];session=null;
  const page=await browser.newPage({viewport:{width,height:width===1440?1000:720}});
  const errors=[];page.on("pageerror",error=>errors.push(String(error)));
  await page.goto(app.launchUrl);
  const model=page.locator("#model"),control=page.locator("#composer-reasoning-effort"),menu=page.locator("dialog.composer-effort-dialog[open]");
  const combo=menu.locator(".pa-glide-reasoning [role=combobox]");
  const rows=menu.getByRole("option");
  const openLevels=async()=>{await combo.waitFor();if(await combo.getAttribute("aria-expanded")!=="true")await combo.press("ArrowDown");await rows.first().waitFor();};
  const closeMenu=async()=>{if(await combo.getAttribute("aria-expanded")==="true")await combo.press("Escape");await page.keyboard.press("Escape");await menu.waitFor({state:"detached"});};
  await model.locator("option[value=supported]").waitFor({state:"attached"});
  await openAgents(page);const settings=page.locator("#model-settings");
  if(!await settings.evaluate(el=>el.open))await settings.locator("summary").click();
  await chooseWorkflowPhase(page,"build");
  await closeAgents(page);
  await model.selectOption("supported");
  await control.click();await menu.waitFor();
  assert.match(await menu.locator("[data-effort-cost]").innerText(),/1,000.*0\.65 کردیت/);
  await openLevels();assert.equal(await rows.locator(".glide-select__tag").count(),0);
  await page.keyboard.press("End");await page.keyboard.press("Enter");await menu.waitFor({state:"detached"});
  await page.locator("#prompt").fill("Benign local cost sample");
  const res=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/prompt"&&r.request().method()==="POST");
  await page.locator("#farsify-composer-send button").click();assert.equal((await res).status(),200);
  assert.equal(requests.at(-1).variant,"paasta-effort-high");
  await page.waitForResponse(r=>r.url().includes("/api/messages")&&r.ok());
  await control.click();await menu.waitFor();
  await openLevels();assert.match(await rows.nth(1).locator(".glide-select__tag").innerText({timeout:4000}),/0\.325 کردیت/);
  assert.match(await rows.nth(2).locator(".glide-select__tag").innerText({timeout:4000}),/1\.625 کردیت/);
  assert.equal(await rows.nth(0).locator(".glide-select__tag").count(),0);
  assert.equal(await menu.evaluate(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().right<=innerWidth-7),true);
  await page.screenshot({path:".artifacts/reasoning-cost-"+width+".png",animations:"disabled"});
  await closeMenu();
  await model.selectOption("chat-confirmed");await control.click();await menu.waitFor();
  assert.match(await menu.locator("[data-effort-cost]").innerText(),/در دسترس نیست/);
  await openLevels();assert.equal(await rows.locator(".glide-select__tag").count(),0);
  await closeMenu();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("Reasoning credit PASS via actual coding composer at 320px, 390px, and 1440px.");
}finally{await browser.close();await app.close();}
