import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const calls=[];
const html=`<!doctype html><html lang="en"><form id="anchor"></form><script type="module">
import {mountOpenCodeV2Actions} from "/actions.js";
window.calls=[];window.copied=[];window.drafts=[];Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.copied.push(text)}});
mountOpenCodeV2Actions({appendResult:(id,text)=>{window.drafts.push({id,text});return true;},anchor:document.querySelector("#anchor"),selection:()=>({id:"ses_fixture",model:"fixture",draft:"Make a simple test plan"}),api:async(path,method,body)=>{
  window.calls.push({path,body});
  if(path==="v2/terminal")return {actions:[{title:"Node version",action:"node.version"},{title:"Project file map",action:"project.tree"}]};
  if(path==="v2/terminal/preview")return {command:body.action==="project.tree"?"List source names":"node --version",action:body.action,ticket:"test"};
  if(path==="v2/terminal/run")return body.action==="project.tree"?{result:{entries:[{path:"src/app.js"}]}}:{result:{stdout:"v24.fixture"}};
  if(path==="v2/edit/propose")return {review:{reviewId:"fixture-edit",patchHash:"fixture-digest",edit:{path:"src/app.js",before:"const value = 1;",after:"const value = 2;"}}};
  if(path==="v2/edit/apply")return {ok:true};
  if(path==="v2/edit/batch/propose")return {review:{reviewId:"fixture-batch",patchHash:"batch-digest",edits:[{path:"src/alpha.js",before:"a",after:"A"},{path:"src/beta.js",before:"b",after:"B"}]}};
  if(path==="v2/edit/batch/apply")return {ok:true,files:[{path:"src/alpha.js",state:"applied"},{path:"src/beta.js",state:"applied"}]};
  if(path==="v2/plan-team")return {run:{leader:{report:"Plan ready"},members:[{role:"Checks",output:"No commands run"}]}};
}});
</script></html>`;
const local=createServer(async(req,res)=>{
 if(req.url==="/opencode-v2-manual-command.js"){res.setHeader("Content-Type","text/javascript");res.end(await readFile(new URL("../web/opencode-v2-manual-command.js",import.meta.url)));return;}
 if(req.url==="/actions.js"){res.setHeader("Content-Type","text/javascript");res.end(await readFile(new URL("../web/opencode-v2-actions.js",import.meta.url)));return;}
 res.setHeader("Content-Type","text/html");res.end(html);
});
await new Promise(r=>local.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:360,height:720}});
 await page.goto("http://127.0.0.1:"+local.address().port);
 await page.getByRole("button",{name:"Terminal checks"}).click();
 const run=page.getByRole("button",{name:"Run once"});
 assert.equal(await run.isDisabled(),true);
 await page.getByRole("button",{name:"Preview command"}).click();
 await page.getByText("node --version",{exact:true}).waitFor();
 await run.click();await page.getByText("v24.fixture",{exact:true}).waitFor();
 assert.equal(await run.isDisabled(),true);
 await page.getByRole("button",{name:"Close"}).click();
 await page.getByRole("button",{name:"Planning team"}).click();
 await page.getByRole("button",{name:"Run team"}).click();
 await page.getByText("A brief and explicit approval are required.",{exact:true}).waitFor();
 await page.getByRole("checkbox").check();await page.getByRole("button",{name:"Run team"}).click();
 await page.getByText(/Plan ready/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.calls.map(x=>x.path)),["v2/terminal","v2/terminal/preview","v2/terminal/run","v2/plan-team"]);
 assert.equal(await page.evaluate(()=> window.calls.at(-1).body.approvedCount),2);
 await page.getByRole("button",{name:"Close"}).click();
 await page.getByRole("button",{name:"Review an edit"}).click();
 await page.getByRole("textbox",{name:"Relative file path"}).fill("src/app.js");
 await page.getByRole("button",{name:"Get proposal"}).click();
 assert.equal(await page.evaluate(()=>window.calls.some(x=>x.path==="v2/edit/propose")),false);
 await page.getByRole("checkbox").check();
 await page.getByRole("button",{name:"Get proposal"}).click();
 await page.getByText(/const value = 2/).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.some(x=>x.path==="v2/edit/apply")),false);
 await page.getByRole("button",{name:"Apply this exact edit"}).click();
 await page.getByText("The approved edit was applied.",{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.calls.at(-1).body),
  {sessionID:"ses_fixture",reviewId:"fixture-edit",patchHash:"fixture-digest",consent:"approve-exact-edit-once"});
 await page.getByRole("button",{name:"Close"}).click();
 await page.getByRole("button",{name:"Multi-file team edit"}).click();
 await page.getByRole("textbox",{name:"File and line, one per row"}).fill("src/alpha.js:1\nsrc/beta.js:1");
 await page.getByText("Model requests: 3",{exact:true}).waitFor();
 await page.getByRole("checkbox").check();
 await page.getByRole("button",{name:"Preview batch"}).click();
 await page.getByText(/src\/beta.js/).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.some(x=>x.path==="v2/edit/batch/apply")),false);
 await page.getByRole("button",{name:"Apply reviewed changes"}).click();
 await page.getByText(/The reviewed changes were applied/).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.find(x=>x.path==="v2/edit/batch/propose").body.approvedCount),3);
 await page.getByRole("button",{name:"Close"}).click();
 await page.getByRole("button",{name:"Manual developer command"}).click();
 assert.equal(await page.getByRole("button",{name:"Copy command"}).isDisabled(),true);
 await page.getByRole("checkbox").check();
 const callsBefore=await page.evaluate(()=>window.calls.length);
 await page.getByRole("button",{name:"Copy command"}).click();
 await page.getByText("Copied. Nothing was run.",{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.copied),["npm test"]);
 assert.equal(await page.evaluate(()=>window.calls.length),callsBefore);
 await page.getByRole("button",{name:"Close"}).click();
 await page.getByRole("button",{name:"Terminal checks"}).click();
 await page.getByRole("combobox",{name:"Diagnostic"}).selectOption("project.tree");
 await page.getByRole("button",{name:"Preview command"}).click();
 await page.getByText("List source names",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Run once"}).click();
 const add=page.getByRole("button",{name:"Add result to draft"});
 await add.waitFor();
 await add.evaluate(button=>button.click());
 assert.equal(await page.evaluate(()=>window.drafts.length),0);
 const beforeAdd=await page.evaluate(()=>window.calls.length);
 await add.click();
 assert.equal(await page.evaluate(()=>window.calls.length),beforeAdd);
 const [draft]=await page.evaluate(()=>window.drafts);
 assert.equal(draft.id,"ses_fixture");assert.match(draft.text,/src\/app\.js/);
 console.log("PASS V2 diagnostics, reviewed draft insert, edit and team controls at mobile width");
}finally{
 await browser?.close();local.closeAllConnections();await new Promise(r=>local.close(r));
}
