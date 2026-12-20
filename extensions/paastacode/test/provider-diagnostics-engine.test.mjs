import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
const model="z-ai/glm-5.3-flash";
test("installed engine logs actual GLM-style request progression and probes reasoning round-trip",{timeout:55000},async t=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-diag-glm-engine-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
 const {startServer}=await import("../src/server.mjs");
 const target=join(workspace,"fixture.txt");await writeFile(target,"FIXTURE TOOLS DID RUN");
 let app;const captured=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const item=JSON.parse(Buffer.concat(chunks));
   const roles=item.messages?.filter(m=>m.role==="tool")??[];
   const reasoning=(item.messages??[]).some(m=>m.role==="assistant"&&m.reasoning_content==="BENIGN FIXTURE THOUGHT");
   captured.push({tools:roles.length,reasoning,stream:item.stream===true});
   if(roles.length){
     res.writeHead(400,{"content-type":"application/json"}).end(JSON.stringify({error:{code:"provider_rejected",type:"provider_rejected",message:"FIXTURE GENERIC REJECTION"}}));
     return;
   }
   const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]});
   res.writeHead(200,{"content-type":"text/event-stream"});
   for(const event of [
    frame({role:"assistant",reasoning_content:"BENIGN FIXTURE THOUGHT"}),
    frame({tool_calls:[{index:0,id:"fixture-tool",type:"function",function:{name:"read",arguments:JSON.stringify({filePath:target})}}]}),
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
   for(let i=0;i<100;i++){
     rows=(await call("diagnostics/provider?id="+id)).rows;
     if(rows.some(row=>row.httpStatus===400))break;
     await wait(100);
   }
   const first=captured.find(row=>row.tools>0);
   assert(first,"native engine must follow the local read tool");
   const rejection=rows.find(row=>row.httpStatus===400);
   assert(rejection);
   assert.equal(rejection.failureCode,"provider_rejected");
   assert.equal(rejection.failureParam,null);
   assert.equal(rejection.model,model);
   assert(rejection.shape.tool>0);
   assert.equal(rejection.shape.assistantReasoningContent>0,first.reasoning);
   t.diagnostic("Observed native round-trip reasoning_content present: "+first.reasoning);
   assert.doesNotMatch(JSON.stringify(rows),/BENIGN|FIXTURE|fixture.txt/);
   assert.equal((await call("diagnostics/provider?id=ses_Other")).rows.length,0);
 }finally{
   await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
   const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-diag-glm-engine-/);
   await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});

