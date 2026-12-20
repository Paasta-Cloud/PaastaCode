import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";

test("local browser Full Access is restricted to one owned active chat and revocation is rechecked",async()=>{
 const base=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(base,"paasta-preview-consent-")));
 process.env.PAASTACODE_HOME=join(workspace,"state");
 const {startServer}=await import("../src/server.mjs");let app;
 const id="ses_LocalQa1",foreign="ses_ForeignQa1",own={id,title:"Fixture",directory:workspace};
 let statuses={[id]:{type:"busy"}};
 const runtime={url:null,async start(){this.url="http://127.0.0.1:1"},async stop(){},async call(path){
    if(path==="/session/status")return statuses;
    if(path==="/session/"+id)return own;
    if(path==="/session/"+foreign)return {id:foreign,directory:join(base,"other")};
    if(path==="/session")return [own];return [];
 }};
 const account={origin:"https://example.invalid",credentials:{token:"fixture",aiKey:"fixture"},async context(){
    return {account:{id:"local",tenantId:"tenant"},features:{},models:[{id:"fixture",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};
 }};
 try{
   app=await startServer({workspace,account,runtime,daemon:true});
   const call=(path,body,cap=app.capability)=>fetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+cap,"content-type":"application/json"},body:body&&JSON.stringify(body)});
   await call("state");await call("sessions");
   assert.equal((await call("access",{mode:"full"})).status,200);
   const request=async(action,verify)=>{
      await call("desk/next");
      const pending=call("desk/ask",{action,target:""},runtime.desktopBridge.PAASTA_DESK_TOKEN);
      let task;
      for(let i=0;i<80;i++){
        task=await (await call("desk/next")).json();if(task.id)break;
        await new Promise(r=>setTimeout(r,40));
      }
      assert.equal(task.action,action);
      try{await verify(task);}
      finally{await call("desk/result",{id:task.id,result:{status:"fixture"}});await pending;}
   };
   await request("layout",async task=>{
     assert.equal(task.previewScope,id);
     assert.equal((await call("desk/result",{id:task.id,check:true,previewScope:id})).status,200);
     assert.equal((await call("access",{mode:"review"})).status,200);
     assert.equal((await call("desk/result",{id:task.id,check:true,previewScope:id})).status,409);
   });
   await request("outline",async task=>assert.equal(task.previewScope,undefined));
   assert.equal((await call("access",{mode:"full"})).status,200);
   await request("click",async task=>assert.equal(task.previewScope,undefined));
   await request("html",async task=>assert.equal(task.previewScope,undefined));
   statuses={[id]:{type:"busy"},[foreign]:{type:"busy"}};
   await request("outline",async task=>assert.equal(task.previewScope,undefined));
   statuses={[foreign]:{type:"busy"}};
   await request("scroll",async task=>assert.equal(task.previewScope,undefined));
 }finally{
   await app?.close();
   assert.equal(dirname(workspace),base);assert.match(basename(workspace),/^paasta-preview-consent-/);
   await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});


test("verified local browser operations skip repeat consent but images, clicks, and new URLs still prompt",{timeout:30000},async()=>{
 const {EventEmitter}=await import("node:events");
 const {attachDesktop}=await import("../desktop/agent-control.cjs");
 const window=new EventEmitter();window.webContents={send(){}};window.isVisible=()=>true;window.isMinimized=()=>false;window.focus=()=>{};
 let current="http://127.0.0.1:8787/",identity="one",task=null,resolveResult,confirmed=0,checks=0,revision=1,onReveal=null;
 const actual=[];
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
   if(url.endsWith("/next")){
     const next=task;task=null;return Response.json(next??{});
   }
   const data=JSON.parse(options.body);
   if(data.check){if(data.previewScope)checks++;return Response.json({ok:true});}
   resolveResult?.(data.result);return Response.json({ok:true});
 };
 const detach=attachDesktop({window,workspace:process.cwd(),service:{url:"http://127.0.0.1:1",capability:"test"},
   confirm:async()=>{confirmed++;return {response:1};},
   workspaceBrowser:{action:()=>({manual:false}),current:()=>current,identity:()=>identity,
      reviewSnapshot:()=>({url:current,origin:new URL(current).origin,tab:identity,revision}),
      reviewCurrent:p=>p.tab===identity&&p.url===current&&p.revision===revision,
      waitForReveal:async()=>{onReveal?.();return true;},agent:async action=>{actual.push(action);return {action};}}});
 try{
   let seq=0;
   async function run(action,previewScope="ses_Fixture",target=action==="open"?current:""){
     return new Promise((resolve,reject)=>{
       const timeout=setTimeout(()=>reject(Error("Timed out waiting for desktop fixture")),5000);
       resolveResult=value=>{clearTimeout(timeout);resolve(value);};
       task={id:"check_"+(++seq),action,target,previewScope};
     });
   }
   assert.match((await run("open")).status,/No new navigation/);
   assert.deepEqual(await run("outline"),{action:"outline-summary"});
   assert.deepEqual(await run("layout"),{action:"layout"});
   assert.equal(confirmed,0);assert.equal(checks,8);assert.deepEqual(actual,["outline-summary","layout"]);
   assert.deepEqual(await run("screenshot",null),{action:"screenshot"});
   assert.deepEqual(await run("click",null),{action:"click"});
   assert.deepEqual(await run("open","ses_Fixture",current+"different"),{action:"open"});
   assert.equal(confirmed,3);
   onReveal=()=>{identity="two";revision++;onReveal=null;};
   assert.match((await run("outline")).error,/preview changed/);
   assert.equal(confirmed,3);assert.equal(actual.at(-1),"open");
   current="http://127.0.0.1:9999/";
   assert.deepEqual(await run("layout"),{action:"layout"});
   assert.equal(confirmed,3);
   assert.deepEqual(await run("outline",null),{action:"outline"});
   assert.equal(confirmed,4);
 }finally{detach();globalThis.fetch=originalFetch;}
});
