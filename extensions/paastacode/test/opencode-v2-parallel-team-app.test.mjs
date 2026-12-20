import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,readFile,realpath,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("parallel coding reviews overlap on the native engine, apply once; local MCP and syntax stay bounded",{skip:!binary,timeout:65000},async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-parallel-v2-")));
 const workspace=join(root,"project"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);
 const files=["one.js","two.js"],original=["// private one marker\n","// private two marker\n"];
 await Promise.all(files.map((file,i)=>writeFile(join(workspace,file),original[i])));
 await writeFile(join(workspace,"syntax.cjs"),'throw new Error("DO_NOT_EXECUTE");\nmodule.exports = 2;\n');
 const old=process.env.PAASTACODE_HOME,oldMode=process.env.PAASTACODE_ENGINE;
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const model="fixture-v2",failures=[],mcpCalls=[],actors=[];
 let active=0,peak=0,release,barrier=false;const both=new Promise(r=>{release=r});
 let app,syntax;
 const provider=createServer(async(req,res)=>{
  try{
   assert.equal(req.url,"/api/ai/v1/chat/completions");
   const chunks=[];for await(const data of req)chunks.push(data);
   const payload=JSON.parse(Buffer.concat(chunks).toString());assert.equal(payload.model,model);
   const user=payload.messages?.findLast(x=>x.role==="user").content,last=payload.messages.at(-1);
   const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"parallel-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
   const send=text=>{res.writeHead(200,{"content-type":"text/event-stream"});res.end(frame({role:"assistant",content:text})+frame({},"stop")+"data: [DONE]\n\n");};
   if(user==="/syntax syntax.cjs"){
    if(last.role==="tool"){syntax=JSON.parse(last.content);assert.equal(payload.tools,undefined);assert.match(payload.messages[0].content,/already called the one scoped tool/);assert.doesNotMatch(payload.messages[0].content,/cannot access or modify files/);send("Syntax verified");return;}
    assert.deepEqual(payload.tools.map(t=>t.function.name),["paasta_scope_syntax_check"]);
    res.writeHead(200,{"content-type":"text/event-stream"});
    res.end(frame({role:"assistant",tool_calls:[{index:0,id:"call_syntax_fixture",type:"function",function:{name:"paasta_scope_syntax_check",arguments:"{}"}}]})+frame({},"tool_calls")+"data: [DONE]\n\n");return;
   }
   assert.equal(payload.tools,undefined,"coding workers must be tool-less");assert.doesNotMatch(user,/DO_NOT_EXECUTE/);
   if(user.includes("Diagnostics fixture only")){res.writeHead(400,{"content-type":"application/json","x-paasta-diagnostic-id":"01234567-89ab-4cde-8f01-23456789abcd"});res.end(JSON.stringify({error:{code:"subscription_request_not_supported",message:"PRIVATE_PAYLOAD"}}));return;}
   if(user.includes("Planner role:")){
    actors.push("planner");assert.doesNotMatch(user,/private one marker|private two marker/);
    send(JSON.stringify({file1:"Clarify first comment.",file2:"Clarify second comment."}));return;
   }
   assert.match(user,/Writer role:/);
   const one=user.includes("private one marker"),two=user.includes("private two marker");
   assert.notEqual(one,two,"each writer reads only its own excerpt");
   actors.push(one?"one":"two");active++;peak=Math.max(peak,active);
   if(active===2){barrier=true;release();}
   let timer;
   try{await Promise.race([both,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("writers never overlapped")),5200);})]);}
   finally{clearTimeout(timer);active--;}
   send(JSON.stringify({replacement:one?"// first improved":"// second improved",reason:"Clarify fixture."}));
  }catch(e){failures.push(e);if(!res.headersSent)res.writeHead(400);res.end("{}");}
 });
 const local=createServer(async(req,res)=>{
  try{
   assert.equal(req.url,"/mcp");assert.equal(req.method,"POST");assert.equal(req.headers.authorization,undefined);assert.equal(req.headers.cookie,undefined);
   const chunks=[];for await(const data of req)chunks.push(data);
   const rpc=JSON.parse(Buffer.concat(chunks).toString());mcpCalls.push(rpc.method);assert.notEqual(rpc.method,"tools/call");
   if(rpc.method==="notifications/initialized"){res.writeHead(202).end();return;}
   res.writeHead(200,{"content-type":"application/json"});
   res.end(JSON.stringify({jsonrpc:"2.0",id:rpc.id,result:rpc.method==="initialize"?
      {protocolVersion:rpc.params.protocolVersion,serverInfo:{name:"fixture",version:"1"},capabilities:{tools:{}}}:
      {tools:[{name:"notes_count",description:"PRIVATE_SCHEMA_BODY",inputSchema:{type:"object",properties:{scope:{description:"PRIVATE_PROPERTY_BODY",type:"string"}}}}]}}));
  }catch(e){failures.push(e);if(!res.headersSent)res.writeHead(400);res.end("{}");}
 });
 await Promise.all([provider,local].map(server=>new Promise(r=>server.listen(0,"127.0.0.1",r))));
 try{
  const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
  const accountId={id:"parallel-fixture",tenantId:"fixture-tenant",name:"QA only"};
  let fundingMode="payg";
  const detail={account:accountId,models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"],input_modalities_source:"paasta-subscription"}],features:{},coding:{mode:"subscription",active:true}};
  const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async context(){return {...detail,coding:{mode:fundingMode,active:true}}},async identity(){return accountId}};
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{async state(){return {connected:false}}},auraCanary:false,evolutionCanary:false});
  await app.ensureReady();
  const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});return {status:r.status,data:await r.json()};};
  const user=await api("sessions",{});assert.equal(user.status,200);const id=user.data.id;
  const teamInput={id,model,brief:"Clarify two toy comments.",confirmed:true,approvedCount:3,parallel:true,files:files.map(path=>({path,line:1}))};
  fundingMode="subscription";await api("state");
  const denied=await api("v2/edit/batch/propose",teamInput);assert.equal(denied.status,409);assert.equal(denied.data.code,"subscription_concurrency");assert.equal(denied.data.modelCalls,0);assert.deepEqual(actors,[]);
  fundingMode="payg";await api("state");
  const duplicate=await Promise.all([api("v2/edit/batch/propose",teamInput),api("v2/edit/batch/propose",teamInput)]);
  assert.equal(duplicate.filter(r=>r.status===200).length,1);assert.ok(duplicate.some(r=>[400,409].includes(r.status)));
  const proposal=duplicate.find(r=>r.status===200);
  assert.ifError(failures[0]);assert.equal(proposal.status,200,JSON.stringify(proposal.data));
  assert.equal(proposal.data.parallel,true);assert.equal(proposal.data.modelCalls,3);assert.equal(barrier,true);assert.equal(peak,2);
  assert.deepEqual([...actors].sort(),["one","planner","two"]);assert.equal(actors[0],"planner");
  assert.deepEqual(await Promise.all(files.map(f=>readFile(join(workspace,f),"utf8"))),original);
  const review=proposal.data.review, apply={sessionID:id,reviewId:review.reviewId,patchHash:review.patchHash,consent:"approve-exact-edit-once"};
  assert.equal((await api("v2/edit/batch/apply",apply)).status,200);
  assert.deepEqual(await Promise.all(files.map(f=>readFile(join(workspace,f),"utf8"))),["// first improved\n","// second improved\n"]);
  assert.ok((await api("v2/edit/batch/apply",apply)).status>=400);
  const diag=await api("v2/edit/batch/propose",{...teamInput,parallel:false,brief:"Diagnostics fixture only"});
  assert.equal(diag.status,422);
  const log=(await api("diagnostics/provider?id="+id)).data.rows;
  assert.ok(log.some(r=>r.diagnosticId==="01234567-89ab-4cde-8f01-23456789abcd"&&r.requestId===null&&r.httpStatus===400));
  assert.doesNotMatch(JSON.stringify(log),/PRIVATE_PAYLOAD|Diagnostics fixture only/);
  const endpoint="http://127.0.0.1:"+local.address().port+"/mcp";
  const refused=await api("v2/mcp/preview",{id,endpoint:"http://localhost:5000/mcp"});assert.equal(refused.status,400);
  const preview=await api("v2/mcp/preview",{id,endpoint});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.deepEqual(mcpCalls,[]);
  const accepted={id,endpoint,ticket:preview.data.ticket,confirmed:true};
  assert.equal((await api("v2/mcp/catalogue",{...accepted,endpoint:endpoint+"/other"})).status,400);
  assert.equal((await api("v2/mcp/catalogue",{...accepted,confirmed:false})).status,403);
  assert.deepEqual(mcpCalls,[]);
  const result=await api("v2/mcp/catalogue",accepted);
  assert.deepEqual(result,{status:200,data:{tools:[{name:"notes_count",inputPropertyCount:1}],truncated:false}});
  assert.equal((await api("v2/mcp/catalogue",accepted)).status,403);
  assert.deepEqual(mcpCalls,["initialize","notifications/initialized","tools/list"]);
  for(let i=0;i<60&&Object.keys(await app.runtime.call("/session/status")).length;i++)await new Promise(r=>setTimeout(r,80));
  assert.equal((await api("prompt",{id,text:"/syntax syntax.cjs",model,workspaceTools:true})).status,200);
  for(let i=0;i<85&&!syntax&&!failures.length;i++)await new Promise(r=>setTimeout(r,80));
  assert.ifError(failures[0]);assert.deepEqual(syntax,{valid:true,exitCode:0});
  let syntaxCard;
  for(let i=0;i<50&&!syntaxCard;i++){
   const transcript=await api("messages?id="+id);
   if(Array.isArray(transcript.data))syntaxCard=transcript.data.flatMap(row=>row.parts).find(part=>part.tool==="paasta_scope_syntax_check"&&part.state?.status==="completed");
   if(!syntaxCard)await new Promise(r=>setTimeout(r,80));
  }
  assert.ok(syntaxCard,"native syntax completion should be present in the app transcript");
  assert.deepEqual(syntaxCard.state.metadata.syntaxCheck,{valid:true,exitCode:0});
  assert.equal(syntaxCard.state.output,"");
 }finally{
  await app?.close();
  for(const server of [provider,local]){server.closeAllConnections();await new Promise(r=>server.close(r));}
  if(old===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=old;
  if(oldMode===undefined)delete process.env.PAASTACODE_ENGINE;else process.env.PAASTACODE_ENGINE=oldMode;
 }
});
