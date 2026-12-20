import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {parseOpenCodeV2TestFile as parse} from "../web/opencode-v2-test-file.js";
for(const path of ["../demo.test.js","C:/demo.test.js","demo.js","demo.test.js; node","demo.test.js\nnode evil","node --test demo.test.js"]){
 assert.deepEqual(parse("/test-file "+path),{source:"",invalid:true});
}
assert.equal(parse("hello /run-test a.test.js"),null);
assert.deepEqual(parse("/run-test"),{source:"",invalid:false});
assert.deepEqual(parse("/run-test test/widget.test.cjs"),{source:"test/widget.test.cjs",invalid:false});
const js=await readFile(new URL("../web/opencode-v2-test-file.js",import.meta.url));
const html='<!doctype html><meta charset="utf-8"><script type="module">import {mountOpenCodeV2TestFile as mount} from "/helper.js"; window.calls=[];window.owner="a";window.ui=mount({locale:()=>"en",selection:()=>({id:"ses_fixture",scope:window.owner}),api:async(path,method,p)=>{window.calls.push({path,method,p});return path.endsWith("preview")?{action:p.action,sessionID:p.sessionID,command:"node --test --test-isolation=none --test-reporter=tap",source:p.source,ticket:"synthetic-ticket",executesProjectCode:true}:{result:{passed:true}};}});</script>';
const local=createServer((req,res)=>{if(req.url==="/helper.js")res.writeHead(200,{"Content-Type":"text/javascript"}).end(js);else res.writeHead(200,{"Content-Type":"text/html"}).end(html);});
await new Promise(r=>local.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:360,height:700}});
 await page.goto("http://127.0.0.1:"+local.address().port);
 await page.waitForFunction(()=>window.ui);
 assert.equal(await page.evaluate(()=>ui.handle("/test-file test/one.test.mjs")),true);
 const preview=page.getByRole("button",{name:"Preview"}),run=page.getByRole("button",{name:"Approve and run test"});
 assert(await run.isDisabled());await preview.click();await page.getByText("node --test --test-isolation=none --test-reporter=tap test/one.test.mjs",{exact:true}).waitFor();
 await run.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>calls.length),1);
 await page.getByRole("textbox").fill("test/two.test.mjs");assert(await run.isDisabled());await preview.click();
 await page.evaluate(()=>{window.owner="b"});await run.click();assert.equal(await page.evaluate(()=>calls.length),2);
 await page.getByRole("button",{name:"Close"}).click();
 await page.evaluate(()=>ui.handle("/run-test test/two.test.mjs"));await preview.click();await run.click();
 await page.getByText("Test passed.",{exact:true}).waitFor();assert(await run.isDisabled());
 assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{path:"v2/terminal/run",method:"POST",p:{sessionID:"ses_fixture",action:"node.test-file",source:"test/two.test.mjs",ticket:"synthetic-ticket",consent:"approve-node-test-once"}});
 console.log("Explicit test-file dialog checks passed");
}finally{await browser?.close();await new Promise(r=>local.close(r));}
