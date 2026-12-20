import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-reservation-engine-")));
process.env.PAASTACODE_HOME=join(workspace,"fixture-state");
const {CodeRuntime,providerConfig}=await import("../src/runtime.mjs");
test("pinned engine dispatches full, opt-in short, then full output in the same session",{timeout:85000},async()=>{
 const runtime=new CodeRuntime(workspace);
 let compact=false,requests=[];
 const provider=createServer(async(req,res)=>{
   if(req.method==="GET"){res.end(JSON.stringify(compact?{maxOutputTokens:2048}:{}));return;}
   let raw="";for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw);
   const item=body.messages?.findLast(m=>m.role==="user");
   if(JSON.stringify(item||"").includes("WIRE-FIXTURE"))requests.push({max:body.max_tokens??body.max_completion_tokens,model:body.model,task:req.headers["x-paasta-task-budget"],input:item.content});
   res.writeHead(200,{"content-type":"text/event-stream"});
   for(const [delta,finish_reason] of [[{content:"ok"},null],[{},"stop"]]){
     res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta,finish_reason}],usage:{prompt_tokens:2,completion_tokens:2,total_tokens:4}})+"\n\n");
   }
   res.end("data: [DONE]\n\n");
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 try{
   runtime.budgetBridge={url:origin+"/budget",capability:"fixture-broker"};
   await runtime.start(providerConfig([{id:"fixture",supported_parameters:["tools"],max_output_tokens:8192,input_toman_per_million:10,output_toman_per_million:20}],"fixture",origin));
   const session=await runtime.call("/session",{method:"POST",body:{title:"Local reservation fixture"}});
   for(const [i,mode] of [false,true,false].entries()){
     compact=mode;
     await runtime.call("/session/"+session.id+"/prompt_async",{method:"POST",body:{agent:"build",model:{providerID:"paasta",modelID:"fixture"},parts:[{type:"text",text:"WIRE-FIXTURE "+i}]}});
     let idle=false;
     for(let poll=0;poll<120;poll++){
       const status=(await runtime.call("/session/status"))[session.id];
       if(requests.length>i&&(!status||status.type==="idle")){idle=true;break;}
       await new Promise(resolve=>setTimeout(resolve,150));
     }
     assert(idle,"mock prompt must complete");
     assert.equal(requests[i].max,mode?2048:8192);
     assert.equal(requests[i].task,undefined);
     assert.equal(requests[i].model,"fixture");
     assert.match(JSON.stringify(requests[i].input),new RegExp("WIRE-FIXTURE "+i));
   }
   assert.equal(requests.length,3);
 }finally{await runtime.stop();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));}
});
