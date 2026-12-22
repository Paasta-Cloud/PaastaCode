import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {resolve,join} from "node:path";
import {mkdtemp,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
process.env.PAASTACODE_HOME=resolve(".artifacts/agent-task-browser-"+process.pid);
const {CodeRuntime,providerConfig}=await import("../src/runtime.mjs");
const {browserConfig}=await import("../src/integrations.mjs");
const {sessionPermissions}=await import("../src/access.mjs");
const listen=server=>new Promise(r=>server.listen(0,"127.0.0.1",r));
const close=server=>{server.closeAllConnections();return new Promise(r=>server.close(r));};
test("an agent model can save a real checklist and navigate only after ordinary Review approval",{timeout:85000},async()=>{
 const base=await realpath(tmpdir()),workspace=await mkdtemp(join(base,"paasta-task-browser-"));
 const runtime=new CodeRuntime(workspace);
 let requests=0,navigated=0,advertised,observed=[];
 const preview=createServer((req,res)=>{navigated++;res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>Fixture preview</title><h1>Agent fixture page</h1>");});
 await listen(preview);
 const path="http://127.0.0.1:"+preview.address().port;
 const call=(name,args)=>({tool_calls:[{index:0,id:"fixture_call_"+requests,type:"function",function:{name,arguments:JSON.stringify(args)}}]});
 const provider=createServer(async(req,res)=>{
  let raw="";for await(const chunk of req)raw+=chunk;
  const input=JSON.parse(raw);requests++;
  advertised=(input.tools||[]).map(x=>x.function.name);
  observed.push(...input.messages.filter(x=>x.role==="tool"));
  const browser=advertised.find(name=>name.startsWith("browser_")&&name.endsWith("_navigate"));
  const delta=requests===1&&advertised.includes("todowrite")?call("todowrite",{todos:[{content:"باز کردن پیش‌نمایش",status:"in_progress",priority:"medium"}]}):requests===2&&browser?call(browser,{url:path}):{content:"Fixture complete."};
  res.writeHead(200,{"Content-Type":"text/event-stream"});
  for(const [d,f] of [[delta,null],[{},delta.tool_calls?"tool_calls":"stop"]])res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"synthetic",choices:[{index:0,delta:d,finish_reason:f}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
  res.end("data: [DONE]\n\n");
 });
 await listen(provider);
 try{
  const c=providerConfig([{id:"synthetic",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}],"fixture","http://127.0.0.1:"+provider.address().port);
  c.mcp={browser:browserConfig()};
  await runtime.start(c);
  assert.equal((await runtime.call("/mcp")).browser?.status,"connected");
  const session=await runtime.call("/session",{method:"POST",body:{title:"Local tool fixture",permission:sessionPermissions("review")}});
  await runtime.call("/session/"+session.id+"/prompt_async",{method:"POST",body:{agent:"build",model:{providerID:"paasta",modelID:"synthetic"},parts:[{type:"text",text:"Plan and visit the harmless loopback test fixture."}]}});
  let approval;
  for(let i=0;i<100&&!approval;i++){
   const pending=await runtime.call("/permission");
   approval=pending.find(p=>p.sessionID===session.id);
   if(!approval)await new Promise(r=>setTimeout(r,150));
  }
  assert(advertised.includes("todowrite"));assert(advertised.some(n=>n.startsWith("browser_")&&n.endsWith("_navigate")));
  assert.match(approval?.permission||"",/^browser_.*navigate$/);assert.equal(navigated,0);
  await runtime.call("/permission/"+approval.id+"/reply",{method:"POST",body:{reply:"once"}});
  for(let i=0;i<260&&requests<3;i++)await new Promise(r=>setTimeout(r,150));
  assert(navigated>0);assert(requests>=3);
  assert.match(JSON.stringify(observed),/Fixture preview|Agent fixture page/);
  const history=await runtime.call("/session/"+session.id+"/message");
  assert(history.some(m=>m.parts.some(p=>p.tool==="todowrite"&&p.state.status==="completed")));
 }finally{await runtime.stop();await Promise.all([close(preview),close(provider)]);assert(workspace.startsWith(join(base,"paasta-task-browser-")));await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
