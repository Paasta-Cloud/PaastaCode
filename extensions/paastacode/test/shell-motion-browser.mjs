import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/shell-motion-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/shell-motion-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_one",title:"One fixture chat",directory:workspace},{id:"ses_two",title:"Two fixture chat",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){if(route==="/session")return sessions;if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);return [];}};
let app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,motion,appReduce] of [[1440,"no-preference",false],[650,"no-preference",false],[650,"reduce",false],[650,"no-preference",true]]){
   const page=await browser.newPage({viewport:{width,height:820},reducedMotion:motion}),errors=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
   await page.addInitScript(()=>{window.paastacodeDesktop={nativeWorkspace:true,menu(){},layout(){},onDraft(){},onShortcut(){},async projects(){return [{folder:"current_fixture",name:"Current fixture",current:true}];}};});
   await page.goto(app.launchUrl);
   await page.locator("#desktop-native-menu").waitFor({state:"attached"});
   await page.locator("[data-current-project] .project-rail-folder").waitFor({state:"attached"});
   await page.locator(".pa-header-menu button[aria-expanded]").waitFor({state:"attached"});
   if(appReduce)await page.evaluate(()=>document.documentElement.dataset.prefMotion="reduce");
   const result=await page.evaluate(isNarrow=>{
     const root=document;
     function measure(selector,name){
       const el=root.querySelector(selector);
       if(!el)return null;
       const anim=el.getAnimations().find(a=>a.animationName===name);
       if(!anim)return null;
       anim.pause();anim.currentTime=20;
       const start={opacity:Number(getComputedStyle(el).opacity),translate:getComputedStyle(el).translate};
       anim.currentTime=Number(anim.effect.getTiming().duration)-5;
       const end={opacity:Number(getComputedStyle(el).opacity),translate:getComputedStyle(el).translate};
       anim.finish();return {start,end};
     }
     const native=root.querySelector("#desktop-native-menu");
     native.querySelector("summary").click();
     const menu=measure("#app-menus","pc-shell-menu-in");native.querySelector("summary").click();
     let drawer=null;
     if(isNarrow){root.querySelector("#desk-rail").click();drawer=measure("#rail","pc-shell-rail-in");}
     const folder=root.querySelector("[data-current-project] .project-rail-folder");
     if(folder.getAttribute("aria-expanded")==="true")folder.click();
     folder.click();
     const chats=measure("[data-current-project] .project-rail-chats","pc-shell-section-in");
     return {menu,drawer,chats};
   },width<900);
   const disabled=motion==="reduce"||appReduce;
   const targets=width<900?["menu","drawer","chats"]:["menu","chats"];
   for(const name of targets){
     if(disabled){assert.equal(result[name],null);continue;}
     assert.ok(result[name],name+" did not animate");
     assert.ok(result[name].start.opacity<result[name].end.opacity,JSON.stringify(result[name]));
     assert.notEqual(result[name].start.translate,result[name].end.translate);
   }
   if(width<900)await page.locator("#desk-rail").click();
   const trigger=page.locator(".pa-header-menu button[aria-expanded]");
   const frame=page.locator(".pa-header-menu>div>div:first-child");
   const before=await frame.evaluate(e=>e.getBoundingClientRect().width);
   assert.ok(before<=42);
   await trigger.evaluate(e=>e.click());
   await page.waitForFunction(()=>document.querySelector(".pa-header-menu")?.dataset.open==="true");
   const samples=await frame.evaluate(async e=>{
     const frames=[];
     for(let i=0;i<16;i++){frames.push(e.getBoundingClientRect().width);await new Promise(requestAnimationFrame);}
     return frames;
   });
   assert.ok(samples.at(-1)>160,JSON.stringify(samples));
   if(disabled)assert.ok(samples.every(w=>w===samples[0]),JSON.stringify(samples));
   else assert.ok(samples.some(w=>w>42&&w<160),JSON.stringify(samples));
   assert.deepEqual(errors,[]);
   await page.close();
 }
 console.log("Shell motion observed through opener controls: desktop menu, project menu, project disclosure and mobile drawer; zero under OS and app reduction");
}finally{await browser.close();await app.close();}
