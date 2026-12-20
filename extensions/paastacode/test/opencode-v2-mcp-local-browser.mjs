import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {parseOpenCodeV2McpLocal as parse} from "../web/opencode-v2-mcp-local.js";
const a="http://127.0.0.1:8080/mcp",b="http://127.0.0.1:8081/mcp";
for(const address of ["https://127.0.0.1:8080/mcp","http://example.test:8080/mcp","http://localhost:8080/mcp","http://127.1:8080/mcp","http://127.0.0.1:80/mcp","http://127.0.0.1:65536/mcp","http://127.0.0.1:08080/mcp",a+"?secret=1",a+"#fragment",a+"/","http://u@127.0.0.1:8080/mcp",a+"\nextra"]){
 assert.deepEqual(parse("/mcp-local "+address),{endpoint:"",invalid:true});
}
assert.equal(parse("hello /mcp-local "+a),null);
assert.deepEqual(parse("/mcp-local "+a),{endpoint:a,invalid:false});
const js=await readFile(new URL("../web/opencode-v2-mcp-local.js",import.meta.url));
const html='<!doctype html><meta charset="utf-8"><script type="module">import {mountOpenCodeV2McpLocal as mount} from "/helper.js"; window.calls=[];window.owner="a";window.ui=mount({locale:()=>"en",selection:()=>({id:"ses_fixture",scope:window.owner}),api:async(path,method,p)=>{window.calls.push({path,method,p});return path.endsWith("preview")?{endpoint:p.endpoint,ticket:"synthetic-ticket"}:{tools:[{name:"safe.tool",inputPropertyCount:2},{name:"<img src=x onerror=alert(1)>",inputPropertyCount:2},{name:"negative",inputPropertyCount:-1}],truncated:false};}});</script>';
const local=createServer((req,res)=>{if(req.url==="/helper.js")res.writeHead(200,{"Content-Type":"text/javascript"}).end(js);else res.writeHead(200,{"Content-Type":"text/html"}).end(html);});
await new Promise(r=>local.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:360,height:700}});
 await page.goto("http://127.0.0.1:"+local.address().port);
 await page.waitForFunction(()=>window.ui);
 assert.equal(await page.evaluate(address=>ui.handle("/mcp-local "+address),a),true);
 const preview=page.getByRole("button",{name:"Preview"}),load=page.getByRole("button",{name:"Approve and list tools"});
 assert(await load.isDisabled());assert.equal(await page.evaluate(()=>calls.length),0);
 await preview.click();await page.getByText(a,{exact:true}).waitFor();
 await load.evaluate(el=>el.click());assert.equal(await page.evaluate(()=>calls.length),1);
 await page.getByRole("textbox").fill(b);assert(await load.isDisabled());await preview.click();
 await page.evaluate(()=>{window.owner="b"});await load.click();assert.equal(await page.evaluate(()=>calls.length),2);
 await page.getByRole("button",{name:"Close"}).click();
 await page.evaluate(address=>ui.handle("/mcp-local "+address),b);await preview.click();await load.click();
 await page.getByText("Catalogue loaded.",{exact:true}).waitFor();
 assert(await load.isDisabled());
 assert.deepEqual(await page.getByRole("listitem").allTextContents(),["safe.tool (2)"]);
 assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{path:"v2/mcp/catalogue",method:"POST",p:{id:"ses_fixture",endpoint:b,ticket:"synthetic-ticket",confirmed:true}});
 console.log("Explicit local MCP catalogue dialog checks passed");
}finally{await browser?.close();await new Promise(r=>local.close(r));}
