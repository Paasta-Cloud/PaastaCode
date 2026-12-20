
import assert from "node:assert/strict";
import {mkdir,realpath} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const fixturePath=resolve(".artifacts/context-project-"+process.pid);
await mkdir(fixturePath,{recursive:true});
const workspace=await realpath(fixturePath);
process.env.PAASTACODE_HOME=resolve(".artifacts/context-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const owner={id:"12345678-1234-4234-8234-123456789abc",tenantId:"12345678-1234-4234-8234-123456789abd",name:"Test Account"};
const account={origin:"https://console.paasta.cloud",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},creditWeights:{weights:{"test/model":1}},models:[
  {id:"test/model",name:"Fixture Model",supported_parameters:["tools"],context_length:1024,max_output_tokens:128,codingSubscription:true,input_toman_per_million:"150000",output_toman_per_million:"650000"}
 ]};},async request(){return {};}};
const data=new Map(),history=new Map();let sessions=0,compact=0,restore=0,prompt=0,manualTarget=null;
const create=(label)=>{const id="ses_"+(++sessions),item={id,title:label,directory:workspace,time:{created:Date.now(),updated:Date.now()}};data.set(id,item);history.set(id,[]);return item;};
const seed=()=>{const item=create("گفتگوی آزمایشی "+(sessions+1));const now=Date.now();history.get(item.id).push(
 {info:{id:"msg_original",role:"user",time:{created:now}},parts:[{type:"text",text:"پیشینهٔ اصلی"}]},
 {info:{id:"msg_response",parentID:"msg_original",role:"assistant",modelID:"test/model",providerID:"paasta",time:{created:now,completed:now},tokens:{input:120,output:50,reasoning:0,cache:{read:0,write:0}}},parts:[{type:"text",text:"نتیجهٔ قبلی"}]});
 return item;};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session"&&opts.method==="POST")return seed();
 if(path==="/session")return [...data.values()];
 if(path==="/session/status")return {};
 if(/\/prompt/.test(path))prompt++;
 const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
 if(found){
  const [,id,kind]=found;
  if(kind==="/message")return history.get(id)||[];
  if(kind==="/summarize"){
   assert.equal(opts.body.modelID,"test/model");compact++;manualTarget=id;
   const now=Date.now();
   history.get(id).push(
    {info:{id:"msg_cp",role:"user",time:{created:now}},parts:[{type:"compaction",auto:false}]},
    {info:{id:"msg_summary",parentID:"msg_cp",role:"assistant",summary:true,modelID:"test/model",providerID:"paasta",time:{created:now,completed:now},finish:"stop",tokens:{input:100,output:10,reasoning:0,cache:{read:0,write:0}}},parts:[{type:"text",text:"تصمیم‌ها و گام بعد"}]});
   return true;
  }
  if(kind==="/fork"){
   assert.equal(id,manualTarget);assert.equal(opts.body.messageID,"msg_cp");restore++;
   const child=create("نسخه قبل از خلاصه‌سازی");history.set(child.id,history.get(id).slice(0,2));return child;
  }
  if(!kind)return data.get(id);
 }
 return [];
}};
const app=await startServer({workspace,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,height] of [[1440,840],[390,740],[320,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:"reduce"}),errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  const start=[compact,restore,prompt];
  const original=seed();
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),menu=page.locator("#prompt-slash"),dialog=page.locator(".pa-context-dialog");
  await draft.waitFor();page.setDefaultTimeout(7500);
  await draft.fill("/clear");await draft.press("Enter");
  assert.equal(await draft.inputValue(),"");
  const row=page.locator('#sessions button[data-session="'+original.id+'"]');
  await row.waitFor({state:"attached"}).catch(async error=>{
    const response=await fetch(app.url+"/api/sessions",{headers:{Authorization:"Bearer "+app.capability}});
    console.error("Context fixture session inventory",response.status,(await response.json()).length);
    throw error;
  });
  await row.evaluate(button=>button.click());
  await page.getByText("پیشینهٔ اصلی",{exact:true}).waitFor();
  if(width===390)await page.evaluate(()=>document.documentElement.dataset.theme="light");
  await draft.fill("/");await menu.waitFor();
  assert.equal(await menu.getByRole("option").count(),6);
  assert(await menu.evaluate(n=>{const r=n.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}));
  await page.screenshot({path:".artifacts/context-slash-"+width+".png",animations:"disabled"});
  await draft.press("Escape");assert.equal(await menu.isVisible(),false);assert.equal(await draft.inputValue(),"/");
  await draft.fill("/context");await draft.press("Enter");
  await dialog.getByText("حجم زمینه",{exact:true}).waitFor();
  assert.match(await dialog.innerText(),/170 \/ 1,024/);
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.screenshot({path:".artifacts/context-metric-"+width+".png",animations:"disabled"});
  await dialog.getByRole("button",{name:"بستن",exact:true}).click();
  await draft.fill("/compact");await draft.press("Enter");
  await dialog.getByRole("button",{name:"ادامه از اینجا",exact:true}).waitFor().catch(async error=>{console.error(JSON.stringify({width,errors,detail:await dialog.innerText(),notice:await page.locator("#notice").textContent()}));throw error;});
  assert.match(await dialog.innerText(),/تقریبی با تعرفهٔ فعلی/);
  assert.equal(compact,start[0]+1);
  await dialog.getByRole("button",{name:"بستن",exact:true}).click();
  const bubble=page.locator(".pa-context-bubble");
  await bubble.getByText("زمینه خلاصه شد").waitFor();
  assert.equal(await page.getByText("پیشینهٔ اصلی",{exact:true}).count(),1);
  await bubble.getByRole("button",{name:"نقاط بازگشت",exact:true}).click();
  await dialog.getByRole("button",{name:"ادامه از اینجا",exact:true}).click();
  assert.equal(restore,start[1]);
  await dialog.getByRole("button",{name:"ساخت گفتگوی جدا",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  await page.waitForFunction(()=>document.querySelector("#sessions [aria-current=true]")?.textContent.includes("نسخه قبل از خلاصه"));
  assert.equal(await bubble.count(),0);
  assert.equal(restore,start[1]+1);
  assert.equal(prompt,start[2]);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("context commands, price and safe checkpoint at 320/390/1440 passed");
}finally{await browser.close();await app.close();}

