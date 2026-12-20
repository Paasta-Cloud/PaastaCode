import {chooseWorkflowPhase} from "./choose-workflow-phase.mjs";
import {openAgents,closeAgents} from "./open-agent-page.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/composer-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const sessions=[],messages=new Map(),prompts=[];const running=new Set(),stops=[];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){const session={id:"ses_"+(sessions.length+1),title:options.body.title,directory:process.cwd()};sessions.push(session);messages.set(session.id,[]);return session;}return sessions;}
  if(path==="/session/status")return Object.fromEntries([...running].map(id=>[id,{type:"busy"}]));
  if(path==="/permission")return [];
  const id=path.split("/")[2];if(path.endsWith("/message"))return messages.get(id);
  if(path.endsWith("/abort")){stops.push(id);running.delete(id);return true;}
  if(path.endsWith("/prompt_async")){running.add(id);prompts.push(options.body);messages.get(id).push({info:{id:"msg_"+prompts.length,role:"user"},parts:options.body.parts});return null;}
  return sessions.find(s=>s.id===id);
}};
const account={origin:"https://example.test",credentials:{token:"synthetic",aiKey:"synthetic"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},models:[{id:"professional",name:"Paasta DeepSeek V4 Flash · 🇮🇷 میزبانی ایران",input_modalities:["text","image"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300},{id:"economy",name:"GLM-5.3-Flash",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on("pageerror",error=>errors.push(error.message));
await page.addInitScript(()=>{window.paastacodeDesktop={transcribe:async()=>"",allowVoice:async()=>false};});
try{
 await page.goto(app.launchUrl);
 await page.locator("#agent-page-open").waitFor();
 await openAgents(page);await page.locator("#model-settings summary").click();await chooseWorkflowPhase(page,"build");await page.locator("#model-settings summary").click();await closeAgents(page);
 const send=page.locator("#farsify-composer-send button"),draft=page.locator("#prompt");
 await send.waitFor();assert.ok(await page.locator("#send").isHidden());
 assert.ok(await send.locator("xpath=ancestor::span[contains(@class,'pc-farsify-sling')]").count());
 await draft.fill("first");await send.click();
 await page.locator('#farsify-composer-send[data-composer-action="stop"] button').waitFor();
 assert(await send.isEnabled());assert.equal(await send.locator("svg rect").count(),1);assert(await page.locator("#stop").isHidden());
 await draft.fill("unsent draft");await draft.press("Enter");
 assert.equal(prompts.length,1);assert.equal(stops.length,0);
 assert.equal(await draft.inputValue(),"unsent draft");
 await send.press("Enter");
 await page.locator('#farsify-composer-send[data-composer-action="send"] button').waitFor();
 assert.deepEqual(stops,["ses_1"]);assert.equal(prompts.length,1);
 assert.equal(await draft.inputValue(),"unsent draft");
 // A different session stays idle even while the old session is carrying on in the background.
 running.add("ses_1");
 await page.locator("#new").click();
 await page.locator('#sessions button[aria-current="true"]').waitFor({state:"hidden"});
 assert.equal(sessions.length,1,"New creates only a local draft");
 assert.equal(await draft.inputValue(),"unsent draft");
 assert.equal(await page.locator("#farsify-composer-send").getAttribute("data-composer-action"),"send");
 assert.deepEqual(stops,["ses_1"]);
 await page.setViewportSize({width:320,height:800});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const r=await send.boundingBox(); assert.ok(r&&Math.abs(r.width-r.height)<2&&r.width<=34);
 const fallback=await browser.newPage(); await fallback.route("**/farsify-activity.js",r=>r.abort());
 await fallback.goto(app.launchUrl);await fallback.locator("#send").waitFor();
 assert.equal(await fallback.locator("#farsify-composer-send").count(),0);
 await fallback.close();
 assert.deepEqual(errors,[]);
 console.log("Composer real browser: send becomes stop, Enter cannot cancel from draft, focused button cancels current session only, draft preserved, mobile clean");
}finally{await browser.close();await app.close();}
