import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("QA keeps completed local results when GLM fails in-band during the follow-up",{skip:!binary,timeout:35000},async()=>{
const testRoot=await mkdtemp(join(await realpath(tmpdir()),"paasta-qa-follow-up-stream-")),workspace=join(testRoot,"project"),home=join(testRoot,"home");
await mkdir(workspace);await mkdir(home);
await writeFile(join(workspace,"a.js"),"// visible one\n");
await writeFile(join(workspace,"b.js"),"// visible two\n");
process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
let seen=0,receipt;
const model="fixture",owner={id:"test-suite",tenantId:"test-fixture",name:"QA only"};
const stream=(content,finish_reason=null)=>"data: "+JSON.stringify({id:"synthetic-finish",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta:content,finish_reason}]})+"\n\n";
const mock=createServer(async(req,res)=>{
 try{
  let b="";for await(const data of req)b+=data;const x=JSON.parse(b);
  res.writeHead(200,{"content-type":"text/event-stream"});
  if(++seen===1){
    res.write(stream({role:"assistant",tool_calls:[{index:0,id:"call_fixture",type:"function",function:{name:"paasta_scope_preview_check",arguments:"{}"}}]}));
    res.end(stream({},"tool_calls")+"data: [DONE]\n\n");return;
  }
  receipt=x.messages.at(-1);
  res.write(stream({role:"assistant",content:"Partial provider summary."}));res.end("data: "+JSON.stringify({error:{code:"stream_error",type:"stream_error",message:"private mock upstream text"}})+"\n\n");
 }catch{res.destroy();}
});
await new Promise(r=>mock.listen(0,"127.0.0.1",r));
const account={origin:"http://127.0.0.1:"+mock.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async identity(){return owner},async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"]}]}}};
let app;
try{
 app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home,binary}),deployment:{state:async()=>({connected:false})},auraCanary:false,daemon:true});
 await app.ensureReady();
 const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});return {status:r.status,data:await r.json()}};
 const ses=(await api("sessions",{})).data.id;assert.match(ses,/^ses_/);
 await api("desk/next");
 const accepted=await api("prompt",{id:ses,model,text:"QA this local preview using layout measurements",workspaceTools:true});
 assert.equal(accepted.status,200);
 for(let i=0;i<110&&seen<2;i++){
   const {data:task}=await api("desk/next");
   if(task.id){
     assert.equal(task.action,"qa-preview-check");
     for(let check=0;check<2;check++)assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
     const proof={code:"preview-check-ok",viewport:{width:360,height:720},horizontalOverflowPx:0,visibleElements:4,visibleControls:2,titled:true};
     assert.equal((await api("desk/result",{id:task.id,result:proof})).status,200);
   }
   await new Promise(r=>setTimeout(r,80));
 }
 let diag=[];
 for(let i=0;i<40;i++){diag=(await api("diagnostics/provider?id="+ses)).data.rows;if(diag.length>=2)break;await new Promise(r=>setTimeout(r,100));}
 const exported=(await api("diagnostics/provider?id="+ses+"&format=support")).data;
 assert.equal(exported.enginePin,"2.6.6");
 assert.ok(diag.some(x=>x.httpStatus===200&&x.streamFinish==="tool_calls"));
 const failed=diag.find(x=>x.failureCode==="stream_error");
 assert.equal(failed?.httpStatus,200);assert.equal(failed.streamEnd,"in-band-error");assert.equal(failed.streamVisibleTextSeen,true);
 assert.equal(seen,2);assert.equal(receipt?.role,"tool");assert.match(receipt.content,/preview-check-ok/);
 assert.doesNotMatch(JSON.stringify(exported),/private mock upstream text/);
 let rows=[];
 for(let i=0;i<50;i++){rows=(await api("messages?id="+ses)).data;if(rows.some(row=>row.info?.error))break;await new Promise(r=>setTimeout(r,80));}
 const measured=rows.flatMap(row=>row.parts).find(part=>part.tool==="paasta_scope_preview_check");
 assert.equal(measured?.state?.metadata?.previewCheck?.code,"preview-check-ok");
 assert.equal(measured?.state?.metadata?.previewCheck?.viewport?.width,360);
}finally{await app?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));}
});
