import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,realpath,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("one natural V2 chat progressively exposes a skill chosen by the model without granting its dependencies",{skip:!binary,timeout:40000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-discovery-fixture-"))),workspace=join(root,"project"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const model="fixture",owner={id:"test-suite",tenantId:"test-fixture",name:"QA only"},wait=ms=>new Promise(r=>setTimeout(r,ms));
 const name="paasta_scope_capability_discovery",id="test-generation",found=[],failures=[];
 let app;
 const mock=createServer(async(req,res)=>{
   try{
    let b="";for await(const chunk of req)b+=chunk;const p=JSON.parse(b);
    const tool=p.messages.at(-1),frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"case-"+found.length,object:"chat.completion.chunk",model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
    let out;
    if(tool.role==="tool"){
      assert.equal(p.tools,undefined);const result=JSON.parse(tool.content);
      assert.equal(result.code,"capability-details");assert.equal(result.data.id,id);assert.ok(result.guidance.length>80);
      assert.match(result.notice,/does not grant execution/);
      found.push("detail");out=frame({role:"assistant",content:"Used the selected guidance without running tests."})+frame({},"stop");
    }else{
      assert.deepEqual((p.tools??[]).map(x=>x.function.name),[name],p.messages?.[0]?.content);
      assert.ok(p.tools[0].function.parameters.properties.id);
      assert.match(p.messages[0].content,/Relevant registry IDs for user request: test-generation/);
      assert.doesNotMatch(p.messages[0].content,/Bundled skill:/);
      found.push("offer");out=frame({role:"assistant",tool_calls:[{index:0,id:"call_registry",type:"function",function:{name,arguments:JSON.stringify({id})}}]})+frame({},"tool_calls");
    }
    res.writeHead(200,{"content-type":"text/event-stream"});res.end(out+"data: [DONE]\n\n");
   } catch(e){failures.push(e);res.writeHead(400);res.end("{}");}
 });
 await new Promise(r=>mock.listen(0,"127.0.0.1",r));
 const account={origin:"http://127.0.0.1:"+mock.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async identity(){return owner},async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"]}]}}};
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home,binary}),deployment:{state:async()=>({connected:false})},auraCanary:false});
  await app.ensureReady();
  const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});return {status:r.status,data:await r.json()}};
  const {data:hint}=await api("capabilities?id="+id);assert.equal(hint.type,"skill");assert.equal(hint.guidance,undefined);
  const {data:{id:conversation}}=await api("sessions",{});
  assert.equal((await api("prompt",{id:conversation,model,text:"I need a test plan for signup validation",workspaceTools:true})).status,200);
  for(let i=0;i<100&&!found.includes("detail");i++){assert.ifError(failures[0]);await wait(80);}
  assert.deepEqual(found,["offer","detail"]);
 }finally{
  await app?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));
  if(dirname(root)===base&&/^paasta-discovery-fixture-/.test(basename(root))&&await realpath(root).catch(()=>null)===root)
    await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:120}).catch(()=>{});
 }
});
