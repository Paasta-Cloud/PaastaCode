import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {parseOpenCodeV2EditTargets as parse} from "../web/opencode-v2-edit-team-review.js";
for(const value of ["a.js:1","a.js:0\nb.js:2","C:/a.js:1\nb.js:2","../a.js:1\nb.js:2","a.js:1\nA.js:2","a.js:1\nprivate_key.js:2"])
 assert.equal(parse(value),null);
assert.deepEqual(parse("src/main.js:2\nsrc/view.js:9"),[{path:"src/main.js",line:2},{path:"src/view.js",line:9}]);
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage();
 await page.route("https://local-fixture.invalid/**",route=>route.fulfill(route.request().url().endsWith("/review.js")?
   {contentType:"text/javascript",body:source}:{contentType:"text/html",body:"<!doctype html><body></body>"}));
 const source=await readFile(new URL("../web/opencode-v2-edit-team-review.js",import.meta.url),"utf8");
 await page.goto("https://local-fixture.invalid/");
 await page.evaluate(async()=>{
  const {openOpenCodeV2EditTeamReview}=await import("/review.js");
  window.events=[];window.current=true;window.exact=true;
  window.openReview=(allowParallel=true,allowWallet=false)=>openOpenCodeV2EditTeamReview({allowParallel,allowWallet,brief:"Adjust help text",model:"fixture",language:"en",isCurrent:()=>window.current,
   ensureSession:async()=>{events.push({route:"session"});return "ses_fixture";},
   api:async(route,method,data)=>{
    events.push({route,method,data});
    if(route==="v2/edit/wallet/quote")return {ticket:"d".repeat(48),model:"fixture",estimatedCeilingToman:1234,expiresAt:Date.now()+60000};
    if(route==="v2/edit/batch/apply")return {ok:true,files:[{path:"src/main.js",state:"applied"},{path:"src/view.js",state:"applied"}]};
    return {review:{reviewId:"edit_"+"a".repeat(32),patchHash:"b".repeat(64),sessionID:"ses_fixture",expires:Date.now()+60000,
      edits:[{path:"src/main.js",before:"before",after:"<em>literal</em>"},{path:window.exact?"src/view.js":"src/mismatch.js",before:"a",after:"b"}]}};
   }});
  window.openReview();
 });
 const targets=page.locator("#v2-edit-team-files"),consent=page.locator("#v2-edit-team-consent"),
  propose=page.locator("#v2-edit-team-propose"),apply=page.locator("#v2-edit-team-apply"),review=page.locator("#v2-edit-team-review");
 async function prepare(){
   await targets.fill("src/main.js:2\nsrc/view.js:9");await consent.check();
 }
 await prepare();
 assert.match(await page.locator("#v2-edit-team-count").textContent(),/At most 3.*up to two/);
 await propose.evaluate(e=>e.click());
 assert.deepEqual(await page.evaluate(()=>events),[]);
 await propose.click();
 await apply.waitFor({state:"visible"});
 assert.equal(await review.locator("em").count(),0);
 assert.match(await page.locator("#v2-edit-team-preview").textContent(),/<em>literal<\/em>/);
 await apply.evaluate(e=>e.click());
 assert.equal((await page.evaluate(()=>events)).length,2);
 await apply.click();
 await page.waitForFunction(()=>document.querySelector("#v2-edit-team-review [role=status]").textContent.includes("Reviewed changes applied."));
 assert.deepEqual(await page.evaluate(()=>events),[
  {route:"session"},
  {route:"v2/edit/batch/propose",method:"POST",data:{id:"ses_fixture",model:"fixture",brief:"Adjust help text",
   files:[{path:"src/main.js",line:2},{path:"src/view.js",line:9}],confirmed:true,approvedCount:3,parallel:true}},
  {route:"v2/edit/batch/apply",method:"POST",data:{sessionID:"ses_fixture",reviewId:"edit_"+"a".repeat(32),patchHash:"b".repeat(64),consent:"approve-exact-edit-once"}},
 ]);
 await page.locator("#v2-edit-team-close").click();
 await page.evaluate(()=>{window.exact=false;window.openReview();});
 await prepare();await propose.click();
 await page.waitForFunction(()=>document.querySelector("#v2-edit-team-review [role=status]").textContent.includes("did not match"));
 assert.equal(await apply.isVisible(),false);
 await page.locator("#v2-edit-team-close").click();
 await page.evaluate(()=>{window.exact=true;window.openReview();});
 await prepare();
 const select=page.locator("#v2-edit-team-scheduling");await select.selectOption("sequential");
 assert.equal(await consent.isChecked(),false,"mode change must revoke consent");
 assert.equal(await propose.isDisabled(),true);
 await consent.check();await propose.click();await apply.waitFor({state:"visible"});
 assert.equal(await page.evaluate(()=>events.findLast(x=>x.route==="v2/edit/batch/propose").data.parallel),false);
 await page.locator("#v2-edit-team-close").click();
 await page.evaluate(()=>window.openReview(false));
 assert.equal(await select.inputValue(),"sequential");
 assert.equal(await select.isDisabled(),true);
 assert.equal(await select.locator("option[value=parallel]").isDisabled(),true);
 await prepare();await propose.click();await apply.waitFor({state:"visible"});
 assert.equal(await page.evaluate(()=>events.findLast(x=>x.route==="v2/edit/batch/propose").data.parallel),false);
 await page.locator("#v2-edit-team-close").click();
 await page.evaluate(()=>window.openReview(false,true));
 await prepare();
 const funding=page.locator("#v2-edit-team-funding"),key=page.locator("#v2-edit-team-wallet-key"),quote=page.locator("#v2-edit-team-wallet-quote");
 assert.equal(await funding.inputValue(),"account");
 await funding.selectOption("wallet");
 assert.equal(await select.inputValue(),"parallel");assert.equal(await select.isDisabled(),true);
 assert.equal(await consent.isChecked(),false);
 await key.fill("unused-mode-switch-key");await funding.selectOption("account");
 assert.equal(await key.inputValue(),"");assert.equal(await select.inputValue(),"sequential");
 await funding.selectOption("wallet");assert.equal(await key.getAttribute("type"),"password");
 await key.fill("fixture-wallet-key");await quote.evaluate(node=>node.click());
 assert.equal(await page.evaluate(()=>events.some(x=>x.route==="v2/edit/wallet/quote")),false);
 await quote.click();
 await page.waitForFunction(()=>document.querySelector("#v2-edit-team-wallet-ceiling").textContent.includes("1,234"));
 assert.equal(await key.inputValue(),"");assert.equal(await propose.isDisabled(),true);
 await consent.check();await propose.click();await apply.waitFor({state:"visible"});
 const walletProposal=await page.evaluate(()=>events.findLast(x=>x.route==="v2/edit/batch/propose").data);
 assert.equal(walletProposal.walletTicket,"d".repeat(48));assert.equal(walletProposal.parallel,true);
 assert.equal(Object.hasOwn(walletProposal,"walletKey"),false);
 assert.match(await page.locator("#v2-edit-team-preview").textContent(),/One-run wallet.*1,234/);
 await page.locator("#v2-edit-team-close").click();
 await page.evaluate(()=>window.openReview(false,true));
 assert.equal(await funding.inputValue(),"account");
 console.log("Review, file scope, paid and apply trusted interactions, and literal preview validated without real spend.");
}finally{await browser.close();}
