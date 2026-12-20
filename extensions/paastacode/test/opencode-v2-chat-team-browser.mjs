import assert from "node:assert/strict";
import {mkdtemp,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
import {runtimeRequest} from "../web/hosted.js";
for(const endpoint of ["v2/plan-team","v2/terminal/preview","v2/terminal/run"]){
 assert.equal(runtimeRequest(null,endpoint,"POST",{}).url,"/api/"+endpoint);
 assert.throws(()=>runtimeRequest(null,endpoint,"GET"));
 assert.throws(()=>runtimeRequest({kind:"cloud"},endpoint,"POST",{}));
}
assert.throws(()=>runtimeRequest(null,"v2/terminal/arbitrary","POST",{}));
const workspace=await mkdtemp(join(tmpdir(),"paasta-v2-team-browser-"));
process.env.PAASTACODE_HOME=join(workspace,"state");
await mkdir(process.env.PAASTACODE_HOME);
const {startServer}=await import("../src/server.mjs");
const identity={id:"synthetic-team-owner",tenantId:"synthetic-team-tenant"};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"synthetic"},
  async identity(){return identity;},async context(){return {account:identity,models:[{id:"fixture",name:"Fixture",
    input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200}],coding:{mode:"subscription",active:true},features:{}};}};
const runtime={engineVersion:"2.6.4",restricted:true,workspaceReadEnabled:true,url:null,
 async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts){
   if(path==="/session"&&opts?.method==="POST")return {id:"ses_fixture",title:"Fixture",directory:workspace,time:{created:0,updated:1}};
   if(path==="/session"||path==="/permission"||path==="/question")return [];
   if(path==="/session/status")return {};
   if(path.endsWith("/message"))return [];
   return null;
 }};
const app=await startServer({workspace,runtime,account,deployment:{async state(){return {connected:false};}}});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:1380,height:940}});
 await page.addInitScript(()=>{localStorage.setItem("paastacode-setup-complete","true");});
 const submitted=[], created=[];
 await page.route("**/api/sessions",async route=>{
   if(route.request().method()!=="POST")return route.continue();
   created.push(route.request().postDataJSON());
   return route.fulfill({json:{id:"ses_fixture",title:"Synthetic test"}});
 });
 await page.route("**/api/v2/plan-team",async route=>{
   submitted.push(route.request().postDataJSON());
   return route.fulfill({json:{run:{leader:{report:"Safe summary"},members:[{role:"Scope",output:"<em>Literal output</em>"}]}}});
 });
 const state=page.waitForResponse(r=>r.url().endsWith("/api/state")&&r.ok());
 await page.goto(app.launchUrl);
 assert.equal((await (await state).json()).engineVersion,"2.6.4");
 const prompt=page.locator("#prompt");
 const skip=page.locator("#first-launch-skip");
 if(await skip.isVisible())await skip.click();
 await page.waitForFunction(()=>document.querySelector("#model")?.value==="fixture");
 await prompt.fill("/team plan a simple interface");
 await prompt.press("Enter");
 const dialog=page.locator("#v2-plan-team-review");
 await dialog.waitFor();
 assert.equal(submitted.length,0);
 assert.equal(created.length,0);
 assert.match(await page.locator("#v2-plan-team-count").textContent(),/3/);
 await page.locator("#v2-plan-team-intent").selectOption("test-plan");
 assert.match(await page.locator("#v2-plan-team-count").textContent(),/2/);
 await page.locator("#v2-plan-team-approve").evaluate(e=>e.click());
 assert.equal(submitted.length,0);
 await page.locator("#v2-plan-team-approve").click();
 await page.waitForFunction(()=>document.querySelector("#v2-plan-team-review [role=status]")?.textContent.includes("Safe summary"),null,{timeout:3500})
   .catch(async error=>{throw new Error(JSON.stringify({status:await dialog.locator('[role=status]').textContent(),created:created.length,submitted:submitted.length}),{cause:error});});
 assert.deepEqual(submitted,[{id:"ses_fixture",model:"fixture",brief:"plan a simple interface",intent:"test-plan",approvedCount:2,confirmed:true}]);
 assert.equal(created.length,1);
 assert.equal(await dialog.locator("em").count(),0);
 assert.match(await dialog.locator('[role=status]').textContent(),/<em>Literal output<\/em>/);
 assert.equal(await page.locator("#v2-direct-actions,#v2-file-read").count(),0);
 console.log("V2 /team review passed in Edge: no unpaid call before trusted approval, exact request count, safe report rendering.");
}finally{await browser.close();await app.close();}
