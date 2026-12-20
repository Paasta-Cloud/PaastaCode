import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/calm-composer-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/calm-composer-repo-"+process.pid);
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


try{
 for(const width of [320,390,1440]){
   const page=await browser.newPage({viewport:{width,height:820}}),errors=[],writes=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
   page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))writes.push(new URL(r.url()).pathname);});
   await page.addInitScript(()=>{window.paastacodeDesktop={transcribe:async()=>"",allowVoice:async()=>false};});
   await page.goto(app.launchUrl);
   const form=page.locator("#composer"),prompt=page.locator("#prompt"),access=form.locator('#farsify-composer-access [role="combobox"]');
   await access.waitFor();await form.locator('#farsify-composer-send button').waitFor();
   const emptyHeight=await prompt.evaluate(el=>el.getBoundingClientRect().height);
   assert.ok(emptyHeight>=36&&emptyHeight<=55,[width,emptyHeight]);
   await prompt.fill("یک متن تست برای باکس پیام.");
   await prompt.press("Shift+Enter");
   assert.equal(await prompt.inputValue(),"یک متن تست برای باکس پیام.\n");
   await prompt.fill("یک متن تست برای باکس پیام.\n".repeat(12));
   const longHeight=await prompt.evaluate(el=>el.getBoundingClientRect().height);
   assert.ok(longHeight>emptyHeight&&longHeight<=146,[width,emptyHeight,longHeight]);
   await prompt.fill("یک پیام کوتاه برای تست طراحی تازه.");
   await page.locator("#attachment-files").setInputFiles(Array.from({length:6},(_,i)=>({name:"fixture-"+i+"-a-very-long-title.txt",mimeType:"text/plain",buffer:Buffer.from("fixture-"+i)})));
   await page.locator("#attachments .attachment").nth(5).waitFor({state:"attached"});
   const geom=await form.evaluate(el=>{
    const rect=s=>{const r=el.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,mid:r.y+r.height/2};};
    const tray=el.querySelector("#attachments");
    return {form:rect("#prompt"),send:rect("#farsify-composer-send button"),voice:rect("#prompt-voice"),model:rect(".composer-model-face"),plus:rect("#prompt-plus"),access:rect("#farsify-composer-access [role=combobox]"),label:rect("#farsify-composer-access [role=combobox] .glide-select__label"),tray:[tray.clientWidth,tray.scrollWidth,tray.clientHeight,tray.scrollHeight],width:document.documentElement.scrollWidth};
   });
   assert.equal(geom.width,width);
   assert.ok(geom.send.right<=geom.voice.left+1&&geom.voice.right<=geom.model.left+1&&geom.model.right<=geom.access.left+1&&geom.access.right<=geom.plus.left+1,JSON.stringify(geom));
   assert.ok([geom.voice,geom.model,geom.access,geom.plus].every(r=>Math.abs(r.mid-geom.send.mid)<=3),JSON.stringify(geom));
   assert.ok(geom.label.width>=39&&geom.model.width>=50,JSON.stringify(geom));
   assert.ok(geom.tray[1]<=geom.tray[0]+1&&geom.tray[2]<=113,JSON.stringify(geom));
   if(width===320)assert.ok(geom.tray[3]>geom.tray[2],JSON.stringify(geom));
   await page.screenshot({path:".artifacts/calm-composer-"+width+".png",animations:"disabled"});
   await access.press("Enter");
   await form.locator("#farsify-composer-access .glide-select__menu").waitFor();
   await page.keyboard.press("Escape");assert.equal(await access.getAttribute("aria-expanded"),"false");
   assert.equal(writes.some(route=>/prompt|access/.test(route)),false);
   assert.deepEqual(errors,[]);
   console.log(width,JSON.stringify({emptyHeight,longHeight,access:geom.label.width,model:geom.model.width,attachmentTray:geom.tray}));
   await page.close();
 }
}finally{await browser.close();await app.close();}
