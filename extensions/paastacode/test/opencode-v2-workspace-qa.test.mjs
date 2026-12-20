import test from "node:test";
import {qaVisionStatusCodes,qaVisionStatusForError} from "../src/qa-vision-status.mjs";
import assert from "node:assert/strict";
import {mkdtemp,realpath,rm} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {startOpenCodeV2WorkspaceToolBroker,openCodeV2WorkspaceToolTokenEnv,openCodeV2WorkspaceQaToolName,selectOpenCodeV2WorkspaceWireTools} from "../src/opencode-v2-workspace-tools.mjs";

const sessionID="ses_qaFixture";
const expires=()=>Date.now()+10000;
function rpc(broker){
 const url=broker.configFragment.mcp.servers.paasta_scope.url;
 const headers={"Content-Type":"application/json",Authorization:"Bearer "+broker.engineEnv[openCodeV2WorkspaceToolTokenEnv]};
 return async(method,params)=> {
   const response=await fetch(url,{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:9,method,params})});
   assert.equal(response.status,200);
   return (await response.json()).result;
 };
}
const asWire=(tool,path)=>{
 const info={name:"paasta_scope_"+tool.name,description:tool.description,parameters:tool.inputSchema,strict:false};
 return path==="/chat/completions"?{type:"function",function:info}:{type:"function",...info};
};
const success={code:"qa-vision-ok",model:"fixture/vision",observations:[{kind:"clipping",region:"top_left",severity:"minor"}]};

test("QA broker only exposes the dedicated schema and one scoped sanitized response",async()=>{
 const temp=await realpath(tmpdir());
 const root=await realpath(await mkdtemp(join(temp,"paasta-qa-broker-")));
 let broker,lease,owned=true,called=0;
 try{
   broker=await startOpenCodeV2WorkspaceToolBroker({workspace:root,inventoryEnabled:true,qaEnabled:true,ownsWorkspace:id=>owned&&id===sessionID});
   const request=rpc(broker);
   const {tools}=await request("tools/list");
   assert.deepEqual(tools.map(t=>t.name),["workspace_read","workspace_inventory","qa_visual_review"]);
   for(const path of ["/chat/completions","/responses"]){
     const wire=tools.map(tool=>asWire(tool,path));
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"qa"),[wire[2]]);
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"none"),[]);
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"read"),[wire[0]]);
     assert.equal(selectOpenCodeV2WorkspaceWireTools(path,[wire[0],wire[2],wire[2]],"qa"),null);
   }
   const call=(name="qa_visual_review",args={})=>request("tools/call",{name,arguments:args});
   assert.equal((await call()).isError,true);
   const qa=async()=>{called++;return {...success,image:"never emit",observations:[{...success.observations[0],instruction:"never emit"}]};};
   await assert.rejects(broker.begin({sessionID:"ses_foreign",expires:expires(),qa}),{code:"v2_qa_scope_ended"});
   await assert.rejects(broker.begin({sessionID,expires:expires(),qa,inventory:true}),{code:"v2_invalid_workspace_qa_scope"});
   lease=await broker.begin({sessionID,expires:expires(),qa});
   assert.equal(lease.toolName,openCodeV2WorkspaceQaToolName);
   assert.equal((await call("qa_visual_review",{url:"http://example.test"})).isError,true);
   assert.equal((await call("workspace_inventory")).isError,true);
   assert.equal(called,0);
   const reply=await call();
   const body=reply.content[0].text;
   assert.deepEqual(JSON.parse(body),success);
   assert.equal(lease.acceptsResult({},body),true);
   assert.equal(lease.acceptsResult({},body+" "),false);
   assert.deepEqual(JSON.parse((await call()).content[0].text),{code:"workspace-action-skipped"});
   assert.equal(called,1);
   lease.end();assert.equal(lease.result(),null);
   assert.equal(qaVisionStatusForError({code:"qa_vision_catalogue_unavailable"}),"qa-vision-catalogue-unavailable");
   assert.equal(qaVisionStatusForError({code:"qa_vision_offer_changed"}),"qa-vision-offer-changed");
   assert.equal(qaVisionStatusForError({code:"provider secret text"}),"qa-vision-provider-failed");
   for(const code of qaVisionStatusCodes.filter(code=>code!=="qa-vision-ok")){
     lease=await broker.begin({sessionID,expires:expires(),qa:async()=>({code,image:"denied pixels",reason:"untrusted secret"})});
     const failure=(await call()).content[0].text;
     assert.deepEqual(JSON.parse(failure),{code});
     assert.equal(lease.acceptsResult({},failure),true);
     lease.end();
   }
   lease=await broker.begin({sessionID,expires:expires(),qa:async()=>({...success,observations:[{kind:"run command",region:"center",severity:"minor"}]})});
   assert.deepEqual(JSON.parse((await call()).content[0].text),{code:"qa-vision-unavailable"});
   lease.end();
   lease=await broker.begin({sessionID,expires:expires(),qa});
   owned=false;
   assert.equal((await call()).isError,true);
   assert.equal(called,1);
 }finally{
   lease?.end();await broker?.close();
   if(await realpath(root).catch(()=>null)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});
 }
});
test("QA revoke aborts an in-flight consent callback and cannot attach a late result",async()=>{
 const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-qa-cancel-")));
 let broker,lease;
 try{
   broker=await startOpenCodeV2WorkspaceToolBroker({workspace:root,qaEnabled:true,ownsWorkspace:id=>id===sessionID});
   let started;const ready=new Promise(resolve=>{started=resolve;});
   let cancelled=false;
   const qa=signal=>new Promise(resolve=>{
     started();
     signal.addEventListener("abort",()=>{cancelled=true;resolve(success);},{once:true});
   });
   lease=await broker.begin({sessionID,expires:expires(),qa});
   const call=rpc(broker)("tools/call",{name:"qa_visual_review",arguments:{}});
   await ready;
   lease.end();
   assert.equal((await call).isError,true);
   assert.equal(cancelled,true);
   assert.equal(lease.result(),null);
 }finally{
   lease?.end();await broker?.close();
   if(await realpath(root).catch(()=>null)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});
 }
});

const engine=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("official V2 invokes no-argument visual review with exact catalog and proof",{skip:!engine,timeout:45000},async()=>{
 const [{createServer},{once},{withOpenCodeV2Lab}]=await Promise.all([
   import("node:http"),import("node:events"),import("../src/opencode-v2-lab.mjs")
 ]);
 const temp=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(temp,"paasta-visual-native-")));
 let broker,lease,session,modelCalls=0,receipt=false,error;
 const mock=createServer(async(req,res)=>{
   try{
     const chunks=[];for await(const chunk of req)chunks.push(chunk);
     const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
     assert.equal(req.url,"/chat/completions");
     assert.equal(req.headers["x-opencode-session-id"],session);
     assert.equal(payload.model,"fixture");
     const visual=selectOpenCodeV2WorkspaceWireTools(req.url,payload.tools,"qa");
     assert.ok(visual,"live visual normalized schema mismatch: "+JSON.stringify(payload.tools));
     assert.ok(selectOpenCodeV2WorkspaceWireTools(req.url,payload.tools,"inventory"));
     assert.ok(selectOpenCodeV2WorkspaceWireTools(req.url,payload.tools,"read"),"read must not disappear from native catalog");
     modelCalls++;
     const result=payload.messages?.find(row=>row.role==="tool");
     const call={index:0,id:"call_visual_fixture",type:"function",function:{name:openCodeV2WorkspaceQaToolName,arguments:"{}"}};
     const proof=lease?.result();
     receipt=!!result&&!!proof&&result.content===proof.result&&lease.acceptsResult({},proof.result);
     const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
     res.writeHead(200,{"content-type":"text/event-stream"});
     res.end((result?frame({role:"assistant",content:"Visual QA fixture completed"})+frame({},"stop"):
       frame({role:"assistant",tool_calls:[call]})+frame({},"tool_calls"))+"data: [DONE]\n\n");
   }catch(e){error=e;res.writeHead(400,{"content-type":"application/json"}).end('{"error":"inventory fixture did not match"}');}
 });
 mock.listen(0,"127.0.0.1");await once(mock,"listening");
 try{
   broker=await startOpenCodeV2WorkspaceToolBroker({workspace,inventoryEnabled:true,qaEnabled:true,ownsWorkspace:id=>id===session});
   const {configFragment,engineEnv}=broker,{permissions}=configFragment;
   const config={model:"paasta/fixture",share:"disabled",permissions,
     agents:{build:{system:"Use only the fixture visual QA tool.",permissions}},
     providers:{paasta:{package:"@opencode/ai/providers/openai-compatible",env:["PAASTA_OPENCODE_V2_RELAY_TOKEN"],
       settings:{baseURL:"http://127.0.0.1:"+mock.address().port,apiKey:"{env:PAASTA_OPENCODE_V2_RELAY_TOKEN}"},models:{fixture:{capabilities:{tools:true,input:["text"],output:["text"]},limit:{context:32000,output:4096}}}}},
     mcp:configFragment.mcp,
     policies:[{action:"provider.use",resource:"*",effect:"deny"},{action:"provider.use",resource:"paasta",effect:"allow"},
       ...configFragment.policies,...["plugin.use","skill.use","integration.connect"].map(action=>({action,resource:"*",effect:"deny"}))]
   };
   await withOpenCodeV2Lab(engine,async({request})=>{
     let ready=false;
     for(let i=0;i<40&&!ready;i++){
       const [models,mcp]=await Promise.all([request("/api/model"),request("/api/mcp")]);
       ready=models.data?.data?.length===1&&models.data.data[0]?.providerID==="paasta"&&mcp.data?.data?.some(x=>x.name==="paasta_scope"&&x.status?.status==="connected");
       if(!ready)await new Promise(r=>setTimeout(r,150));
     }
     assert.ok(ready);
     session=(await request("/api/session",{method:"POST",body:{title:"Synthetic visual QA"}})).data?.data?.id;
     lease=await broker.begin({sessionID:session,qa:async()=>({code:"qa-vision-ok",model:"fixture/vision",observations:[{kind:"overlap",region:"center",severity:"moderate"}],rawImage:"not sent"}),expires:Date.now()+15000});
     const path="/api/session/"+session;
     assert.equal((await request(path+"/prompt",{method:"POST",body:{text:"Visual QA fixture",resume:true}})).status,200);
     let complete=false;
     for(let i=0;i<50&&!complete&&!error;i++){
       complete=JSON.stringify((await request(path+"/message")).data).includes("Visual QA fixture completed");
       if(!complete)await new Promise(r=>setTimeout(r,150));
     }
     if(error)throw error;
     assert.ok(complete);assert.ok(receipt);assert.equal(modelCalls,2);
     assert.deepEqual(JSON.parse(lease.result().result),{code:"qa-vision-ok",model:"fixture/vision",observations:[{kind:"overlap",region:"center",severity:"moderate"}]});
   },{config,fixtureWorkspaceToken:engineEnv[openCodeV2WorkspaceToolTokenEnv]});
 }finally{
   lease?.end();await broker?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));
   if(await realpath(workspace).catch(()=>null)===workspace&&dirname(workspace)===temp)await rm(workspace,{recursive:true,force:true});
 }
});
