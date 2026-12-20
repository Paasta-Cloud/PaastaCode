
import assert from "node:assert/strict";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {chromium} from "playwright";
import {orderConversations} from "../src/conversation-recency.mjs";
const home=await realpath(await mkdtemp(join(tmpdir(),"paasta-order-")));process.env.PAASTACODE_HOME=join(home,"state");
const {startServer}=await import("../src/server.mjs");const recent=Date.now()-40000;
const items=[{id:"ses_old",title:"Old conversation — عنوان طولانی برای تست یک سطر در نوار کناری پروژه و حفظ تاریخ",directory:home,time:{created:recent-5000,updated:recent-4000}},
 {id:"ses_new",title:"New conversation",directory:home,time:{created:recent,updated:recent}},
 {id:"ses_foreign",title:"Not in this project",directory:resolve(home,"foreign"),time:{updated:Date.now()}}];
assert.equal(orderConversations(items.slice(0,2))[0].id,"ses_new");
let owner="fixture";
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){
 return {account:{name:"Fixture",id:owner,tenantId:"test"},models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:20}]};
}};
const fixture=()=>({url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path){
 if(path==="/session")return structuredClone(items);if(path==="/session/status")return {};
 if(["/permission","/question"].includes(path)||path.endsWith("/message"))return [];
 return items.find(item=>path==="/session/"+item.id);
}});
let app=await startServer({account,workspace:home,runtime:fixture()});let browser;
const call=(path,body)=>fetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
try{
 browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:1460,height:940}});const errors=[];
 page.on("pageerror",error=>errors.push(String(error)));
 await page.route("**/api/workflow?*",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({phase:"build",buildModel:"not-in-catalogue"})}));
 await page.goto(app.launchUrl);
 const rows=page.locator("#sessions button[data-session]");
 try{await rows.first().waitFor({state:"attached",timeout:10000});}catch(error){console.log(await page.locator("#notice").textContent(),errors,await (await call("sessions")).text());throw error;}
 if(!await rows.first().isVisible())await page.locator("#menu").click();assert.equal(await rows.first().getAttribute("data-session"),"ses_new");
 const opened=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/conversations/open"));
 await rows.filter({hasText:"Old conversation"}).click();assert.equal((await opened).status(),200);
 assert.equal(await rows.first().getAttribute("data-session"),"ses_old");
 const active=rows.first();
 await active.locator(".session-date").waitFor();
 for(const width of [320,390,1460]){
  await page.setViewportSize({width,height:820});
  if(!await active.isVisible())await page.locator("#menu").click();
  const layout=await active.evaluate(button=>{
   const title=button.querySelector(".session-title"),date=button.querySelector(".session-date");
   const t=title.getBoundingClientRect(),d=date.getBoundingClientRect();
   return {one:getComputedStyle(title).whiteSpace==="nowrap",truncated:title.scrollWidth>title.clientWidth,aligned:Math.abs((t.top+t.height/2)-(d.top+d.height/2))<2,row:button.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert(layout.one&&layout.truncated&&layout.aligned&&layout.row<=39&&!layout.overflow,JSON.stringify(layout));
  if(process.env.PAASTACODE_VISUAL)await active.screenshot({path:".artifacts/sidebar-one-line-"+width+".png"});
 }
 const toast=page.locator("#transient-toast");
 await toast.getByText(/مدل قبلی با روش مصرف فعلی/).waitFor();
 assert(await page.locator("#notice").isHidden());
 await toast.getByRole("button",{name:"بستن اعلان"}).click();assert(await toast.isHidden());
 assert.equal((await call("conversations/open",{id:"ses_foreign"})).status,400);
 assert.deepEqual(errors,[]);
 await browser.close();browser=null;await app.close();app=await startServer({account,workspace:home,runtime:fixture()});
 await call("state");assert.equal((await (await call("sessions")).json())[0].id,"ses_old");
 owner="other";await call("state");assert.equal((await (await call("sessions")).json())[0].id,"ses_new");
 console.log("Conversation list: active opens move up and persist; no cross-project/account reorder; obsolete model warning is dismissible toast.");
}finally{await browser?.close();await app.close();}
