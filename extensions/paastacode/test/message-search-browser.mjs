import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
import {normalizeMessageSearch} from "../web/message-search.js";
assert.equal(normalizeMessageSearch("كِتاب‌هايِ ۴۰ Foo"),"کتابهای 40 foo");
process.env.PAASTACODE_HOME=resolve(".artifacts/message-search-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const one={id:"ses_one",title:"عنوان آزمایشی یک",directory:process.cwd(),time:{updated:Date.now()}},two={id:"ses_two",title:"عنوان دیگر",directory:process.cwd(),time:{updated:Date.now()-1}};
const message=(id,role,text)=>({info:{id,role},parts:[{type:"text",text}]});
const loaded=[
  message("m1","user","**كتاب‌هاي** برنامه‌نويسي ۴۰ و CamelCase_REVIEW."),
  ...Array.from({length:15},(_,i)=>message("spacer"+i,"assistant","میانهٔ گفتگو "+i)),
  message("m2","assistant","جلسه درباره کتابهای تیم 40 و camelcase_review است."),
  {info:{id:"synthetic",role:"assistant"},parts:[{type:"text",synthetic:true,text:"plaintext-hidden-sentinel"}]}
];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path){
  if(path==="/session")return [one,two];
  if(path==="/session/status")return {};
  if(path==="/permission")return [];
  if(path.endsWith("/message"))return path.includes("ses_one")?loaded:[message("m3","assistant","فقط متن گفتگوی دوم.")];
  return path.includes("ses_one")?one:two;
}};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return{account:{id:"synthetic",tenantId:"synthetic"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300}]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 await mkdir(".artifacts",{recursive:true});
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:width===1440?1000:720}});
  const suspicious=[];page.on("request",r=>{if((r.postData()||"").includes("plaintext-hidden-sentinel")||decodeURIComponent(r.url()).includes("CamelCase_REVIEW"))suspicious.push(r.url());});
  if(process.env.SEARCH_DEBUG){page.on("pageerror",e=>console.log("JS",e.message));page.on("response",r=>{if(r.status()>=400||r.url().includes("/api/sessions"))console.log("response",r.status(),r.url());});}
  await page.goto(app.launchUrl);
  if(process.env.SEARCH_DEBUG){await page.waitForTimeout(2200);console.log(await page.locator("#sessions").innerText(),await page.locator("#notice").textContent());page.setDefaultTimeout(4000);}
  const articles=id=>page.locator('#messages article[data-message="'+id+'"]');
  const launch=page.getByRole("button",{name:"جست‌وجو در این گفتگو"});
  const popup=page.getByRole("search",{name:"جست‌وجو در پیام‌های گفتگوی فعلی"});
  const field=popup.getByRole("searchbox"),result=popup.getByRole("status");
  const openThread=async id=>{
    const row=page.locator('#sessions button[data-session="'+id+'"]');await row.waitFor({state:"attached"});
    if(width<=640&&!await row.isVisible())await page.locator("#menu").click();
    await row.click();
  };
  await openThread("ses_one");
  await articles("m1").waitFor();
  await launch.click();assert(await field.evaluate(e=>document.activeElement===e));
  await field.fill("کتابهای");
  assert.match(await result.innerText(),/1 از 2 پیام/);
  assert(await articles("m1").evaluate(n=>n.classList.contains("thread-search-current")));
  await field.press("Enter");
  assert.match(await result.innerText(),/2 از 2 پیام/);
  assert(await articles("m2").evaluate(n=>n.classList.contains("thread-search-current")));
  await field.press("Shift+Enter");
  assert.match(await result.innerText(),/1 از 2 پیام/);
  await field.fill("CamelCase_REVIEW");assert.match(await result.innerText(),/1 از 2 پیام/);
  await field.fill("plaintext-hidden-sentinel");assert.match(await result.innerText(),/پیامی پیدا نشد/);
  await field.fill("کتابهای");
  assert(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth));
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/message-search-"+width+".png",animations:"disabled"});
  await field.press("Escape");assert(await popup.isHidden());assert(await launch.evaluate(e=>document.activeElement===e));
  await launch.click();await field.fill("کتابهای");
  await openThread("ses_two");await articles("m3").waitFor();assert(await popup.isHidden());
  await launch.click();assert.equal(await field.inputValue(),"");
  await field.fill("کتابهای");assert.match(await result.innerText(),/پیامی پیدا نشد/);
  assert.deepEqual(suspicious,[]);
  await page.close();
 }
 console.log("Message search PASS from actual conversation at 320px, 390px, and 1440px; no search traffic.");
}finally{await browser.close();await app.close();}
