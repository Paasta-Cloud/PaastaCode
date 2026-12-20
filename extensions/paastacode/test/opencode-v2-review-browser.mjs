import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {createOpenCodeV2AppReview} from "../src/opencode-v2-app-review.mjs";
const item={sessionID:"ses_fixture",id:"per_fixture",action:"fixture.inspect",resources:["fixture.txt"],metadata:{html:"<script>PRIVATE</script>"}};
let replies=0;
const app=createOpenCodeV2AppReview({
 transport:{async request(path,{method}){
   if(method==="POST"){replies++;return {status:204};}
   return {status:200,data:{data:path.endsWith(item.id)?item:replies?[]:[item]}};
 }},
 configuredMcp:[],activeScope:()=>"fixture",ownsSession:id=>id===item.sessionID,
 reviewable:[{action:item.action,resources:item.resources}],
});
const html='<!doctype html><meta charset="utf-8"><main></main><script type="module">import {createNativeApprovalCard} from "/review.js";const request=(href,method="GET",body)=>fetch(href,{method,headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined}).then(r=>r.json());const [item]=await request("/permissions?session=ses_fixture");document.querySelector("main").append(createNativeApprovalCard(item,{api:(path,method,body)=>request("/"+path,method,body),language:"en",onComplete:()=>{document.title="Approved";}}));</script>';
const server=createServer(async(req,res)=>{
 if(req.url==="/")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(html);
 if(req.url==="/review.js")return res.writeHead(200,{"Content-Type":"application/javascript"}).end(await readFile(new URL("../web/opencode-v2-review-ui.js",import.meta.url)));
 try{
   let raw="";for await(const chunk of req)raw+=chunk;
   const reply=await app.call(req.url,{method:req.method,body:raw?JSON.parse(raw):undefined});
   res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(reply));
 }catch(e){res.writeHead(e.status||500,{"Content-Type":"application/json"}).end("false");}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:320,height:680}});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.getByRole("heading",{name:"This action needs your approval"}).waitFor();
 assert.equal(replies,0);
 assert.equal(await page.getByText("PRIVATE",{exact:false}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Always"}).count(),0);
 assert.equal(await page.locator("pre").textContent(),"fixture.inspect\\nfixture.txt");
 await page.getByRole("button",{name:"Allow once"}).click();
 await page.waitForFunction(()=>document.title==="Approved");
 assert.equal(replies,1);
 assert.equal(await page.getByRole("button",{name:"Reject"}).isDisabled(),true);
 assert.equal(await page.getByRole("button",{name:"Allow once"}).isDisabled(),true);
 console.log("PASS staged browser MCP approval: exact review, no disclosure or auto-reply, once-only buttons.");
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
