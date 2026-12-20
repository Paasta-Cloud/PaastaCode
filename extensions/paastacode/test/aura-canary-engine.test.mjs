
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {mkdtemp,mkdir,readFile,readdir,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";

test("AURA canary counts a native run, duplicate clicks do not replay, restart preserves its verified usage",{timeout:85000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-aura-canary-"));
 const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs");const captured=[];
 let openGate;const gate=new Promise(resolve=>{openGate=resolve});
 let block=true,tenantId="tenant-a",app;
 const provider=createServer(async(req,res)=>{
  let body="";for await(const chunk of req)body+=chunk;
  const frame=JSON.parse(body);captured.push(frame);
  if(block){block=false;await gate;}
  res.writeHead(200,{"content-type":"text/event-stream"});
  for(const [delta,finish_reason] of [[{role:"assistant",content:"Local fixture response"},null],[{},"stop"]]){
   res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:frame.model,choices:[{index:0,delta,finish_reason}],
    ...(finish_reason?{usage:{prompt_tokens:120,prompt_tokens_details:{cached_tokens:30},completion_tokens:10,completion_tokens_details:{reasoning_tokens:4},total_tokens:130}}:{})})+"\n\n");
  }
  res.end("data: [DONE]\n\n");
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId},coding:{mode:"payg"},features:{},models:[
    {id:"fixture",name:"AURA Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
      input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10}]};},async request(){return {};}};
 const request=async(path,input,expected=200)=>{
  const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
    ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
  const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return data;
 };
 const until=async parse=>{for(let i=0;i<130;i++){const value=await parse();if(value)return value;await new Promise(r=>setTimeout(r,140));}throw Error("Timed out");};
 const launch=async auraCanary=>{app=await startServer({workspace,account,auraCanary,deployment:{state:async()=>({connected:false})}});await request("state");};
 try{
  await launch(true);
  assert.equal((await request("state")).features.auraRuntime,true);
  const memory=await request("aura/memory"),record={title:"انتخاب تست",content:"MEMORY_MUST_NOT_LEAVE",type:"decision",provenance:"یادداشت آزمایشی"};
  assert.equal(memory.revision,0);
  await request("aura/memory",{action:"add",record,expectedRevision:0,approved:false},400);
  const added=await request("aura/memory",{action:"add",record,expectedRevision:0,approved:true});
  assert.equal((await request("aura/memory?q="+encodeURIComponent("انتخاب"))).records[0].id,added.record.id);
  const scenario="PRIVATE_FIXTURE_ONLY";
  const hint=await request("aura/route",{text:"Check a small project",model:"fixture"});
  assert.equal(hint.modelId,"fixture");
  assert.equal(hint.estimate.unit,"toman");assert.equal(captured.length,0);
  const {id}=await request("sessions",{});
  const input={id,text:scenario,model:"fixture",requestId:randomUUID()};
  const submitted=await request("prompt",input);
  assert.ok(submitted.runId);
  await until(()=>captured.length>0);
  const repeat=await request("prompt",input);assert.equal(repeat.duplicate,true);assert.equal(repeat.runId,submitted.runId);assert.equal(captured.length,1);
  await request("prompt",{...input,text:"attempt while active",requestId:randomUUID()},400);
  openGate();
  const ledgerDir=join(root,"state","aura-v1");
  await until(async()=>{
    const preview=await request("messages?id="+id+"&tail=1");
    assert(Array.isArray(preview.messages));
    // Reading only the preview must still reconcile the real local ledger.
    const files=(await readdir(ledgerDir)).filter(name=>name.endsWith(".json"));
    for(const file of files){
      const saved=JSON.parse(await readFile(join(ledgerDir,file),"utf8"));
      if(saved.runs.some(run=>run.id===submitted.runId&&run.status==="completed"))return true;
    }
  });
  const report=await request("aura?id="+id);
  assert.equal(report.runs.length,1);const run=report.runs[0];
  assert.equal(run.model,"fixture");assert.equal(run.usage.modelCallsObserved,1);
  assert.equal(run.usage.inputTokens,120);assert.equal(run.usage.cachedInputTokens,30);
  assert.equal(run.usage.outputTokens,10);assert.equal(run.usage.reasoningTokens,4);
  assert.equal(run.usage.billedCost,null);assert(Math.abs(run.usage.estimatedCost-.0113)<1e-10);
  assert.equal(report.evidence.status,"NOT_VERIFIED");
  const dir=join(root,"state","aura-v1"),files=await readdir(dir);assert.equal(files.length,1);
  const saved=await readFile(join(dir,files[0]),"utf8");
  for(const value of [scenario,input.requestId,"Local fixture response",workspace])assert(!saved.includes(value));
  await app.close();await launch(true);
  const restored=await request("aura?id="+id);
  assert.equal(restored.runs[0].id,submitted.runId);
  assert.equal(restored.runs[0].status,"completed");
  assert.equal((await request("aura/memory")).records[0].content,"MEMORY_MUST_NOT_LEAVE");
  assert(!JSON.stringify(captured).includes("MEMORY_MUST_NOT_LEAVE"));

  assert.equal((await request("prompt",input)).duplicate,true);
  assert.equal(captured.length,1);
  const automatic=await request("sessions",{});
  await request("prompt",{id:automatic.id,text:"Create a short plan then proceed",model:"fixture",phase:"plan",executionModel:"fixture",autoExecute:true,requestId:randomUUID()});
  const auto=await until(async()=>{
    const report=await request("aura?id="+automatic.id);
    return report.runs[0]?.status==="completed"&&report;
  });
  assert.equal(auto.runs.length,1);
  assert.equal(auto.runs[0].mode,"auto");
  assert.equal(auto.runs[0].usage.modelCallsObserved,2);
  assert.equal(auto.runs[0].usage.inputTokens,240);
  assert.equal(captured.length,3,"the native handoff ran exactly once and joined this run");
  tenantId="tenant-b";
  await app.close();await launch(true);
  const fresh=await request("sessions",{});
  assert.equal((await request("aura/memory")).records.length,0);

  assert.equal((await request("aura?id="+fresh.id)).runs.length,0);
  await app.close();await launch(false);
  assert.equal((await request("state")).features.auraRuntime,false);
  await request("aura?id="+id,undefined,404);
 }finally{
  openGate();await app?.close();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
  const safe=await realpath(root),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-aura-canary-/);
  await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});

