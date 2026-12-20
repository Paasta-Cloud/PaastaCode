import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {createOpenCodeV2SessionAdapter} from "../src/opencode-v2-session-adapter.mjs";
import {buildOpenCodeV2ProbeConfig} from "../src/opencode-v2-config.mjs";

import {projectOpenCodeV2ReadOnlyTranscript} from "../src/opencode-v2-transcript.mjs";
const binary=process.env.PAASTACODE_V2_LAB_BINARY;
test("PaastaCode application server can read an owned native V2 chat and rejects foreign history",{skip:!binary,timeout:30000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-v2-app-"));
 const previous=process.env.PAASTACODE_HOME;
 process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs");
 const model="fixture-model",answer="V2 integration fixture answer";
 const requests=[];
 const relay=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   let data;try{data=JSON.parse(Buffer.concat(chunks).toString());}catch{}
   const ok=req.url==="/chat/completions"&&req.method==="POST"&&req.headers.authorization==="Bearer paasta-v2-loopback-fixture"&&data?.model===model&&data?.stream===true;
   requests.push(ok);
   if(!ok){res.writeHead(400,{"Content-Type":"application/json"}).end("{}");return;}
   res.writeHead(200,{"Content-Type":"text/event-stream"});
   const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
   res.end(frame({role:"assistant",content:answer})+frame({},"stop")+"data: [DONE]\n\n");
 });
 await new Promise(resolve=>relay.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+relay.address().port;
 const relayModel={name:"Fixture",toolcall:true,attachment:false,modalities:{input:["text"],output:["text"]},limit:{context:32000,output:4096}};
 const legacy={enabled_providers:["paasta"],model:"paasta/"+model,small_model:"paasta/"+model,provider:{paasta:{npm:"@ai-sdk/openai-compatible",models:{[model]:relayModel}}},agent:{build:{prompt:"Reply to the test."}}};
 const config=buildOpenCodeV2ProbeConfig(legacy,{relayBaseURL:origin}).config;
 try {
   await withOpenCodeV2Lab(binary,async({request,workspace})=>{
     let ready=false;
     for(let i=0;i<30&&!ready;i++){
       const {data}=await request("/api/model");
       ready=data?.data?.length===1&&data.data[0]?.providerID==="paasta"&&data.data[0]?.id===model;
       if(!ready)await new Promise(r=>setTimeout(r,150));
     }
     assert.equal(ready,true,"only the configured provider must be ready");
     const owned=new Set();
     const adapter=createOpenCodeV2SessionAdapter({request,workspace,ownsSession:id=>owned.has(id),recordSession:id=>owned.add(id),isolatedExclusive:true,projectMessages:projectOpenCodeV2ReadOnlyTranscript});
     const mine=await adapter.call("/session",{method:"POST",body:{title:"Owned V2 fixture"}});
     const other=(await request("/api/session",{method:"POST",body:{title:"Other V2 fixture"}})).data.data;
     const identity={id:"synthetic-owner",tenantId:"synthetic-tenant",name:"Fixture"};
     const account={origin,credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:identity,models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200,input_modalities:["text"]}],features:{},coding:{mode:"payg"}};},async identity(){return identity;}};
     // The actual application HTTP layer is used; only its injectable core instance and provider are synthetic.
     const runtime={url:null,password:"fixture",async start(){this.url=origin;},async stop(){this.url=null;},async call(path,options){
       if(path==="/permission"||path==="/question")return [];
       return adapter.call(path,options);
     }};
     const app=await startServer({workspace,account,runtime,deployment:{async state(){return {connected:false};}},auraCanary:false,evolutionCanary:false});
     const get=(path,authorized=true)=>fetch(app.url+"/api/"+path,{headers:authorized?{Authorization:"Bearer "+app.capability}:{}});
     try{
       await app.ensureReady();
       assert.equal((await get("sessions",false)).status,401);
       const records=await (await get("sessions")).json();
       assert.equal(records.some(row=>row.id===other.id),false);
       const empty=await get("messages?id="+mine.id);
       assert.equal(empty.status,200);
       assert.deepEqual(await empty.json(),[]);
       assert.notEqual((await get("messages?id="+other.id)).status,200);
       assert.deepEqual(requests,[]);
       // Native-side dispatch is explicit. Never convert an app prompt until its permission/billing gates exist.
       const posted=await request("/api/session/"+mine.id+"/prompt",{method:"POST",body:{text:"Say the fixed fixture reply.",resume:true}});
       assert.equal(posted.status,200);
       let final;
       for(let i=0;i<40&&!final;i++){
         const {data}=await request("/api/session/"+mine.id+"/message");
         final=data?.data?.find(row=>row.type==="assistant"&&row.time?.completed&&JSON.stringify(row.content??row.payload?.content??[]).includes(answer));
         if(!final)await new Promise(r=>setTimeout(r,150));
       }
       assert.ok(final,"native streaming must persist an assistant response");
       assert.deepEqual(requests,[true]);
       const opened=await get("messages?id="+mine.id);
       assert.equal(opened.status,200);
       const transcript=await opened.json();
       assert.equal(transcript.find(row=>row.info.id===final.id)?.parts.find(part=>part.type==="text")?.text,answer);
       assert.ok(transcript.some(row=>row.info.role==="user"&&row.parts.some(part=>part.text==="Say the fixed fixture reply.")));
       const updated=await (await get("sessions")).json();
       assert.ok(updated.some(row=>row.id===mine.id));
       assert.ok(updated.every(row=>row.id!==other.id));
       const latest=await adapter.call("/session/"+mine.id+"/message?limit=1");
       assert.deepEqual(latest.map(row=>row.info.role),["assistant"]);
       const two=await adapter.call("/session/"+mine.id+"/message?limit=2");
       assert.deepEqual(two.map(row=>row.info.role),["user","assistant"]);
     }finally{await app.close();}
   },{config});
 }finally{
   relay.closeAllConnections();await new Promise(resolve=>relay.close(resolve));
   if(previous===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=previous;
   await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:200});
 }
});
