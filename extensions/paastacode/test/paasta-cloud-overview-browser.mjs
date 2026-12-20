import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end('<html lang="en"><link rel="stylesheet" href="/paasta-cloud.css"><button id="open">Open</button><div class="workspace"><main></main></div><script type="module">import {mountPaastaCloud} from "/paasta-cloud.js";const icon=()=>document.createElement("i");window.scope="A";window.linked=false;window.failRefresh=false;window.historyReads=0;const cloud=mountPaastaCloud({icon,getScope:()=>window.scope,api:async (route,method)=>{if(route==="deployment/login"&&method==="POST")return {url:"https://console.paasta.cloud/cli/authorize?code=WXYZ-1234",code:"WXYZ-1234"};if(route==="deployment/login/poll"&&method==="POST"){window.linked=true;return {pending:false}};if(route==="paasta-cloud/domain-quote?domain=example.com&years=1")return {domain:"example.com",years:1,priceToman:225000,available:true};if(route==="paasta-cloud/project-deployments?project=fixture"){if(++window.historyReads===1)throw Error("transient");return {status:"ok",items:[{id:"fixture-deploy",status:"ready"}]};}if(route!=="paasta-cloud/overview")throw Error("unexpected");if(window.failRefresh)throw Error("transient");if(!window.linked)return {connected:false};return {connected:true,projects:{status:"ok",items:[{name:window.scope==="A"?"fixture":"other"}]},databases:{status:"forbidden",items:[]},volumes:{status:"ok",items:[{name:"volume_1",status:"ready"}]},domains:{status:"ok",items:[]}}},openDeployment:()=>window.deploy=true});window.cloud=cloud;document.getElementById("open").onclick=()=>cloud.open();</script>');}
 if(!["/paasta-cloud.css","/paasta-cloud.js"].includes(req.url)){res.writeHead(404).end();return;}
 res.setHeader("Content-Type",req.url.endsWith(".js")?"application/javascript":"text/css");
 res.end(await readFile(new URL("../web"+req.url,import.meta.url)));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:320,height:680}});page.setDefaultTimeout(7500);page.on("pageerror",error=>console.error(error));
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.getByText("Open",{exact:true}).click();
 await page.getByRole("button",{name:"Connect Paasta Cloud account"}).click();
 await page.getByText("WXYZ-1234",{exact:true}).waitFor();
 assert.equal(await page.getByRole("link",{name:/Approve in Paasta/}).getAttribute("href"),"https://console.paasta.cloud/cli/authorize?code=WXYZ-1234");
 assert.equal(await page.locator("dialog:modal").count(),0);
 await page.getByText("fixture",{exact:true}).waitFor();
 assert.equal(await page.getByText("WXYZ-1234",{exact:true}).count(),0);
 await page.getByText("Deployment history",{exact:true}).click();
 await page.getByRole("button",{name:"Retry history"}).click();
 await page.getByText("fixture-deploy",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Data and storage",exact:true}).click();
 await page.getByRole("button",{name:"Projects",exact:true}).click();
 await page.getByText("Deployment history",{exact:true}).click();
 await page.getByText("fixture-deploy",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.historyReads),2);
 await page.evaluate(()=>{window.failRefresh=true;});
 await page.getByRole("button",{name:"Refresh",exact:true}).click();
 await page.getByText("Refresh failed. Showing the last loaded inventory.",{exact:true}).waitFor();
 assert.equal(await page.getByText("fixture",{exact:true}).count(),1);
 assert.equal(await page.getByRole("button",{name:"Deploy project"}).count(),0);
 await page.evaluate(()=>{window.failRefresh=false;});

 await page.evaluate(()=>{window.scope="B";window.cloud.sync();});
 await page.getByText("other",{exact:true}).waitFor();
 assert.equal(await page.getByText("fixture",{exact:true}).count(),0);

 assert.equal(await page.locator("dialog:modal").count(),0);
 assert.equal(await page.locator(".workspace main").getAttribute("data-sidebar-page"),"paasta-cloud-page");
 await page.getByRole("button",{name:"Data and storage",exact:true}).click();
 await page.getByText("You do not have permission",{exact:false}).waitFor();
 assert.equal(await page.getByText("volume_1",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Cloud disks",exact:true}).click();
 await page.getByText("volume_1",{exact:true}).waitFor();
 assert.equal(await page.getByText("You do not have permission",{exact:false}).count(),0);
 await page.getByRole("button",{name:"Guides",exact:true}).click();
 await page.getByText("Managed WordPress",{exact:true}).click();
 await page.locator("details.pc-cloud-guide-item[open]").getByText("Guide only; not connected",{exact:false}).waitFor();
 assert.match(page.url(),/^http:\/\/127\.0\.0\.1:/);
 await page.getByRole("button",{name:"Domains and network",exact:true}).click();
 await page.getByText("Check domain pricing",{exact:true}).click();
 await page.getByLabel("Domain name").fill("example.com");
 await page.getByRole("button",{name:"Check one-year price",exact:true}).click();
 await page.getByText("Available · 225,000 toman for one year; nothing was purchased.",{exact:true}).waitFor();
 assert(await page.locator("dialog").evaluate(node=>node.scrollWidth<=node.clientWidth+1));
 for(const href of await page.getByRole("link").evaluateAll(links=>links.map(x=>x.href)))assert.match(href,/^https:\/\/paasta\.cloud\/docs\/[a-z/-]+$/);
 await page.getByRole("button",{name:"Projects",exact:true}).click();
 await page.getByRole("button",{name:"Deploy project"}).click();
 assert(await page.evaluate(()=>window.deploy));
 console.log("PASS isolated browser cloud read-only inventory, permission and guide-only states, tight width and callback. No external traffic.");
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
