import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,realpath,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal V2 app advertises scoped Git, verifies its branch, and keeps disabled tools and other MCPs unavailable",{skip:!binary,timeout:40000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-scoped-dir-"))),workspace=join(root,"project"),home=join(root,"state");
 await mkdir(join(workspace,".git"),{recursive:true});await mkdir(home);
 await writeFile(join(workspace,".git","HEAD"),"ref: refs/heads/scoped-fixture\n");
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const model="fixture",owner={id:"test-suite",tenantId:"test-fixture",name:"QA only"},wait=ms=>new Promise(r=>setTimeout(r,ms));
 const name="paasta_scope_git_metadata",found=[],failures=[];
 let app,expectDisabled=false;
 const mock=createServer(async(req,res)=>{
   try{
    let b="";for await(const chunk of req)b+=chunk;const p=JSON.parse(b);
    const tool=p.messages.at(-1),frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"case-"+found.length,object:"chat.completion.chunk",model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
    let out;
    if(tool.role==="tool"){
      assert.equal(p.tools,undefined);assert.deepEqual(JSON.parse(tool.content),{code:"git-metadata-ok",mode:"branch",branch:"scoped-fixture"});
      assert.doesNotMatch(JSON.stringify(p),/Temp\\|\.git\/HEAD/);
      found.push("verified");out=frame({role:"assistant",content:"Verified topic branch."})+frame({},"stop");
    }else if(expectDisabled){
      assert.equal(p.tools,undefined);assert.match(p.messages[0].content,/disabled: filesystem, git/);
      assert.match(p.messages[0].content,/For THIS turn callable: none/);
      found.push("disabled");out=frame({role:"assistant",content:"Tool is disabled."})+frame({},"stop");
    }else{
      assert.deepEqual((p.tools??[]).map(x=>x.function.name),[name], JSON.stringify(p.messages).slice(0,5500));assert.match(p.messages[0].content,/capability directory/);
      assert.match(p.messages[0].content,/reference only; not callable in V2: docker, duckduckgo, helm, kubernetes, obsidian, prometheus, systemd/);
      found.push("offered");out=frame({role:"assistant",tool_calls:[{index:0,id:"call_git",type:"function",function:{name,arguments:"{}"}}]})+frame({},"tool_calls");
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
  const {data:d}=await api("integrations");
  assert.equal(d.restricted,true);assert.equal(d.servers.filter(x=>x.managedScoped&&x.enabled).length,3);
  assert.equal(d.catalog.mcp.filter(x=>x.referenceOnly).length,10);
  assert.equal((await api("integrations",{kind:"mcp",name:"duckduckgo",action:"preset"})).status,403);
  const {data:{id}}=await api("sessions",{});
  assert.equal((await api("prompt",{id,model,text:"/git-metadata",workspaceTools:true})).status,200);
  for(let i=0;i<100&&!found.includes("verified");i++){assert.ifError(failures[0]);await wait(80);}
  assert.deepEqual(found,["offered","verified"]);
  assert.equal((await api("integrations",{kind:"mcp",name:"filesystem",action:"toggle",enabled:false})).status,200);
  assert.equal((await api("integrations",{kind:"mcp",name:"git",action:"toggle",enabled:false})).status,200);
  expectDisabled=true;
  const {data:{id:second}}=await api("sessions",{});
  assert.equal((await api("prompt",{id:second,model,text:"/git-metadata",workspaceTools:true})).status,200);
  for(let i=0;i<100&&!found.includes("disabled");i++){assert.ifError(failures[0]);await wait(80);}
  assert.deepEqual(found,["offered","verified","disabled"]);
 }finally{
  await app?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));
  if(dirname(root)===base&&/^paasta-scoped-dir-/.test(basename(root))&&await realpath(root).catch(()=>null)===root)
    await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:120}).catch(()=>{});
 }
});
