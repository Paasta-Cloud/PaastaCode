import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
import {toolInterruption} from "../web/model-issue.js";
const model="fixture-abort";

test("pinned engine user abort does not erase an earlier confirmed edit",{timeout:55000},async t=>{
  const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-abort-tool-")));
  const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
  const {startServer}=await import("../src/server.mjs");
  const first=join(workspace,"first.txt"),second=join(workspace,"second.txt");
  await writeFile(first,"from-old-first");await writeFile(second,"from-old-second");
  let app,calls=0;
  const provider=createServer(async(req,res)=>{
    for await(const _ of req){}
    const request=++calls,target=request===1?first:second,suffix=request===1?"first":"second";
    const payload={filePath:target,oldString:"from-old-"+suffix,newString:"to-new-"+suffix,replaceAll:false};
    const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]});
    res.writeHead(200,{"content-type":"text/event-stream"});
    if(request>2){res.end("data: "+frame({role:"assistant",content:"fixture stop"},"stop")+"\n\ndata: [DONE]\n\n");return;}
    res.write("data: "+frame({role:"assistant",tool_calls:[{index:0,id:"fixture-tool-"+request,type:"function",function:{name:"edit",arguments:JSON.stringify(payload)}}]})+"\n\n");
    res.write("data: "+frame({},"tool_calls")+"\n\n");
    res.end("data: [DONE]\n\n");
  });
  await new Promise(r=>provider.listen(0,"127.0.0.1",r));
  const origin="http://127.0.0.1:"+provider.address().port;
  const account={origin,credentials:{token:"fixture",aiKey:"fixture"},
    async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},
      models:[{id:model,name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
        input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
    async request(){throw Error("unexpected external request");}};
  try{
    app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})},auraCanary:false});
    const call=async(path,input,expected=200)=>{
      const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
        ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
      const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
    };
    const until=async fn=>{for(let i=0;i<100;i++){const value=await fn();if(value)return value;await wait(100);}throw Error("Wait for fixture condition timed out");};
    const {id}=await call("sessions",{});
    await call("prompt",{id,model,text:"Apply first file edit then second, each through ordinary approval."});
    const pending=async()=>await until(async()=>(await call("permissions")).find(p=>p.sessionID===id&&p.permission==="edit"));
    const approval=await pending();
    await call("permission",{id:approval.id,reply:"once"});
    const another=await until(async()=>(await call("permissions")).find(p=>p.sessionID===id&&p.permission==="edit"&&p.id!==approval.id));
    assert(another);
    assert.equal(await readFile(first,"utf8"),"to-new-first");
    assert.equal(await readFile(second,"utf8"),"from-old-second");
    await call("abort",{id});
    const trace=await until(async()=>{
      if((await call("status"))[id])return null;
      const messages=await call("messages?id="+id),parts=messages.flatMap(m=>m.parts||[]).filter(p=>p.type==="tool"&&p.tool==="edit");
      const stopped=parts.find(p=>p.state?.status==="error");
      return stopped?{parts,stopped}:null;
    });
    assert.equal(trace.parts.filter(p=>p.state?.status==="completed").length,1);
    t.diagnostic("Observed native error marker category: "+(toolInterruption(trace.stopped)?.kind||"other"));
    assert.deepEqual(toolInterruption(trace.stopped),{kind:"interrupted",effect:"unknown"});
    assert.equal(await readFile(first,"utf8"),"to-new-first");
    assert.equal(await readFile(second,"utf8"),"from-old-second","approval-paused fixture cannot execute second write");
    assert.equal(calls,2,"neither prior edit nor rejected edit was replayed");
  }finally{
    await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
    const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-abort-tool-/);
    await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
