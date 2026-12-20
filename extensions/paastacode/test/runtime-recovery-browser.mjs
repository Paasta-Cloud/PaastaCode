
import assert from "node:assert/strict";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-recovery-browser-")));
process.env.PAASTACODE_HOME=join(base,"state");
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:null,async context(){throw Error("No live sign-in.");}};
const app=await startServer({workspace:base,account,runtime:{url:null,async stop(){}},auraCanary:false});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const feature of ["media-studio","paasta-cloud"]){
  const page=await browser.newPage({viewport:{width:980,height:720}});
  await page.addInitScript(()=>{window.recoveryCalls=0;window.paastacodeDesktop={recoverLocalRuntime:async()=>{window.recoveryCalls++;return {ok:false,code:"draft"};},refreshLocalRuntime:async()=>{throw Error("must not upgrade an offline broker");}};});
  let modules=0,probes=0,afterStarted=false;
  await page.route("**/api/runtime",route=>{if(!afterStarted)return route.continue();probes++;return route.abort("connectionrefused");});
  await page.route("**/"+feature+".js*",route=>{modules++;return route.abort("connectionrefused");});
  await page.goto(app.launchUrl);await page.locator("#first-launch-skip").click();
  afterStarted=true;await page.locator("#"+feature+"-open").click();
  const notice=page.locator("#notice");await notice.filter({hasText:/ارتباط با اجرای پاستاکد قطع شد/}).waitFor();
  assert.equal(modules,1);assert.equal(probes,1);assert.doesNotMatch(await notice.textContent(),/Failed to fetch|127\.0\.0\.1/);
  const retry=notice.getByRole("button",{name:"اتصال دوباره"});await retry.evaluate(n=>n.click());assert.equal(await page.evaluate(()=>window.recoveryCalls),0);
  await retry.click();await notice.filter({hasText:/پیش‌نویس باز است/}).waitFor();assert.equal(await page.evaluate(()=>window.recoveryCalls),1);assert.equal(modules,1);
  await page.close();
 }
 const page=await browser.newPage({viewport:{width:980,height:720}});let first=0,probe=0,retry=0;
 await page.route("**/media-studio.js*",route=>{
  if(new URL(route.request().url()).search){retry++;return route.continue();}
  if(route.request().resourceType()==="script"){first++;return route.abort("failed");}
  probe++;return route.continue();
 });
 await page.goto(app.launchUrl);await page.locator("#first-launch-skip").click();await page.locator("#media-studio-open").click();
 await page.locator("#media-studio-page[open]").waitFor();assert.deepEqual([first,probe,retry],[1,1,1]);
 assert.equal(await page.locator("#notice").filter({hasText:/Failed to fetch/}).count(),0);
 await page.close();
 console.log("Both lazy pages distinguish dead runtime; recovery is trusted and manual; a healthy broker permits one fresh module retry.");
}finally{await browser.close();await app.close();}
