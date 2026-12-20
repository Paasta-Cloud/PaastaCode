import assert from "node:assert/strict";
import {mkdir,readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {resolve} from "node:path";
process.env.PAASTACODE_HOME=resolve(".artifacts/browser-state-"+process.pid);
const {chromium}=createRequire(import.meta.url)("playwright");
const {startServer}=await import("../src/server.mjs");
const sessionId="ses_browserSynthetic";
const sessions=[{id:sessionId,title:"بررسی ساختار پروژه",directory:process.cwd()}];
const messages=[{info:{role:"user"},parts:[{type:"text",text:"ساختار پروژه را بررسی کن."}]},
  {info:{role:"assistant"},parts:[{type:"text",text:"مسیرهای پروژه بررسی شدن. برای شروع، فایل ورودی را باز کن.\n\n```js\nconst message = '<script>alert(1)</script>';\nconsole.log(message);\n```"}]}];
let coding,lastDailyLimit;let grants=0,saves=0,deletes=0,safeDelete=true,connected=false,identity="synthetic-user",busy=false,lastParts,failCreate=false;
const account={origin:"https://console.paasta.cloud",credentials:null,
  async context(){return {...(coding?{coding,features:{codingUsage:true}}:{}),account:{id:identity,tenantId:"synthetic-tenant",name:"حساب آزمایشی",balanceToman:100000},models:[{id:"synthetic",name:"مدل آزمایشی",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300},{id:"test/kimi-k2.7-code",name:"Kimi K2.7 Code",supported_parameters:["tools"],input_toman_per_million:200,output_toman_per_million:400}]};},
  async begin(){return {url:"https://console.paasta.cloud/cli/authorize?code=TEST-TEST",code:"TEST-TEST"};},
  async poll(){this.credentials={token:"synthetic"};return {pending:false};},
  async connect(dailyLimit){lastDailyLimit=dailyLimit;this.credentials.aiKey="synthetic";connected=true;return {dailyLimitToman:50000};},
  async logout(){this.credentials=null;},
  async request(_path,options={}){
    if(_path==='/api/coding/usage')return {...coding,plan:'حرفه‌ای',startsAt:'2026-10-01T00:00:00Z',endsAt:'2026-11-01T00:00:00Z',quotas:{week:{remainingPercent:75,resetAt:'2026-10-22T00:00:00Z'}}};
    if(options.method==="PUT"){saves++;this.saved={...options.body,revision:1};return {id:this.saved.id,revision:1};}
    if(options.method==="DELETE"){
      const revision=Number(new URL(_path,this.origin).searchParams.get("revision"));
      if(revision!==this.saved.revision)throw Object.assign(new Error("گفتگو در حساب تغییر کرده است. نسخهٔ تازه را باز کنید."),{status:409});
      deletes++;this.saved=null;return {ok:true,deleted:true};
    }
    if(_path.includes("?id="))return {...this.saved,features:safeDelete?{conditionalDelete:true}:undefined};return {sessions:this.saved?[this.saved]:[]};
  }};
let pending=true;
const runtime={url:null,password:"synthetic",
  async start(){this.url="http://127.0.0.1:1";},async stop(){this.url=null;},
  async call(path,options={}){
    if(path==="/session"){if(options.method==="POST"&&failCreate){failCreate=false;throw new Error("خطای آزمایشی ساخت گفتگو");}return options.method==="POST"?sessions[0]:sessions;}
    if(path==="/session/"+sessionId)return sessions[0];
    if(path.endsWith("/message"))return messages;
    if(path==="/session/status")return busy?{[sessionId]:{type:"busy"}}:{};
    if(path==="/permission")return pending?[{id:"per_test",sessionID:sessionId,permission:"edit",patterns:["src/index.ts"],metadata:{diff:"--- src/index.ts\n+++ src/index.ts\n+const safe = true;"}}]:[];
    if(path.endsWith("/reply")){pending=false;grants++;return true;}
    if(path.endsWith("prompt_async")){lastParts=options.body.parts;messages.push({info:{role:"user"},parts:lastParts});busy=true;return null;}
    throw new Error("Unexpected mock route "+path);
  }};
await mkdir(".artifacts",{recursive:true});
const app=await startServer({account,runtime});console.log("Browser fixture started");
const browser=await chromium.launch({headless:true,channel:process.env.PAASTACODE_BROWSER_CHANNEL||(process.platform==="win32"?"msedge":undefined)});
console.log("Browser launched");const page=await browser.newPage({viewport:{width:1440,height:1000}});

try{
 coding={active:false,mode:'paused',canConnectWithoutLimit:false};
 const stage=process.env.PAASTA_SETUP_STAGE||'after';
 await page.context().route('**/*',r=>{
   const target=new URL(r.request().url());
   if(target.origin===app.url)return r.continue();
   if(target.origin==='https://console.paasta.cloud')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   return r.abort();
 });
 for(const width of [1440,320]){
   await page.setViewportSize({width,height:820});
   await page.goto(app.launchUrl);
   await page.locator('#login').click();
   await page.locator('#subscription-onboarding').waitFor({state:'visible',timeout:12000});
   await page.screenshot({path:'.artifacts/setup-'+stage+'-'+width+'.png'});
   if(stage!=='before'){
     assert.equal(await page.locator('#subscription-wallet').count(),0);
     assert.equal(await page.locator('#subscription-buy').isVisible(),true);
     assert.equal(await page.locator('#studio-start').isVisible(),true);
     assert.equal(await page.locator('#composer').isVisible(),false);
     assert(await page.locator('#subscription-onboarding').evaluate(n=>{
       const center=r=>(r.left+r.right)/2, rect=n.getBoundingClientRect();
       return n.scrollWidth<=n.clientWidth&&Math.abs(center(rect)-center(document.querySelector("#workspace-actions").getBoundingClientRect()))<2;
     }));
     const [newTab]=await Promise.all([page.waitForEvent('popup'),page.locator('#subscription-buy').click()]);
     assert.equal(newTab.context(),page.context());
     await newTab.waitForURL("https://console.paasta.cloud/paastacode");
     await newTab.close();
     assert.equal(await page.locator('#local-preview,#studio').count(),0);
     await page.locator('#studio-start').click();
     await page.locator('#media-studio-page.sidebar-page[open]').waitFor();
     await page.locator('#media-studio-back').click();
     await page.locator('#subscription-onboarding').waitFor();
   }
   if(width<640)await page.locator('#menu').click();
   await page.locator('#logout').click();
   await page.locator('#login').waitFor();
 }
}finally{await browser.close();await app.close();}
