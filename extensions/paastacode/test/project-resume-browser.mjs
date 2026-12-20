import {openAgents,closeAgents} from "./open-agent-page.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/composer-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const sessions=[],messages=new Map(),prompts=[];let busy=false;
const changed=Date.now()-8400000;
sessions.push({id:"ses_idleA",title:"گفت‌وگوی جدید",directory:process.cwd(),time:{updated:changed}},{id:"ses_idleB",title:"گفت‌وگوی جدید",directory:process.cwd(),time:{updated:changed-7600000}},{id:"ses_long",title:"عنوان آزمایشی بلند برای بررسی چندخطی شدن فهرست گفت‌وگو در صفحهٔ باریک",directory:process.cwd(),time:{updated:changed-8600000}},{id:"ses_unknown",title:"بدون زمان",directory:process.cwd(),time:{updated:"invalid"}});
for(const session of sessions)messages.set(session.id,[]);
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){const session={id:"ses_"+(sessions.length+1),title:options.body.title,directory:process.cwd()};sessions.push(session);messages.set(session.id,[]);return session;}return sessions;}
  if(path==="/session/status")return {ses_idleA:{type:"busy"}};
  if(path==="/permission")return [];
  const id=path.split("/")[2];if(path.endsWith("/message"))return messages.get(id);
  if(path.endsWith("/abort")){busy=false;return true;}
  if(path.endsWith("/prompt_async")){prompts.push(options.body);messages.get(id).push({info:{id:"msg_"+prompts.length,role:"user"},parts:options.body.parts});return null;}
  return sessions.find(s=>s.id===id);
}};
const account={origin:"https://example.test",credentials:{token:"synthetic",aiKey:"synthetic"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},models:[{id:"professional",name:"Paasta DeepSeek V4 Flash · 🇮🇷 میزبانی ایران",input_modalities:["text","image"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300},{id:"economy",name:"GLM-5.3-Flash",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on("pageerror",error=>errors.push(error.message));
try{
 await page.goto(app.launchUrl);
 const rows=page.locator("#project-task-list button[data-task]");
 await rows.first().waitFor();
 assert.equal(rows.count&&await rows.count(),4);
 const first=page.locator('[data-task="ses_idleA"]'),second=page.locator('[data-task="ses_idleB"]'),unknown=page.locator('[data-task="ses_unknown"]');
 assert.notEqual(await first.locator("time").getAttribute("datetime"),await second.locator("time").getAttribute("datetime"));
 assert.equal(await unknown.locator("time").count(),0);
 await first.locator('[data-phase="running"]').waitFor();
 assert.equal(await second.locator(".project-task-status").count(),0);
 assert.equal(await second.locator(".project-task-arrow").count(),1);
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:900});
   assert.equal(await page.locator("#project-task-list").evaluate(el=>el.scrollWidth>el.clientWidth),false);
   await page.screenshot({path:".artifacts/project-resume-"+width+".png"});
 }
 await second.press("Enter");
 await page.locator('#sessions button[data-session="ses_idleB"][aria-current="true"]').waitFor({state:"attached"});
 assert(await page.locator("#project-tasks").isHidden());
 assert.deepEqual(errors,[]);
 console.log("Project resume browser passed 320/390/1440: real times, meaningful status, keyboard selection and no overflow");
}finally{await browser.close();await app.close();}
