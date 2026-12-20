import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
import {continuationPreflight} from "../src/aura-recovery.mjs";
import {modelIssue,invalidToolArguments,toolArgumentIssue,streamResumePromptText} from "../web/model-issue.js";
const model="z-ai/glm-5.3-flash";
test("installed engine preserves completed tools when an HTTP 200 stream carries an in-band error",{timeout:55000},async t=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-stream-engine-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
 const {startServer}=await import("../src/server.mjs");
 const target=join(workspace,"fixture.txt");await writeFile(target,"FIXTURE TOOLS DID RUN");
 let app,mode="stream-error",partialAttempts=0;const captured=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const item=JSON.parse(Buffer.concat(chunks));
   const roles=item.messages?.filter(m=>m.role==="tool")??[];
   if(mode==="continue"){
     const latest=item.messages.findLast(message=>message.role==="user");
     assert(JSON.stringify(latest?.content).includes(streamResumePromptText),"resume uses an inspect-first instruction, not the failed prompt");
     captured.push({resume:true,tools:roles.length});
     return res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+JSON.stringify({
       id:"synthetic-resume",object:"chat.completion.chunk",created:1,model,
       choices:[{index:0,delta:{role:"assistant",content:"Fixture resumed without replay."},finish_reason:"stop"}]
     })+"\n\ndata: [DONE]\n\n");
   }
   if(mode==="partial"||mode==="malformed"){
     const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]});
     res.writeHead(200,{"content-type":"text/event-stream"});
     if(++partialAttempts>1){
       res.end("data: "+frame({role:"assistant",content:"Fixture stop"},"stop")+"\n\ndata: [DONE]\n\n");
       return;
     }
     const incomplete=mode==="partial"?'{"filePath":'+JSON.stringify(target)+',"content":"'+ "PRIVATE-TRUNCATED-FIXTURE".repeat(900):
       '{"filePath":'+JSON.stringify(target)+',"content":"PRIVATE-MALFORMED-FIXTURE",}';
     res.write("data: "+frame({role:"assistant",tool_calls:[{index:0,id:"fixture-write",type:"function",function:{name:"write",arguments:incomplete}}]})+"\n\n");
     res.write("data: "+frame({},"tool_calls")+"\n\n");
     res.end("data: [DONE]\n\n");
     return;
   }
   const reasoning=(item.messages??[]).some(m=>m.role==="assistant"&&m.reasoning_content==="BENIGN FIXTURE THOUGHT");
   captured.push({tools:roles.length,reasoning,stream:item.stream===true});
   if(roles.length){
     res.writeHead(200,{"content-type":"text/event-stream"});
     const failure={code:"stream_error",type:"stream_error",message:"FIXTURE: no-charge assertion is not a receipt"};
     const payload=process.env.PAASTACODE_TEST_NESTED_STREAM==="1"?{error:failure}:failure;
     res.write("data: "+JSON.stringify(payload)+"\n\n");
     res.end("data: [DONE]\n\n");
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
   app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})},auraCanary:process.env.PAASTACODE_TEST_AURA_STREAM===String(1)});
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
     if(rows.some(row=>row.streamEnd==="in-band-error"))break;
     await wait(100);
   }
   const first=captured.find(row=>row.tools>0);
   assert(first,"native engine must follow the local read tool");
   const rejection=rows.find(row=>row.streamEnd==="in-band-error");
   assert(rejection);
   assert.equal(rejection.failureCode,"stream_error");assert.equal(rejection.httpStatus,200);assert.equal(rejection.outcome,"stream-error");
   assert.equal(rejection.failureParam,null);
   assert.equal(rejection.model,model);
   assert(rejection.shape.tool>0);
   assert.equal(rejection.shape.assistantReasoningContent>0,first.reasoning);
   let chat=[],failure;
   for(let i=0;i<60;i++){
     chat=await call("messages?id="+id);
     failure=chat.findLast(row=>row.info?.error);
     if(failure)break;
     await wait(100);
   }
   assert(chat.flatMap(m=>m.parts).some(p=>p.tool==="read"&&p.state?.status==="completed"),"completed tool must remain");
   assert(failure,"engine must surface an in-band error");
   assert.equal(modelIssue(failure.info.error),"stream",JSON.stringify({name:failure.info.error.name,hasMessage:!!failure.info.error.data?.message,keys:Object.keys(failure.info.error.data||{})}));
   assert.equal(captured.filter(row=>row.tools===0).length,1,"original prompt/tool-writing turn not replayed");
   let recovery;
   for(let i=0;i<60;i++){
     const [current,status,permissions,questions]=await Promise.all([
       call("messages?id="+id),call("status"),call("permissions"),call("questions"),
     ]);
     recovery=continuationPreflight(current,{
       busy:!!status[id]&&status[id].type!=="idle",permissionPending:permissions.some(p=>p.sessionID===id),
       questionPending:questions.some(q=>q.sessionID===id),expectedFailure:failure.info.id,
     });
     if(recovery.status==="ready")break;
     await wait(100);
   }
   assert.equal(recovery?.status,"ready",JSON.stringify(recovery));assert.equal(recovery.kind,"stream");
   assert.equal(recovery.tools.completed,1);assert.equal(recovery.replay,false);
   assert.equal(captured.filter(row=>row.tools===0).length,1,"preflight does not dispatch a prompt");

   assert.doesNotMatch(JSON.stringify(rows),/BENIGN|FIXTURE|fixture.txt/);
   assert.equal((await call("diagnostics/provider?id=ses_Other")).rows.length,0);
   await call("prompt",{input:{id,model,text:"manual resume",restart:true,resumeStream:true,expectedFailure:"msg_stale"},expected:409});
   assert.equal(captured.filter(row=>row.resume).length,0);
   for(let i=0;i<60&&(await call("status"))[id]?.type==="busy";i++)await wait(100);
   mode="continue";
   await call("prompt",{input:{id,model,text:"manual resume",restart:true,resumeStream:true,expectedFailure:failure.info.id}});
   let continued;
   for(let i=0;i<80;i++){
     continued=await call("messages?id="+id);
     if(continued.at(-1)?.parts?.some(p=>p.text==="Fixture resumed without replay."))break;
     await wait(100);
   }
   await call("prompt",{input:{id,model,text:"manual resume",restart:true,resumeStream:true,expectedFailure:failure.info.id},expected:409});
   assert.equal(captured.filter(row=>row.resume).length,1);
   assert.equal(continued.flatMap(m=>m.parts).filter(p=>p.tool==="read"&&p.state?.status==="completed").length,1);
   assert.equal(await readFile(target,"utf8"),"FIXTURE TOOLS DID RUN");
   mode="partial";
   const {id:second}=await call("sessions",{input:{}});
   await call("prompt",{input:{id:second,model,text:"Simulate truncated tool arguments without a write."}});
   let truncation,latestHistory=[];
   for(let i=0;i<80;i++){
     truncation=(await call("diagnostics/provider?id="+second)).rows.find(row=>row.streamEnd==="incomplete");
     latestHistory=await call("messages?id="+second);
     if(truncation&&latestHistory.at(-1)?.info?.role==="assistant"&&latestHistory.at(-1)?.info?.time?.completed)break;
     await wait(100);
   }
   assert(truncation,"terminal tool_calls plus open tool argument must not be a successful stream");
   assert.equal(truncation.streamFinish,"tool_calls");assert.equal(truncation.streamUnclosedToolArguments,1);
   assert(truncation.streamLargestToolArgumentBytes>20000);assert.doesNotMatch(JSON.stringify(truncation),/PRIVATE-TRUNCATED|fixture.txt/);
   assert.equal(await readFile(target,"utf8"),"FIXTURE TOOLS DID RUN","partial arguments cannot execute a write");
   assert(latestHistory.some(tail=>tail?.info?.finish==="length"||modelIssue(tail?.info?.error)?.startsWith("tool-args")||
     tail?.parts?.some(p=>invalidToolArguments(p?.state?.error)||invalidToolArguments(p?.state?.output))),JSON.stringify({
       replies:latestHistory.map(tail=>({finish:tail?.info?.finish,errorName:tail?.info?.error?.name,parts:tail?.parts?.map(p=>[p.type,p.tool,p.state?.status])}))
     }));
   const wrapper=latestHistory.flatMap(m=>m.parts||[]).find(p=>p.tool==="invalid");
   assert(wrapper,"pinned OpenCode exposes the native invalid-argument wrapper");
   assert.equal(wrapper.state.status,"completed","the wrapper, not the rejected write, completes");
   assert.equal(toolArgumentIssue(wrapper),"tool-args-incomplete");
   mode="malformed";partialAttempts=0;
   const {id:third}=await call("sessions",{input:{}});
   await call("prompt",{input:{id:third,model,text:"Simulate balanced but invalid arguments without a write."}});
   let malformed;
   for(let i=0;i<80;i++){
     malformed=(await call("diagnostics/provider?id="+third)).rows.find(row=>row.streamEnd==="invalid-tool-input");
     if(malformed)break;
     await wait(100);
   }
   assert(malformed,"balanced malformed JSON is not a successful stream");
   assert.equal(malformed.streamFinish,"tool_calls");assert.equal(malformed.streamUnclosedToolArguments,0);
   assert.equal(malformed.streamMalformedToolArguments,1);
   assert.doesNotMatch(JSON.stringify(malformed),/PRIVATE-MALFORMED|fixture.txt/);
   assert.equal(await readFile(target,"utf8"),"FIXTURE TOOLS DID RUN","malformed JSON cannot execute a write");

 }finally{
   await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
   const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-stream-engine-/);
   await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});

