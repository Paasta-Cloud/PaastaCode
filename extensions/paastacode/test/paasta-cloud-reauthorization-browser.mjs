import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end(`<!doctype html><html lang="en"><link rel="stylesheet" href="/paasta-cloud.css"><button id="open">Open</button><div class="workspace"><main></main></div><script type="module">
 import {mountPaastaCloud} from "/paasta-cloud.js";
 window.calls=[];let available=true;
 const cloud=mountPaastaCloud({icon:()=>document.createElement("i"),api:async (route,method,body)=>{
  window.calls.push({route,method,body});
  if(route==="paasta-cloud/overview")return {connected:true,projects:{status:"ok",items:[{name:"fixture"}]},databases:{status:"forbidden",items:[]},reauthorization:{available}};
  if(route==="paasta-cloud/reauthorize")return {url:"https://console.paasta.cloud/cli/authorize?code=WXYZ-1234",code:"WXYZ-1234"};
  if(route==="paasta-cloud/reauthorize/poll"){available=false;return {pending:false,renewed:false};}
  throw Error("unexpected route");
 }});
 document.getElementById("open").onclick=()=>cloud.open();
 </script>`);}
 if(!["/paasta-cloud.css","/paasta-cloud.js"].includes(req.url)){res.writeHead(404).end();return;}
 res.setHeader("Content-Type",req.url.endsWith(".js")?"application/javascript":"text/css");
 res.end(await readFile(new URL("../web"+req.url,import.meta.url)));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:320,height:680}});
 page.setDefaultTimeout(7500);
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.getByText("Open",{exact:true}).click();
 await page.getByText("fixture",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Data and storage",exact:true}).click();
 await page.getByText("You do not have permission",{exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.some(x=>x.method==="POST")),false);
 await page.getByRole("button",{name:"Reauthorize account access"}).click();
 const link=page.getByRole("link",{name:/Approve in Paasta/});
 await link.waitFor();
 assert.equal(await link.getAttribute("href"),"https://console.paasta.cloud/cli/authorize?code=WXYZ-1234");
 assert.equal(await link.getAttribute("target"),"_blank");
 assert.deepEqual(await page.evaluate(()=>window.calls.filter(x=>x.method==="POST")),[{route:"paasta-cloud/reauthorize",method:"POST",body:{}}]);
 await page.getByText("This connection still cannot access this service.",{exact:false}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Reauthorize account access"}).count(),0);
 assert.equal(await page.getByRole("link",{name:/Open in Paasta Console/}).getAttribute("href"),"https://console.paasta.cloud/databases");
 assert.equal(await page.getByRole("navigation",{name:"Data and storage"}).getByRole("button",{name:"Managed databases"}).getAttribute("aria-pressed"),"true");
 assert(await page.locator("dialog").evaluate(node=>node.scrollWidth<=node.clientWidth+1));
 assert.equal(await page.evaluate(()=>window.calls.filter(x=>x.method==="POST").length),2);
 assert.deepEqual(errors,[]);
 console.log("PASS PaastaCloud reauthorization at 320px: explicit consent, one poll, current tab retained, honest console fallback.");
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
