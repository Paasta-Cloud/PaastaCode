import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/command-search-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/command-search-"+process.pid);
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
   await page.locator("#new:not(:disabled)").waitFor({state:"attached"});
   await page.keyboard.press("Control+k");
   const dialog=page.locator("#commands"),controls=dialog.locator(".pc-command-switch"),input=controls.locator("input"),results=dialog.locator("#command-list");
   await input.waitFor();
   assert.equal(await input.evaluate(e=>document.activeElement===e),true);
   await controls.locator("button").first().click();
   assert.equal(await results.getByText("گفتگوی جدید",{exact:true}).count(),1);
   assert.equal(await results.getByText("تغییر تم",{exact:true}).count(),0);
   await controls.locator("button").first().click();
   assert.equal(await results.getByText("گفتگوی جدید",{exact:true}).count(),0);
   await controls.locator("button").first().click();
   await input.fill("گفتگوی");
   assert.equal(await results.locator("button").count(),1);
   await page.evaluate(()=>{window.commandRan=0;document.querySelector("#new").addEventListener("click",event=>{event.stopImmediatePropagation();window.commandRan++;},true);});
   await input.press("Enter");
   await dialog.waitFor({state:"hidden"});
   assert.equal(await page.evaluate(()=>window.commandRan),1);
   await page.keyboard.press("Control+k");
   await page.locator("#commands[open]").waitFor();
   await page.waitForFunction(()=>document.querySelector("#commands .pc-command-switch input").value==="");
   assert.equal(await controls.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   const items=results.locator("button");
   await input.press("ArrowDown");
   assert.equal(await items.first().evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press("End");
   assert.equal(await items.last().evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press("Home");
   await page.keyboard.press("ArrowUp");
   assert.equal(await input.evaluate(e=>e===document.activeElement),true);
   await input.fill("no-result-exists-xyz");
   assert.equal(await results.getByRole("status").innerText(),"فرمانی پیدا نشد.");
   await input.fill("");
   assert.equal(await items.first().locator("kbd").getAttribute("aria-hidden"),"true");
   for(const id of ["save-dialog","cloud-delete-dialog"]){
     const confirm=page.locator("#"+id);
     await confirm.evaluate(node=>{node.returnValue="previous";node.showModal();});
     assert(await confirm.getAttribute("aria-labelledby"));
     const safe=confirm.locator('.pa-modal-dismiss[data-farsify="sling-button"] button');
     await safe.waitFor();await safe.press("Enter");
     await confirm.waitFor({state:"hidden"});
     assert.equal(await confirm.evaluate(node=>node.returnValue),"cancel");
   }
   await page.screenshot({path:".artifacts/farsify-command-search-"+width+".png",animations:"disabled"});
   await input.press("Escape");await dialog.waitFor({state:"hidden"});
   assert.deepEqual(errors,[]);
   await page.close();
 }
 console.log("Farsify command search: scope cycle, live results, keyboard execution, reopen and no overflow in Edge at 390/1440");
}finally{await browser.close();await app.close();}

