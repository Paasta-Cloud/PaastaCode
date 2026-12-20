import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";

const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal app local calculator routes bind exact approval to an owned native 2.6.6 session",{skip:!binary,timeout:40000},async()=>{
 const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-native-mcp-calculator-")));
 const workspace=join(root,"workspace"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);
 const oldHome=process.env.PAASTACODE_HOME,oldEngine=process.env.PAASTACODE_ENGINE;
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const seen=[];
 const mcp=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const x=JSON.parse(Buffer.concat(chunks).toString());seen.push({url:req.url,headers:req.headers,frame:x});
  if(x.method==="notifications/initialized"){res.writeHead(202).end();return;}
  const result=x.method==="initialize"?{protocolVersion:"2025-11-25",capabilities:{tools:{}}}:
   x.method==="tools/list"?{tools:[{name:"sum",description:"Untrusted external prose",inputSchema:{type:"object",properties:{a:{type:"number"},b:{type:"number"}},required:["a","b"],additionalProperties:false}}]}:
   {structuredContent:{value:8},content:[{type:"text",text:"Raw content must not leak"}]};
  res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({jsonrpc:"2.0",id:x.id,result}));
 });
 await new Promise(r=>mcp.listen(0,"127.0.0.1",r));
 const endpoint="http://127.0.0.1:"+mcp.address().port+"/mcp";
 let app;
 try{
  const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
  const accountID={id:"configured-fixture",tenantId:"test-fixture",name:"QA only"};
  const detail={account:accountID,models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"],input_modalities_source:"paasta-subscription"}],features:{},coding:{mode:"subscription",active:true}};
  const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture-synthetic"},async context(){return detail},async identity(){return accountID}};
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{async state(){return {connected:false}}},auraCanary:false,evolutionCanary:false});
  await app.ensureReady();
  const api=async(path,body,authorized=true)=>{
   const response=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{...(authorized?{Authorization:"Bearer "+app.capability}:{}),"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10_000)});
   return {status:response.status,data:await response.json()};
  };
  assert.equal((await api("state")).data.engineVersion,"2.6.6");
  const own=await api("sessions",{}),other=await api("sessions",{});
  assert.equal(own.status,200);assert.equal(other.status,200);
  assert.notEqual(own.data.id,other.data.id);
  const selection={id:own.data.id,endpoint,tool:"sum",a:3,b:5};
  const preview="v2/mcp/calculator/preview",run="v2/mcp/calculator/run";
  assert.equal((await api(preview,selection,false)).status,401);
  assert.equal((await api(preview,{...selection,tool:"exec"})).status,400);
  const approval=await api(preview,selection);
  assert.equal(approval.status,200,JSON.stringify(approval.data));
  assert.deepEqual(approval.data,{endpoint,tool:"sum",a:3,b:5,ticket:approval.data.ticket});
  assert.match(approval.data.ticket,/^[A-Za-z0-9_-]{32}$/);
  assert.equal(seen.length,0);
  const approved={...selection,ticket:approval.data.ticket,confirmed:true};
  for(const changed of [{confirmed:false},{a:4},{b:6},{tool:"add"},{endpoint:"http://127.0.0.1:1/mcp"},{id:other.data.id},{ticket:"x".repeat(32)}]){
   assert.ok((await api(run,{...approved,...changed})).status>=400);
  }
  assert.equal(seen.length,0);
  const newApproval=await api(preview,selection);
  assert.equal(newApproval.status,200);
  assert.equal((await api(run,approved)).status,403);
  assert.equal(seen.length,0);
  const latest={...approved,ticket:newApproval.data.ticket};
  const after=await api(run,latest);
  assert.deepEqual(after,{status:200,data:{value:8}});
  assert.equal((await api(run,latest)).status,403);
  assert.deepEqual(seen.map(x=>x.frame.method),["initialize","notifications/initialized","tools/list","tools/call"]);
  assert.deepEqual(seen.at(-1).frame.params,{name:"sum",arguments:{a:3,b:5}});
  for(const entry of seen){assert.equal(entry.url,"/mcp");assert.equal(entry.headers.authorization,undefined);assert.equal(entry.headers.cookie,undefined);}
 }finally{
  await app?.close();mcp.closeAllConnections();await new Promise(r=>mcp.close(r));
  if(oldHome===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=oldHome;
  if(oldEngine===undefined)delete process.env.PAASTACODE_ENGINE;else process.env.PAASTACODE_ENGINE=oldEngine;
  if(await realpath(root).catch(()=>null)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});
 }
});
