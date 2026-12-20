import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-task-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-task-repo-"+process.pid);
await mkdir(workspace,{recursive:true});
const model={id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,
  max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200};
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[model],features:{}};},
  async request(){throw Error("unexpected external call");}};
const sessions=new Map(),history=new Map();let sequence=0;
const long="سنجش نمایش متن بلند "+("بسته‌بندی پروژه و کارایی رابط ".repeat(9));
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
  if(path==="/session"&&opts.method==="POST"){const id="ses_"+(++sequence),value={id,directory:workspace,title:"گفتگوی آزمایشی"};sessions.set(id,value);history.set(id,[]);return value;}
  if(path==="/session")return [...sessions.values()];
  if(path==="/session/status")return {};
  const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
  if(!found)return [];
  const [,id,suffix]=found;
  if(suffix==="/message")return history.get(id)||[];
  if(suffix==="/prompt_async"){
    const t=Date.now();
    history.get(id).push({info:{id:"msg_user"+sequence,role:"user",time:{created:t}},parts:opts.body.parts},
      {info:{id:"msg_action"+sequence,parentID:"msg_user"+sequence,role:"assistant",modelID:model.id,time:{created:t,completed:t+1}},
        parts:[{id:"prt_task",type:"tool",tool:"todowrite",callID:"call_task",state:{status:"completed",metadata:{todos:[
          {content:long,status:"pending"},{content:"Review src/UI.tsx",status:"in_progress"},{content:"بررسی",status:"completed"},{content:"نسخهٔ قدیم",status:"cancelled"}
        ]}}},{id:"prt_ok",type:"text",text:"ثبت آزمایشی کارها"}]});
    return {};
  }
  if(!suffix)return sessions.get(id);
  return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,height] of [[1440,840],[1176,372],[390,740],[320,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?"reduce":"no-preference"}),errors=[],requests=[];
  page.setDefaultTimeout(15000);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")requests.push(r.postDataJSON());});
  if(process.env.PAASTACODE_TEST_GLASS==="1")await page.addInitScript(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),taskPanel=page.locator("#agent-checklist"),list=page.locator("#agent-checklist-list");
  await draft.waitFor();await draft.fill("کار آزمایشی "+width);await draft.press("Enter");
  await page.getByText("ثبت آزمایشی کارها",{exact:true}).waitFor();await taskPanel.waitFor();
  if(process.env.PAASTACODE_TEST_GLASS==="1"){
   const paint=await taskPanel.evaluate(node=>{const s=getComputedStyle(node);return [s.backgroundColor,getComputedStyle(node.querySelector(":scope>.pc-vaso-host>[data-vaso]")??node).backdropFilter,s.boxShadow];});
   assert.match(paint[0],/\/ 0\.[1-9]/);assert.match(paint[1],/blur\((?:1\.45|3)px\)/);assert.match(paint[2],/inset/);
  }
  assert.equal(await list.isVisible(),false);
  if(width===1440&&process.env.PAASTACODE_TEST_GLASS==="1"){
   await page.mouse.move(0,0);
   await taskPanel.scrollIntoViewIfNeeded();
   const clip=await taskPanel.evaluate(panel=>{
    const rect=panel.getBoundingClientRect(),scroll=panel.closest("#conversation");
    const pattern=document.createElement("div");pattern.id="checklist-refraction-probe";
    pattern.style.cssText=`position:fixed;left:${rect.left-24}px;top:${rect.top-16}px;width:${rect.width+48}px;height:${rect.height+32}px;z-index:-1;pointer-events:none;background:repeating-linear-gradient(90deg,#0f141f 0 7px,#e6f4ff 7px 14px)`;
    scroll.style.isolation="isolate";scroll.prepend(pattern);
    return {x:Math.floor(rect.left+3),y:Math.floor(rect.top+11),width:130,height:22};
   });
   const lens=taskPanel.locator(".pc-vaso-host>[data-vaso]");
   await page.waitForFunction(()=>document.querySelector("#agent-checklist .pc-vaso-host feImage")?.getAttribute("href")?.startsWith("blob:"));
   assert.match(await lens.evaluate(el=>getComputedStyle(el).backdropFilter),/vaso-g/);
   const optic=await page.screenshot({clip});
   const restore=await lens.evaluate(el=>{const before=el.style.backdropFilter;el.style.backdropFilter="blur(1.45px) saturate(1.2)";return before;});
   const frost=await page.screenshot({clip});
   await taskPanel.evaluate(node=>{node.closest("#conversation").style.removeProperty("isolation");document.querySelector("#checklist-refraction-probe").remove();});
   await lens.evaluate((el,before)=>el.style.backdropFilter=before,restore);
   const changed=await page.evaluate(async buffers=>{
    const data=[];
    for(const buffer of buffers){
     const bitmap=await createImageBitmap(new Blob([new Uint8Array(buffer)],{type:"image/png"}));
     const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
     const context=canvas.getContext("2d");context.drawImage(bitmap,0,0);bitmap.close();
     data.push(context.getImageData(0,0,canvas.width,canvas.height).data);
    }
    return data[0].filter((v,i)=>i%4!==3&&Math.abs(v-data[1][i])>=8).length;
   },[Array.from(optic),Array.from(frost)]);
   assert.ok(changed>40,`checklist must visibly refract its backdrop: ${changed} channels differed`);
   console.log("Actual checklist refraction changed",changed,"pixel channels");
   const rect=await taskPanel.boundingBox();
   await page.mouse.move(rect.x+40,rect.y+4);
   const from=await lens.evaluate(el=>el.style.boxShadow);
   await page.mouse.move(rect.x+149,rect.y+4);
   await lens.page().waitForFunction(from=>document.querySelector("#agent-checklist .pc-vaso-host>[data-vaso]").style.boxShadow!==from,from);
   const after=await taskPanel.boundingBox();
   assert.deepEqual(after,rect,"edge reflection must not shift the card");
   await page.emulateMedia({reducedMotion:"reduce"});
   await page.mouse.move(rect.x+180,rect.y+4);
   const still=await lens.evaluate(el=>el.style.boxShadow);
   await page.mouse.move(rect.x+212,rect.y+4);
   assert.equal(await lens.evaluate(el=>el.style.boxShadow),still);
   await page.emulateMedia({reducedMotion:"no-preference"});
  }
  const toggle=taskPanel.locator(".progress-toggle");
  await toggle.focus();
  await toggle.press("Enter");
  assert.equal(await toggle.getAttribute("aria-expanded"),"true");
  assert.deepEqual(await taskPanel.locator("progress").evaluate(p=>[p.value,p.max]),[1,3]);
  const items=list.locator("button[data-slot=task-item]");
  await items.first().waitFor();
  assert.deepEqual(await list.locator(".pc-farsify-agent-task").evaluateAll(rows=>rows.map(row=>row.dataset.status)),["pending","in_progress","completed","cancelled"]);
  assert.deepEqual(await items.evaluateAll(rows=>rows.map(row=>[row.disabled,row.tabIndex,row.getAttribute("aria-checked")])),[[true,-1,"false"],[true,-1,"false"],[true,-1,"true"],[true,-1,"false"]]);
  await items.first().dispatchEvent("click");
  assert.equal(await items.first().getAttribute("aria-checked"),"false");
  assert.equal(requests.length,1);
  assert(await list.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
  assert.equal(await list.locator(".pc-farsify-task-state").first().evaluate(node=>getComputedStyle(node).clipPath),"none");
  assert(await taskPanel.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
  assert.deepEqual(await taskPanel.evaluate(node=>[getComputedStyle(node).overflowY,getComputedStyle(node).maxHeight,getComputedStyle(node).borderRadius]),["clip","none","12px"]);
  assert.equal(await list.locator(".pc-farsify-task-state").first().evaluate(node=>getComputedStyle(node).borderRadius),"999px");
  assert(await taskPanel.evaluate(node=>node.scrollHeight<=node.clientHeight+1),"the checklist fits its full contents");
  assert(await list.evaluate(node=>node.scrollHeight<=node.clientHeight+1),"task rows do not clip");
  assert(await items.nth(1).evaluate(node=>{
    const icon=node.querySelector("svg").getBoundingClientRect();
    const label=node.querySelector(":scope>span>span");
    const text=new Range();text.selectNodeContents(label);
    const line=text.getBoundingClientRect();
    return icon.left-line.right>=0&&icon.left-line.right<20;
  }),"English label remains adjacent to RTL task icon");
  if(width===1176){
    await list.locator("li").last().scrollIntoViewIfNeeded();
    await page.screenshot({path:".artifacts/farsify-tasks-1176-bottom.png",animations:"disabled"});
  }
  await toggle.evaluate(node=>{
    node.blur();
    const conversation=node.closest("#conversation");
    const delta=node.getBoundingClientRect().top-conversation.getBoundingClientRect().top;
    conversation.scrollTo({top:conversation.scrollTop+delta-6,behavior:"instant"});
  });
  await page.screenshot({path:".artifacts/farsify-tasks-"+width+".png",animations:"disabled"});
  const reference=[...history.values()].at(-1).at(-1).parts.find(part=>part.tool==="todowrite");
  reference.state.metadata.todos[0].status="completed";
  await page.waitForFunction(()=>document.querySelector("#agent-checklist-list .pc-farsify-agent-task")?.dataset.status==="completed");
  assert.deepEqual(await list.locator(".pc-farsify-agent-task").evaluateAll(rows=>rows.map(row=>row.dataset.status)),["completed","in_progress","completed","cancelled"]);
  assert.equal(await items.first().getAttribute("aria-checked"),"true");
  assert.deepEqual(await taskPanel.locator("progress").evaluate(p=>[p.value,p.max]),[2,3]);
  assert.match(await page.locator("#agent-checklist-count").textContent(),/2.*3/);
  await toggle.focus();
  await toggle.press("Space");
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  if(process.env.PAASTACODE_TEST_GLASS==="1"){
   const paint=await taskPanel.evaluate(node=>{const s=getComputedStyle(node);return [s.backgroundColor,getComputedStyle(node.querySelector(":scope>.pc-vaso-host>[data-vaso]")??node).backdropFilter,s.boxShadow];});
   assert.match(paint[0],/\/ 0\.[1-9]/);assert.match(paint[1],/blur\((?:1\.45|3)px\)/);assert.match(paint[2],/inset/);
  }
  assert.equal(await list.isVisible(),false);
  assert.equal(requests.length,1);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("Farsify task cards: native component, four statuses, read-only and no horizontal overflow at 320/390/1176-short/1440");
}finally{await browser.close();await app.close();}
