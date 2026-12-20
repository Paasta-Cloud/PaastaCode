
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {openAgents} from "./open-agent-page.mjs";
const workspace=resolve(".artifacts/workbench-glide-"+process.pid);
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/workbench-glide-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(route){if(route==="/session/status")return {};return [];}};
const app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:820}}),errors=[],writes=[];
  page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))writes.push(r.url());});
  async function pick(selector,value){
   const native=page.locator(selector),trigger=page.locator(selector+" + .pa-workbench-select [role=combobox]");
   await trigger.waitFor();
   const label=await native.evaluate((e,value)=>[...e.options].find(x=>x.value===value)?.label,value);
   assert(label);assert.equal(await native.isVisible(),false);
   await trigger.press("Enter");
   const menu=page.getByRole("listbox").filter({visible:true});
   const option=menu.getByRole("option",{name:label,exact:true});
   await option.click();
   assert.equal(await native.inputValue(),value);
   assert(await trigger.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth));
  }
  await page.goto(app.launchUrl);await page.locator("#new:not(:disabled)").waitFor({state:"attached"});
  await openAgents(page);
  await page.locator("#model-settings > summary").click();
  await pick("#workflow-phase","plan");
  await page.screenshot({path:".artifacts/workbench-glide-"+width+".png",animations:"disabled"});
  await page.locator("#agent-page .agent-team-open").click();
  await pick("[data-team-preset]","review");
  assert.match(await page.locator("[data-team-roster]").textContent(),/تست‌ها/);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  await page.close();
 }
 console.log("Workbench GlideSelect: genuine workflow and team controls in 390/1440, native change, keyboard and no writes");
}finally{await browser.close();await app.close();}
