import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const file=await readFile(new URL("../web/opencode-v2-manual-command.js",import.meta.url));
const html='<!doctype html><meta charset="utf-8"><main></main><script type="module">import {createManualDeveloperCommandCard} from "/helper.js"; window.copied=[];document.querySelector("main").append(createManualDeveloperCommandCard({action:"npm.build"},{language:"en",clipboard:{writeText:async s=>window.copied.push(s)}}));</script>';
const calls=[];
const server=createServer((req,res)=>{
 calls.push([req.method,req.url]);
 if(req.url==="/")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(html);
 if(req.url==="/helper.js")return res.writeHead(200,{"Content-Type":"application/javascript"}).end(file);
 res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:320,height:680}});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.getByText("Review package.json",{exact:false}).waitFor();
 const action=page.getByRole("button",{name:"Copy command"});
 assert(await action.isDisabled());
 assert.deepEqual(await page.evaluate(()=>window.copied),[]);
 await page.getByRole("checkbox",{name:"I understand this can run project-defined scripts."}).check();
 assert.equal(await action.isEnabled(),true);
 await action.evaluate(button=>button.click()); // Not a trusted user gesture.
 assert.deepEqual(await page.evaluate(()=>window.copied),[]);
 await action.click();
 await page.getByRole("status").getByText("Copied. Nothing was run.").waitFor();
 assert.deepEqual(await page.evaluate(()=>window.copied),["npm run build"]);
 assert(await action.isDisabled());
 assert.equal(page.url(),"http://127.0.0.1:"+server.address().port+"/");
 assert(calls.every(([method])=>method==="GET"));
 console.log("PASS manual command card: acknowledgment and trusted click, exact clipboard text, no terminal invocation or network requests to run.");
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
