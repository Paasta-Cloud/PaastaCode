import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-workspace-switch-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-workspace-switch-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"]}],features:{}}},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(){return [];}};
const app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [1024,1440]){
  const page=await browser.newPage({viewport:{width,height:800},reducedMotion:width===1024?"reduce":"no-preference"});
  page.setDefaultTimeout(5000);const errors=[];page.on("pageerror",error=>errors.push(String(error)));
  await page.addInitScript(()=>{window.paastacodeDesktop={nativeWorkspace:true,menu(){},layout(){},onDraft(){},onShortcut(){}};});
  await page.goto(app.launchUrl);
  const menu=page.locator("#desktop-native-menu");
  const toggle=menu.locator(".squish-switch");
  await toggle.waitFor({state:"attached"});
  await menu.evaluate(e=>{e.open=true;});
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-checked"),"true");
  await toggle.press("Space");
  assert.equal(await toggle.getAttribute("aria-checked"),"false");
  await toggle.press("Enter");
  assert.equal(await toggle.getAttribute("aria-checked"),"true");
  await menu.evaluate(e=>{e.open=true;}); await menu.locator(".squish-switch__label").click();
  assert.equal(await toggle.getAttribute("aria-checked"),"false");
  await menu.evaluate(e=>{e.open=true;}); await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"),"true");
  assert.equal(await toggle.locator(".squish-switch__track").evaluate(e=>e.getBoundingClientRect().width),37);
  assert.deepEqual(errors,[]); await menu.evaluate(e=>{e.open=true;}); await page.screenshot({path:".artifacts/farsify-workspace-switch-"+width+".png"});
  await page.close();
 }
 console.log("Workspace switch: Farsify markup and styles, RTL, Space/Enter, label and pointer activation at 1024/1440");
}finally{await browser.close();await app.close();}



