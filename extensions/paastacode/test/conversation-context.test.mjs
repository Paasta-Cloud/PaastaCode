import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {conversationContext,nativeUsage,compactionCheckpoints} from "../src/conversation-context.mjs";
import {cacheObservation,compactionHeaderEvidence,planContextBudget} from "../src/context-budget.mjs";

test("zero/unreported usage stays unknown; compaction prices count cached input and reasoning only once",()=>{
  assert.equal(nativeUsage({tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}}),null);
  const marker={info:{id:"msg_before",role:"user"},parts:[{type:"compaction",auto:true}]};
  const summary={info:{id:"msg_summary",role:"assistant",parentID:"msg_before",summary:true,finish:"stop",time:{completed:2},modelID:"fixture",cost:0,
    tokens:{input:80,output:6,reasoning:4,cache:{read:48,write:0}}},parts:[{type:"text",text:"## Objective\nKeep a project decision."}]};
  const model={id:"fixture",context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10};
  const report=conversationContext([marker,summary],{models:[model],model,pricing:{mode:"payg"}});
  assert.equal(report.usedTokens,report.breakdown.messages);
  assert.notEqual(report.usedTokens,138,"summary request input is not the next prompt context");
  assert.equal(report.contextLimit,32000);
  assert.equal(report.status,"idle");
  assert.equal(report.canCompact,false);
  const [checkpoint]=report.checkpoints;
  assert.equal(checkpoint.inputTokens,128);
  assert.equal(checkpoint.outputTokens,10);
  assert.equal(checkpoint.cachedInputTokens,48);
  assert.equal(checkpoint.providerCost,null);
  assert.equal(checkpoint.estimatedCost,.01048);
  assert.equal(compactionCheckpoints([marker,{...summary,info:{...summary.info,finish:"length"}}]).length,0);
  assert.equal(conversationContext([marker],{model,busy:true}).status,"compacting");
  assert.equal(conversationContext([marker],{model,busy:false}).status,"failed");
});

test("advisory budget reserves and cache counters are measured or explicitly unknown",()=>{
  const base={contextLimit:32000,outputReserve:4096,usedTokens:23800,toolTokens:900,pendingInputTokens:1100};
  const planning=planContextBudget(base);
  assert.equal(planning.advertisedContext,32000);
  assert.equal(planning.reservedOutput,4096);
  assert.equal(planning.toolResponseReserve,1280);
  assert.equal(planning.safetyMargin,1280);
  assert.equal(planning.availableInputBudget,25344);
  assert.equal(planning.predictedNextInput,24900);
  assert.equal(planning.state,"approaching");
  assert.equal(planContextBudget({...base,contextLimit:null}).availableInputBudget,null);
  assert.equal(planContextBudget({...base,usedTokens:null}).state,"unknown");
  assert.equal(planContextBudget({...base,outputReserve:32000}).action,"review-model-limit");
  assert.equal(planContextBudget({...base,usedTokens:26000,pressureAfterCompaction:2}).action,"review-context-growth");
  assert.equal(planContextBudget({...base,usedTokens:26000,busy:true}).action,"wait-for-turn");
  assert.equal(planContextBudget({...base,usedTokens:26000,toolTokens:14000}).action,"review-tool-output");
  assert.equal(cacheObservation({inputTokens:100,cachedInputTokens:0,cacheWriteTokens:0}).cacheHitRate,null);
  assert.equal(cacheObservation({inputTokens:100,cachedInputTokens:40,cacheWriteTokens:5}).uncachedInputTokens,55);
  assert.equal(cacheObservation({inputTokens:100,cachedInputTokens:40,cacheWriteTokens:0}).cacheHitRate,.4);
  assert.equal(cacheObservation({inputTokens:100,cachedInputTokens:140,cacheWriteTokens:0}).cacheReadTokens,null);
  const fidelity=compactionHeaderEvidence("## Instructions\nOne exact constraint.\n## Relevant files / directories\nfixture.txt\n## هدف\nFixture");
  assert.equal(fidelity.sections.objective,true);
  assert.equal(fidelity.sections.requirements,true);
  assert.equal(fidelity.sections.files,true);
  assert.equal(fidelity.sections.verification,false);
  assert.equal(fidelity.scope,"structure-only");
});

test("bundled hook is materialized by content and a mismatched physical file is rejected",async()=>{
  const {materializeAuraPlugin}=await import("../src/aura-compaction-install.mjs");
  const home=await mkdtemp(join(tmpdir(),"paasta-context-hook-"));
  try{
    const [url1,url2]=await Promise.all([materializeAuraPlugin(home),materializeAuraPlugin(home)]);
    assert.equal(url1,url2);
    assert.deepEqual(await readFile(fileURLToPath(url1)),await readFile(new URL("../src/aura-compaction-plugin.mjs",import.meta.url)));
    await writeFile(fileURLToPath(url1),"export default ()=>({})");
    await assert.rejects(materializeAuraPlugin(home),/content mismatch/);
  }finally{await rm(home,{recursive:true,force:true});}
});

test("Windows pinned engine auto-compacts, continues same task, manual compact and safe restore via PaastaCode API",{timeout:85000},async()=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-context-real-"));const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
  const {startServer}=await import("../src/server.mjs");
  const {CodeRuntime}=await import("../src/runtime.mjs");
  // Exercise the real materialization and installed engine hook without
  // relying on account/canary policy (covered by the app rollout tests).
  class CanaryRuntime extends CodeRuntime {
    start(config,options){this.auraCompaction=true;return super.start(config,options);}
  }
  const sentinel=join(workspace,"fixture.txt");await writeFile(sentinel,"unchanged");
  const captured=[];
  let blockManual,signalManual;
  const provider=createServer(async(req,res)=>{
    let raw="";for await(const chunk of req)raw+=chunk;
    const q=JSON.parse(raw),incoming=JSON.stringify(q.messages||[]),isSummary=q.messages?.[0]?.content?.includes("context summarization agent");
    captured.push({isSummary,tools:q.tools,req:q});
    if(isSummary&&incoming.includes("MANUAL_WAIT")&&blockManual){signalManual(); await blockManual;}
    const summary="## Objective\nRetain project intent.\n## Requirements\nKeep FOO_ACTIVE exactly.\n## Work State\nCompleted read-only fixture.\n## Next Move\nContinue from the active task.\n## Relevant Files\n- fixture.txt";
    const count=!isSummary&&incoming.includes("AUTO_MOCK_HIGH")?31000:isSummary?128:500;
    const tool=!isSummary&&q.messages?.at(-1)?.role==="user"&&q.messages.at(-1).content==="FIRST_RAW_ONLY FOO_ACTIVE";
    const content=isSummary?summary:"Fixture normal response";
    const chunks=tool?[[{role:"assistant",tool_calls:[{index:0,id:"fixture_read_1",type:"function",function:{name:"read",arguments:JSON.stringify({filePath:sentinel})}}]},null],[{},"tool_calls"]]:[[{role:"assistant",content},null],[{},"stop"]];
    res.writeHead(200,{"content-type":"text/event-stream"});
    for(const [delta,finish_reason] of chunks){
      res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:q.model,choices:[{index:0,delta,finish_reason}],
        ...(finish_reason?{usage:{prompt_tokens:count,prompt_tokens_details:{cached_tokens:48},completion_tokens:10,completion_tokens_details:{reasoning_tokens:4},total_tokens:count+10}}:{})})+"\n\n");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));let app;
  try{
    app=await startServer({workspace,runtime:new CanaryRuntime(workspace),account:{origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
      async context(){return {account:{id:"local",tenantId:"test"},coding:{mode:"payg"},features:{taskBudgets:true},models:[
        {id:"fixture",name:"Context Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10}]};},
      async request(){return {};}
    },deployment:{state:async()=>({connected:false})}});
    const req=async(path,input,expected=200)=>{
      const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
        ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
      const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
    };
    const until=async parse=>{for(let i=0;i<150;i++){const value=await parse();if(value)return value;await new Promise(r=>setTimeout(r,140));}throw Error("Wait for engine state timed out");};
    const messages=id=>req("messages?id="+id);
    const context=id=>req("context?id="+id+"&model=fixture");
    const turn=async(id,text)=>{
      await req("prompt",{id,text,model:"fixture"});
      return until(async()=>{
        const history=await messages(id),last=history.at(-1),state=await req("status");
        if(history.some(item=>item.info.role==="user"&&item.parts.some(part=>part.text===text))&&last?.info?.role==="assistant"&&last.info.time?.completed&&!state[id]){
          assert.ok(!last.info.error,JSON.stringify(last.info.error));return history;
        }
      });
    };
    assert.equal((await req("state")).features.contextCompaction,true);
    const {id:automatic}=await req("sessions",{});
    const {id:manual}=await req("sessions",{});
    assert.equal((await context(automatic)).canCompact,false);
    await turn(automatic,"FIRST_RAW_ONLY FOO_ACTIVE");
    assert.ok(captured.some(item=>item.req.messages.some(m=>m.role==="tool"&&JSON.stringify(m).includes("unchanged"))),"real pinned read tool result should be sent once before compaction");
    assert.equal(app.runtime.auraCompactionActive,true);
    const result=await turn(automatic,"AUTO_MOCK_HIGH");
    assert.ok(result.some(item=>item.parts.some(p=>p.type==="compaction"&&p.auto===true)));
    const automaticReport=await context(automatic);
    assert.equal(automaticReport.checkpoints.length,1);
    assert.equal(automaticReport.checkpoints[0].automatic,true);
    assert.equal(automaticReport.checkpoints[0].estimatedCost,.01048);
    assert.equal(automaticReport.usedTokens,510);
    const resumed=captured.find(item=>!item.isSummary&&JSON.stringify(item.req.messages).includes("Retain project intent"));
    assert.ok(resumed,"pinned engine should resume using summary without user retry");
    assert.ok(!JSON.stringify(resumed.req.messages).includes("FIRST_RAW_ONLY"),"old history must not be sent again");
    const autoWire=captured.find(item=>item.isSummary); assert.equal(autoWire.tools,undefined,"compactor must not be able to call tools");
    assert.match(JSON.stringify(autoWire.req.messages),/AURA continuity checklist/,"bundled canary hook must reach the native summary request");
    assert.match(JSON.stringify(autoWire.req.messages),/hard constraints/);
    assert.match(JSON.stringify(autoWire.req.messages),/verification evidence/);
    assert.ok(captured.filter(item=>!item.isSummary).every(item=>!JSON.stringify(item.req.messages).includes("AURA continuity checklist")),
      "the hook shall not mutate normal provider messages");
    const inputs=captured.filter(item=>!item.isSummary).slice(0,3);
    const prefix=item=>JSON.stringify([item.req.messages.filter(message=>message.role==="system"),item.req.tools]);
    assert.ok(inputs.every(item=>prefix(item)===prefix(inputs[0])),"same-model stable system + tool serialization persisted through multiple turns");
    assert.equal(automaticReport.cache.cacheReadTokens,48);
    assert.equal(automaticReport.cache.cacheHitRate,48/500);
    assert.equal(automaticReport.checkpoints[0].fidelity.scope,"structure-only");
    assert.match(JSON.stringify(autoWire.req.messages),/fixture\.txt/,"summary inputs need the completed file-read context");
    assert.ok(resumed.req.messages.every(item=>item.role!=="tool"),"the post-summary request must not orphan old tool results");
    assert.ok((await messages(automatic)).some(item=>item.parts.some(p=>p.text?.includes("FIRST_RAW_ONLY"))),"UI transcript must preserve raw history");
    await turn(manual,"MANUAL_WAIT FOO_ACTIVE");
    assert.equal((await context(manual)).canCompact,true);
    const started=new Promise(resolve=>{signalManual=resolve;});
    let release;blockManual=new Promise(resolve=>{release=resolve;});
    try{
      assert.deepEqual(await req("context/compact",{id:manual,model:"fixture"}),{accepted:true});
      await started;
      const during=await context(manual);
      assert.equal(during.status,"compacting");
      await req("context/compact",{id:manual,model:"fixture"},409);
      await req("prompt",{id:manual,model:"fixture",text:"busy blocked"},409);
    }finally{release();}
    const finished=await until(async()=>{const c=await context(manual);return c.status==="idle"&&c.checkpoints.length&&c;});
    assert.equal(finished.checkpoints[0].automatic,false);
    assert.ok(captured.find(item=>item.isSummary&&JSON.stringify(item.req.messages).includes("MANUAL_WAIT")&&
      JSON.stringify(item.req.messages).includes("AURA continuity checklist")),"hook should also apply to manual compaction");
    await req("context/restore",{id:manual,checkpoint:automaticReport.checkpoints[0].id},400);
    const before=captured.length,{id:branch}=await req("context/restore",{id:manual,checkpoint:finished.checkpoints[0].id});
    assert.notEqual(branch,manual);
    assert.equal(captured.length,before,"Restoring only context must not incur another model call");
    assert.ok((await req("sessions")).some(entry=>entry.id===branch));
    const fork=await messages(branch);
    assert.ok(fork.some(item=>item.parts.some(p=>p.text?.includes("MANUAL_WAIT"))));
    assert.ok(fork.every(item=>item.info.summary!==true&&!item.parts.some(p=>p.type==="compaction")));
    assert.equal((await context(manual)).checkpoints.length,1);
    assert.equal(await readFile(sentinel,"utf8"),"unchanged");
  }finally{
    await app?.close();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
