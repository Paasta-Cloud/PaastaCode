import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end(`<!doctype html><meta charset=utf-8><link href="/reasoning-control.css" rel="stylesheet"><style>[hidden]{display:none!important}</style><main id="composer"><label></label></main><script type=module>import {mountReasoningControl} from "/reasoning-control.js"; window.model={id:"synthetic",reasoningEfforts:["low","high"]};window.control=mountReasoningControl(document.querySelector("label"));window.control.render(model,{enabled:true});</script>`);}
 try{
  if(!/^\/[a-z0-9-]+\.(?:js|css)$/.test(req.url))throw Error();
  const data=await readFile("web"+req.url);
  res.setHeader("Content-Type",req.url.endsWith(".js")?"application/javascript":"text/css");return res.end(data);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:320,height:680}});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.locator("#composer-reasoning-effort").click();
 const combo=page.locator(".pa-glide-reasoning button[role=combobox]");
 await combo.waitFor();
 await combo.press("ArrowDown");
 assert.equal(await page.getByRole("option").count(),3);
 await combo.press("End");await combo.press("Enter");
 await page.locator(".composer-effort-dialog").waitFor({state:"detached"});
 assert.deepEqual(await page.evaluate(()=>control.payload(model,{enabled:true})),{reasoningEffort:"high"});
 await page.evaluate(()=>control.render({id:"unsupported"},{enabled:true}));
 assert.equal(await page.locator("#composer-reasoning-effort").isHidden(),true);
 console.log("Reasoning picker selects only verified levels, preserves payload, and hides unsupported models");
}finally{await browser?.close();await new Promise(r=>server.close(r));}
