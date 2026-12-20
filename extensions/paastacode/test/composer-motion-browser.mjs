import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-motion-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-motion-repo-"+process.pid);
await mkdir(workspace,{recursive:true});
const glm="z-ai/glm-5.3-flash",alternate="fixture-alternate";
const rows=[glm,alternate].map(id=>({id,name:id===glm?"GLM 5.3 Flash":"Fixture Alternate",input_modalities:["text"],
  supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:rows,features:{}};},
  async request(){throw Error("unexpected external call");}};
const sessions=new Map(),history=new Map(),active=new Map();let sequence=0,pendingReasoning;
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
  if(path==="/session"&&opts.method==="POST"){const id="ses_"+(++sequence),value={id,directory:workspace,title:"گفتگوی آزمایشی"};sessions.set(id,value);history.set(id,[]);return value;}
  if(path==="/session")return [...sessions.values()];
  if(path==="/session/status")return Object.fromEntries([...active].filter(([,busy])=>busy).map(([id])=>[id,{type:"busy"}]));
  const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
  if(!found)return [];
  const [,id,suffix]=found;
  if(suffix==="/message")return history.get(id)||[];
  if(suffix==="/prompt_async"){
    active.set(id,true);const t=Date.now();
    history.get(id).push({info:{id:"msg_user"+sequence,role:"user",time:{created:t}},parts:opts.body.parts});
    const addReasoning=()=>history.get(id).push({info:{id:"msg_note"+sequence,parentID:"msg_user"+sequence,role:"assistant",modelID:glm,time:{created:t}},
        parts:[{id:"prt_reason",type:"reasoning",text:"مرحلهٔ آزمایشی بررسی"}]});
    pendingReasoning=addReasoning;
    return {};
  }
  if(!suffix)return sessions.get(id);
  return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});


const before=process.argv.includes("--before");
try{
 for(const width of (before?[390,1440]:[320,390,1440])){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:"no-preference"});
  page.setDefaultTimeout(7500);
  let writes=0;await page.route("**/api/access",route=>{
   if(route.request().method()==="POST"){writes++;return route.fulfill({status:403,json:{error:"no writes in motion fixture"}});}
   return route.continue();
  });
  await page.goto(app.launchUrl);
  const control=page.locator('#farsify-composer-access [role="combobox"]');
  await control.waitFor();
  const measure=async()=>{await control.press("Enter");return page.locator("#farsify-composer-access .glide-select__menu").evaluate(menu=>{
   const style=getComputedStyle(menu), composer=getComputedStyle(document.querySelector("#composer"));
   const panel=menu.getBoundingClientRect();
   const motion=menu.getAnimations().map(anim=>anim.animationName??anim.transitionProperty);
   const coords=[panel.left,panel.top,panel.right,panel.bottom];
   return {motion,overflow:composer.overflowY,pref:matchMedia("(prefers-reduced-motion: reduce)").matches,coords,scrollWidth:document.documentElement.scrollWidth};
  });};
  const result=await measure();
  console.log("access",width,result);
  if(!before){
   assert(result.motion.includes("pc-pop-up")||result.motion.includes("pc-pop-down"),"popup has real entrance animation");
   assert(result.scrollWidth<=width+1);
   const first=page.locator("#farsify-composer-access [role=option]").first();
   await page.waitForFunction(()=>!document.querySelector("#farsify-composer-access .glide-select__menu").getAnimations().some(a=>a.playState==="running"));
   assert(await first.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return el.contains(at);}),"top option is painted and clickable beyond composer edge");
   await control.press("Escape");await page.locator("#farsify-composer-access .glide-select__menu").waitFor({state:"detached"});
   await page.locator("#prompt-plus").evaluate(btn=>btn.click());
   assert(await page.locator(".context-menu:popover-open").evaluate(el=>el.getAnimations().some(a=>a.animationName==="pc-pop-down")),"attachment menu has live motion");
   await page.keyboard.press("Escape");
   await page.emulateMedia({reducedMotion:"reduce"});
   assert.deepEqual((await measure()).motion,[],"OS reduced motion");
   await control.press("Escape");await page.locator("#farsify-composer-access .glide-select__menu").waitFor({state:"detached"});
   await page.emulateMedia({reducedMotion:"no-preference"});
   if(width<641)await page.locator("#menu").click();
   await page.locator("#sidebar-settings-open").click();
   const motion=page.locator(".appearance-motion-original [role=switch][aria-describedby=appearance-motion-hint]");
   await motion.waitFor();
   if(await motion.getAttribute("aria-checked")==="true")await motion.press("Space");
   await page.waitForFunction(()=>document.documentElement.dataset.prefMotion==="reduce");
   await page.keyboard.press("Escape");await page.locator("#sidebar-settings").waitFor({state:"hidden"});
   assert.deepEqual((await measure()).motion,[],"app reduced motion");
  }
  assert.equal(writes,0);await page.close();
 }
}finally{await browser.close();await app.close();}

