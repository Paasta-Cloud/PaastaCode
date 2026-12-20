import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("complete read-only receipt continues after upstream connection closes following the terminal frame",{skip:!binary,timeout:35000},async()=>{
const testRoot=await mkdtemp(join(await realpath(tmpdir()),"paasta-complete-read-tail-")),workspace=join(testRoot,"project"),home=join(testRoot,"home");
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
    assert.match(x.messages[0].content,/parsed and bound both before dispatch/);
    assert.match(x.messages[0].content,/intentionally has no arguments/);
    res.write(stream({role:"assistant",tool_calls:[{index:0,id:"call_fixture",type:"function",function:{name:"paasta_scope_project_inspection",arguments:"{}"}}]}));
    res.write(stream({},"tool_calls")+"data: [DONE]\n\n");setTimeout(()=>res.destroy(),200);return;
  }
  receipt=x.messages.at(-1);
  res.end(stream({role:"assistant",content:"Verified both fixture rows."})+stream({},"stop")+"data: [DONE]\n\n");
 }catch{res.destroy();}
});
await new Promise(r=>mock.listen(0,"127.0.0.1",r));
const account={origin:"http://127.0.0.1:"+mock.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async identity(){return owner},async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"]}]}}};
let app;
try{
 app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home,binary}),deployment:{state:async()=>({connected:false})},auraCanary:false});
 await app.ensureReady();
 const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});return {status:r.status,data:await r.json()}};
 const ses=(await api("sessions",{})).data.id;assert.match(ses,/^ses_/);
 const accepted=await api("prompt",{id:ses,model,text:"Read ranges: a.js:1, b.js:1",workspaceTools:true});
 assert.equal(accepted.status,200);
 for(let i=0;i<80&&seen<2;i++)await new Promise(r=>setTimeout(r,150));
 let diag=[];
 for(let i=0;i<40;i++){diag=(await api("diagnostics/provider?id="+ses)).data.rows;if(diag.length>=2)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(diag.some(x=>x.httpStatus===200&&x.streamFinish==="tool_calls"&&x.streamEnd==="socket-closed"));
 assert.ok(diag.some(x=>x.httpStatus===200&&x.streamFinish==="stop"&&x.streamVisibleTextSeen===true));
 assert.equal(seen,2);assert.equal(receipt?.role,"tool");assert.match(receipt.content,/visible one[\s\S]*visible two/);
}finally{await app?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));}
});
