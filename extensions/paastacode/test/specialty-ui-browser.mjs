
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=resolve(".artifacts/specialty-ui-"+process.pid);
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/specialty-ui-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},
  coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
  async request(){throw Error("unexpected external call");}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(route){
  if(route==="/session/status")return {};
  return [];
}};
const app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:"reduce"}),errors=[],writes=[];
  page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().includes("/api/")&&r.method()!=="GET")writes.push(r.url());});
  await page.route("**/api/state",async route=>{
    const response=await route.fetch(),data=await response.json();
    data.features.providerDiagnostics=true;data.features.binaryInspector=true;
    await route.fulfill({response,json:data});
  });
  await page.route("**/api/diagnostics/provider*",route=>route.fulfill({json:{retentionHours:24,rows:[
    {httpStatus:400,model:"Fixture model",transport:"chat",at:Date.now(),phase:"build",elapsedMs:240,shape:{parsed:true,messages:12}},
    {httpStatus:200,model:"Fixture model",transport:"chat",at:Date.now()-4000,phase:"build",elapsedMs:120,shape:{parsed:true,messages:11}}
  ]}}));
  await page.goto(app.launchUrl);
  const prompt=page.locator("#prompt");
  const open=async command=>{await prompt.fill(command);await prompt.press("Enter");};
  await open("/diagnostics");
  const diag=page.locator(".pc-provider-report"),tabs=diag.locator(".pa-settings-original-tabs"),failed=tabs.locator('[data-settings-panel="failed"]');
  await failed.waitFor();await diag.locator('.pc-diag-card [data-farsify="status-mark"] [data-status="failed"]').waitFor();
  assert.equal(await diag.locator(".pc-diag-card").count(),2);
  await failed.click();
  assert.equal(await diag.locator(".pc-diag-card").count(),1);
  assert.equal(await failed.getAttribute("aria-current"),"page");
  await failed.press("Home");
  await diag.locator(".pc-diag-card").nth(1).waitFor();
  assert(await diag.evaluate(d=>d.scrollWidth<=d.clientWidth));
  if(width!==390)await page.screenshot({path:".artifacts/specialty-diagnostics-"+width+".png",animations:"disabled"});
  await page.keyboard.press("Escape");await diag.waitFor({state:"hidden"});
  await open("/binary");
  const binary=page.locator(".pa-binary");
  await binary.locator(".pa-binary-file-tile").waitFor();
  await binary.locator("input[type=file]").setInputFiles({name:"fixture.wasm",mimeType:"application/wasm",buffer:Buffer.from([0,97,115,109,1,0,0,0])});
  await binary.locator('.pa-specialty-status [data-farsify="status-mark"] [data-status="done"]').waitFor();
  await binary.locator(".pa-binary-hash code").waitFor();
  assert(await binary.evaluate(d=>d.scrollWidth<=d.clientWidth));
  if(width!==390)await page.screenshot({path:".artifacts/specialty-binary-"+width+".png",animations:"disabled"});
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  await page.unrouteAll({behavior:"wait"});await page.close();
 }
 console.log("Real specialty UI: Farsify diagnostics tabs / keyboard, offline binary feedback, 320/390/1440, zero API writes");
}finally{await browser.close();await app.close();}
