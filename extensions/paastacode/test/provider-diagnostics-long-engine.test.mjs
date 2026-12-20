import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
const model="z-ai/glm-5.3-flash";
test("installed engine maintains the complete 2+2+2+2+2+2+4 GLM tool chain before a generic upstream rejection",{timeout:130000},async t=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-diag-glm-long-engine-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");delete process.env.PAASTACODE_GLM_HISTORY_GUARD;
 const {startServer}=await import("../src/server.mjs");
 const targets=Array.from({length:16},(_,i)=>join(workspace,"fixture-"+i+".txt"));
 for(let i=0;i<targets.length;i++)await writeFile(targets[i],Array.from({length:55},(_,n)=>("SYNTHETIC-"+i+"-"+n+"-").repeat(11)).join("\n"));
 const batches=[2,2,2,2,2,2,4],sequence=["\u0631","\u0654","3","4","5","6","7"].map((x,i)=>"FIXTURE-THOUGHT-"+i+"-"+x);
 let app;const captured=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const item=JSON.parse(Buffer.concat(chunks));
   const roles=item.messages?.filter(m=>m.role==="tool")??[];
   const assistants=item.messages?.filter(m=>m.role==="assistant"&&m.tool_calls?.length)??[];
   captured.push({tools:roles.length,batches:assistants.map(m=>m.tool_calls.length),thinking:assistants.map(m=>m.reasoning_content),
       association:roles.map(m=>m.tool_call_id),calls:assistants.flatMap(m=>m.tool_calls.map(c=>c.id)),stream:item.stream===true});
   if(roles.length>=16){
     res.writeHead(400,{"content-type":"application/json"}).end(JSON.stringify({error:{code:"provider_rejected",type:"provider_rejected",message:"FIXTURE GENERIC REJECTION"}}));
     return;
   }
   const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]});
   res.writeHead(200,{"content-type":"text/event-stream"});
   const round=roles.length/2,thought=sequence[round]??"UNEXPECTED ROUND";
   const calls=Array.from({length:batches[round]??0},(_,index)=>({index,id:"fixture-tool-"+(roles.length+index),type:"function",
      function:{name:"read",arguments:JSON.stringify({filePath:targets[roles.length+index]})}}));
   for(const event of [
    frame({role:"assistant",reasoning_content:thought.slice(0,8)}),
    frame({reasoning_content:thought.slice(8)}),
    ...(round===6?[frame({content:"Checking the last four synthetic files."})]:[]),
    ...calls.map(call=>frame({tool_calls:[call]})),
    frame({},"tool_calls"),
   ])res.write("data: "+event+"\n\n");
   res.end("data: [DONE]\n\n");
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 const account={origin,credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},
   models:[{id:model,name:"Fixture",supported_parameters:["tools","reasoning_effort"],reasoning_efforts:["low","medium","high"],
     context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
   async request(){throw Error("unexpected external request");}};
 try{
   app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})},auraCanary:false});
   const call=async(path,{input,expected=200,auth=true}={})=>{
     const response=await fetch(app.url+"/api/"+path,{headers:{...(auth?{Authorization:"Bearer "+app.capability}:{}),"Content-Type":"application/json"},
       ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
     const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
   };
   assert.equal((await call("state")).features.providerDiagnostics,true);
   await call("diagnostics/provider",{expected:401,auth:false});
   assert.equal((await call("diagnostics/provider")).rows.length,0);
   assert.equal(captured.length,0);
   const {id}=await call("sessions",{input:{}});
   await call("prompt",{input:{id,model,text:"Read the local test fixture and report."}});
   let rows=[];
   for(let i=0;i<220;i++){
     rows=(await call("diagnostics/provider?id="+id)).rows;
     if(rows.some(row=>row.httpStatus===400))break;
     await wait(180);
   }
   const rejection=rows.find(row=>row.httpStatus===400);
   const last=captured.at(-1);
   assert.deepEqual(captured.map(row=>row.tools),[0,2,4,6,8,10,12,16]);
   assert.deepEqual(last.batches,batches);
   assert.deepEqual(last.thinking,sequence,"all GLM reasoning fragments preserved in order, even mixed with visible prose");
   assert.deepEqual(last.association,last.calls,"each tool result matches the original ordered call ID");
   assert(rejection);
   assert.equal(rejection.failureCode,"provider_rejected");
   assert.equal(rejection.failureParam,null);
   assert.equal(rejection.receipt,false);
   assert.equal(rejection.model,model);
   assert.equal(rejection.shape.latestToolBatch,4);
   assert.equal(rejection.shape.tool,16);
   assert.equal(rejection.shape.assistantReasoningContent,7);
   assert.equal(rejection.shape.toolAssistantMissingReasoning,0);
   assert.equal(rejection.shape.toolAssistantEmptyReasoning,0);
   assert.equal(rejection.shape.unmatchedToolCalls,0);
   assert.equal(rejection.shape.orphanToolResults,0);
   assert.equal(rejection.shape.duplicateToolCallIds,0);
   assert.equal(rejection.shape.duplicateToolResultIds,0);
   assert.equal(rejection.shape.historyGuard,"off");
   assert.doesNotMatch(JSON.stringify(rows),/FIXTURE|fixture\\.txt|SYNTHETIC/);
   t.diagnostic("Observed native + relay sequence " + captured.map(row=>row.tools).join(" → ")+", final wire "+rejection.shape.bytes+" bytes, intact reasoning, zero dangling IDs.");
   assert.equal((await call("diagnostics/provider?id=ses_Other")).rows.length,0);
   await call("diagnostics/provider?format=support",{expected:401,auth:false});
   const support=await call("diagnostics/provider?format=support&id="+id);
   assert.equal(support.schema,"paastacode.provider-support.v1");
   assert.equal(support.enginePin,"1.19.0");
   assert.equal(support.focus.httpStatus,400);
   assert.equal(support.previousSuccessful.httpStatus,200);
   assert.equal(support.delta.tool.after,16);
   assert.doesNotMatch(JSON.stringify(support),/FIXTURE|fixture\\.txt|SYNTHETIC|fixture-tool/);

 }finally{
   await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
   const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-diag-glm-long-engine-/);
   await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});

