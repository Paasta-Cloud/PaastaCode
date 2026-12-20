import assert from "node:assert/strict";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-native-choices-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:1,output_toman_per_million:2}],features:{}};},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){return route==="/session/status"?{}:[];}};
const app=await startServer({auraCanary:false,account,runtime});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
try{
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:800},reducedMotion:"reduce"});
  page.setDefaultTimeout(7500);
  page.on("pageerror",error=>console.log("browser:",error.message));
  await page.goto(app.launchUrl);
  await page.locator("#project-actions>summary").waitFor({state:"visible"});
  await page.evaluate(()=>document.querySelector("#import-dialog").showModal());
  const check=page.locator("#import-rules"),wrap=page.locator("#import-dialog .pc-form-choice");
  await wrap.locator(".spring-check").waitFor().catch(async error=>{console.log(await page.locator("#import-dialog").evaluate(el=>({open:el.open,visible:el.getBoundingClientRect().width,wraps:el.querySelectorAll(".pc-form-choice").length})));throw error;});
  assert.equal(await check.isChecked(),true);
  await check.focus();await check.press("Space");
  assert.equal(await check.isChecked(),false);
  await page.locator('#import-dialog .pc-form-choice[data-pc-checked="no"]').waitFor();
  assert.equal(await page.locator("#import-dialog").getByRole("checkbox").count(),1);
  await page.evaluate(()=>{const box=document.querySelector("#import-rules");box.checked=true;box.dispatchEvent(new Event("change",{bubbles:true}));});
  await page.locator('#import-dialog .pc-form-choice[data-pc-checked="yes"]').waitFor();
  await page.evaluate(()=>{document.querySelector("#import-dialog").close();document.querySelector("#sync-dialog").showModal();});
  const switchInput=page.locator("#sync-enabled");
  await page.locator("#sync-dialog .pc-form-choice .squish-switch").waitFor();
  await switchInput.focus();await switchInput.press("Space");assert.equal(await switchInput.isChecked(),true);
  await page.evaluate(()=>{document.querySelector("#sync-dialog").close();document.querySelector("#updates-dialog").showModal();});
  await page.locator("#updates-dialog .pc-form-choice .squish-switch").waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PAASTACODE_VISUAL)await page.locator("#updates-dialog").screenshot({path:".artifacts/farsify-real-choices-"+width+".png"});
  await page.close();
 }
 console.log("PASS original checkbox and switches on import/sync/update in 320/390/1440, native keyboard/checked state and accessibility");
}finally{await browser.close();await app.close();}
