import assert from "node:assert/strict";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-cloud-startup-")));
process.env.PAASTACODE_HOME=join(base,"state");
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:null,async context(){throw Error("No live sign-in.");}};
const app=await startServer({workspace:base,account,runtime:{url:null,async stop(){}},auraCanary:false});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const advertised of [false,true]){
   const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[];let assets=0;
   page.on("pageerror",error=>errors.push(String(error)));
   await page.route("**/api/state",async route=>{
     const response=await route.fetch(),json=await response.json();
     json.features={...json.features};if(!advertised)delete json.features.paastaCloud;
     return route.fulfill({response,json});
   });
   await page.route("**/paasta-cloud.js",route=>{assets++;return route.fulfill({status:404,body:"not found"});});
   await page.goto(app.launchUrl);
   await page.locator("#first-launch-skip").click();
   await page.locator("#workspace-intro").waitFor();
   assert.equal(await page.locator("#first-launch").isVisible(),false);
   assert.equal(assets,0,"The optional hub must not be fetched at startup.");
   await page.locator("#paasta-cloud-open").click();
   await page.locator("#notice").filter({hasText:"مرکز پاستاکلود"}).waitFor();
   assert.equal(assets,advertised?2:0);
   assert.equal(await page.locator("#workspace-intro").isVisible(),true);
   assert.deepEqual(errors,[]);
   await page.close();
 }
 console.log("PaastaCode starts even if the old broker does not serve the Cloud asset; only the optional feature shows a recoverable notice.");
}finally{await browser.close();await app.close();}
