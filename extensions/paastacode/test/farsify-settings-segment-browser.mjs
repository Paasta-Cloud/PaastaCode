import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/settings-segment-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/settings-segment-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_one",title:"One fixture chat",directory:workspace},{id:"ses_two",title:"Two fixture chat",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){if(route==="/session")return sessions;if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);return [];}};
let app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:820},reducedMotion:width===390?"reduce":"no-preference"}),errors=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
   await page.goto(app.launchUrl);
   async function open(){
     if(width===390)await page.locator("#menu").click();
     await page.locator("#sidebar-settings-open").click();
     await page.locator('[data-segment="text"] .rubber-segment').waitFor();
   }
   await open();
   const groups=page.locator(".appearance-segment-original");
   assert.equal(await groups.locator(".rubber-segment[role=radiogroup]").count(),4);
   const text=page.locator('[data-segment="text"]'),density=page.locator('[data-segment="density"]');
   assert.equal(await text.locator('[role=radio][aria-checked=true]').count(),1);
   await text.locator('[role=radio]').nth(1).click();
   await page.waitForFunction(()=>document.documentElement.dataset.prefText==="large");
   await density.locator('[role=radio][aria-checked=true]').press("End");
   await page.waitForFunction(()=>document.documentElement.dataset.prefDensity==="relaxed");
   assert.equal(await page.locator("#appearance-text-large").isVisible(),false);
   assert.equal(await text.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   await page.screenshot({path:".artifacts/farsify-settings-segment-"+width+".png",animations:"disabled"});
   await page.reload();await open();
   assert.equal(await page.locator("html").getAttribute("data-pref-text"),"large");
   assert.equal(await page.locator("html").getAttribute("data-pref-density"),"relaxed");
   await page.locator("#appearance-reset").click();
   assert.equal(await page.locator("html").getAttribute("data-pref-text"),"default");
   assert.equal(await page.locator("html").getAttribute("data-pref-density"),"default");
   assert.deepEqual(errors,[]);
   await page.close();
 }
 console.log("Farsify appearance segments: four upstream groups, pointer, keyboard, persisted reload, reset, no overflow in Edge at 390/1440");
}finally{await browser.close();await app.close();}
