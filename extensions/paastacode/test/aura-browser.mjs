
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/aura-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/aura-browser-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
let sessions=0,calls=0;const items=new Map(),history=new Map();
const account={origin:"https://console.paasta.cloud",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"desktop-a",tenantId:"tenant-fixture",name:"Test Account"},coding:{mode:"payg",active:true},features:{},
 models:[{id:"fixture",name:"Fixture Model",input_modalities:["text"],supported_parameters:["tools","reasoning_effort"],
 context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10}]};},async request(){return {};}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session"&&opts.method==="POST"){const id="ses_"+(++sessions),item={id,title:"گفتگوی آزمایشی",directory:workspace};items.set(id,item);history.set(id,[]);return item;}
 if(path==="/session")return [...items.values()];
 if(path==="/session/status")return {};
 const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
 if(found){
  const [,id,kind]=found;
  if(kind==="/message")return history.get(id)||[];
  if(!kind)return items.get(id);
  if(kind==="/prompt_async"){
    const call=++calls,t=Date.now();
    history.get(id).push({info:{id:"msg_user"+call,role:"user",time:{created:t}},parts:opts.body.parts},
      {info:{id:"msg_assistant"+call,parentID:"msg_user"+call,role:"assistant",modelID:"fixture",providerID:"paasta",time:{created:t,completed:t+1},finish:"stop",
        tokens:{input:80,output:10,reasoning:4,cache:{read:20,write:0}}},parts:[{type:"text",text:"پاسخ آزمایشی"}]});
    return null;
  }
 }
 return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:true});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,height] of [[1440,840],[390,740],[320,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:"reduce"}),errors=[],requests=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")requests.push(r.postDataJSON());});
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),dialog=page.locator(".aura-dialog");
  await draft.waitFor();page.setDefaultTimeout(7500);
  if(width===390)await page.evaluate(()=>document.documentElement.dataset.theme="light");
  await draft.fill("/aura برآورد یک اصلاح معمولی");await draft.press("Enter");
  await dialog.getByRole("button",{name:"بررسی",exact:true}).click();
  await dialog.getByText("Fixture Model · معمولی").waitFor();
  assert.equal(calls,requests.length+((width===1440)?0:width===390?1:2));
  assert.equal(requests.length,0);
  await dialog.getByRole("button",{name:"اعمال سطح تفکر",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  await draft.fill("کار معمولی");await draft.press("Enter");
  await page.getByText("پاسخ آزمایشی",{exact:true}).waitFor();
  assert.equal(requests.length,1);assert.equal(requests[0].reasoningEffort,"medium");
  assert.match(requests[0].requestId,/^[a-f0-9-]{36}$/);
  await draft.fill("/aura");await draft.press("Enter");
  await dialog.getByText("پاسخ کامل شد",{exact:true}).waitFor();
  assert.match(await dialog.innerText(),/توکن ورودی[\s\S]*100[\s\S]*توکن خروجی[\s\S]*14/);
  assert.match(await dialog.innerText(),/نتیجه هنوز راستی‌آزمایی نشده/);
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  const path="fixture"+width+".txt",native=join(workspace,path);
  await writeFile(native,"fixture before");
  await dialog.getByText("نسخهٔ فایل‌ها",{exact:true}).click();
  await dialog.getByRole("textbox",{name:"مسیر فایل‌ها"}).fill(path);
  await dialog.getByRole("button",{name:"ساخت نقطه",exact:true}).click();
  const entry=dialog.locator(".aura-file-entry").filter({hasText:path});
  await entry.getByRole("button",{name:"بررسی نسخه",exact:true}).waitFor().catch(async error=>{console.error(await dialog.innerText());throw error;});
  await writeFile(native,"fixture after");
  await entry.getByRole("button",{name:"بررسی نسخه",exact:true}).click();
  await dialog.getByRole("button",{name:"بازگردانی این فایل",exact:true}).click();
  assert.equal(await readFile(native,"utf8"),"fixture after");
  await dialog.getByRole("button",{name:"تأیید بازگردانی",exact:true}).click();
  await dialog.getByText("فایل بازگردانده شد و نسخهٔ قبلی‌اش محفوظ است.",{exact:true}).waitFor();
  assert.equal(await readFile(native,"utf8"),"fixture before");
  await dialog.getByText("نسخهٔ فایل‌ها",{exact:true}).click();

  await page.screenshot({path:".artifacts/aura-canary-"+width+".png",animations:"disabled"});
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("AURA browser canary passes at 320/390/1440");
}finally{await browser.close();await app.close();}

