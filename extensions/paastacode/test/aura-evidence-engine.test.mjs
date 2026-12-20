import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {verificationEvidence} from "../src/aura-evidence.mjs";

test("Pinned OpenCode reads exit status from real local checks",{timeout:85000},async()=>{
  const root=await mkdtemp(join(tmpdir(),"aura-evidence-engine-"));const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
  const {startServer}=await import("../src/server.mjs");const testContext=process.env.NODE_TEST_CONTEXT;
  const captured=[];

  const provider=createServer(async(req,res)=>{
    let raw="";for await(const chunk of req)raw+=chunk;
    const q=JSON.parse(raw),count=500;
    captured.push(q);
    const tool=q.messages?.at(-1)?.role==="user"&&q.messages.at(-1).content==="Run scoped check";
    const content="Fixture normal response";
    const chunks=tool?[[{role:"assistant",tool_calls:[{index:0,id:"fixture_"+captured.length,type:"function",function:{name:"bash",arguments:JSON.stringify({command:"node --test",description:"Run local fixture tests",workdir:workspace})}}]},null],[{},"tool_calls"]]:[[{role:"assistant",content},null],[{},"stop"]];
    res.writeHead(200,{"content-type":"text/event-stream"});
    for(const [delta,finish_reason] of chunks){
      res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:q.model,choices:[{index:0,delta,finish_reason}],
        ...(finish_reason?{usage:{prompt_tokens:count,prompt_tokens_details:{cached_tokens:48},completion_tokens:10,completion_tokens_details:{reasoning_tokens:4},total_tokens:count+10}}:{})})+"\n\n");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));let app;
  try{
    // Node's test runner otherwise makes nested node --test skip the fixture with code 0.
    delete process.env.NODE_TEST_CONTEXT;
    app=await startServer({workspace,account:{origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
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
    const turn=async(id,text)=>{
      await req("prompt",{id,text,model:"fixture"});
      return until(async()=>{
        const history=await messages(id),last=history.at(-1),state=await req("status");
        for(const perm of await req("permissions")){if(perm.sessionID===id&&perm.permission==="bash")await req("permission",{id:perm.id,reply:"once"});}
        if(history.some(item=>item.info.role==="user"&&item.parts.some(part=>part.text===text))&&last?.info?.role==="assistant"&&last.info.time?.completed&&!state[id]){
          assert.ok(!last.info.error,JSON.stringify(last.info.error));return history;
        }
      });
    };
    await writeFile(join(workspace,"fixture.test.mjs"),'import test from "node:test"; test("pass",()=>{});');
    const {id}=await req("sessions",{});
    const result=await turn(id,"Run scoped check");
    const pass=verificationEvidence(result,{workspace,requiredLevel:2});
    assert.equal(pass.status,"PASSED");
    assert.equal(pass.checks[0].exitCode,0);
    await writeFile(join(workspace,"fixture.test.mjs"),'import test from "node:test"; test("fail",()=>{throw new Error("failed check");});');
    const failed=await turn(id,"Run scoped check");
    const fail=verificationEvidence(failed,{workspace,requiredLevel:2});
    assert.equal(fail.status,"FAILED");
    assert.equal(fail.checks[0].exitCode,1);

  }finally{
    if(testContext!==undefined)process.env.NODE_TEST_CONTEXT=testContext;
    await app?.close();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
    const safe=await realpath(root),temp=await realpath(tmpdir());
    assert.equal(dirname(safe),temp);assert.match(basename(safe),/^aura-evidence-engine-/);
    await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
