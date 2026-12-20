import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("native double workspace action retains the first receipt and never executes the second",{skip:!binary||process.platform!=="win32",timeout:38000},async()=>{
 const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-dual-action-fixture-")));
 const workspace=join(root,"project"),home=join(root,"home");
 await mkdir(workspace);await mkdir(home);
 const [{startServer},{OpenCodeV2Runtime}]=await Promise.all([import("../src/server.mjs"),import("../src/opencode-v2-runtime.mjs")]);
 const model="fixture-model",action="paasta_scope_workspace_action",wire=[],errors=[];
 const upstream=createServer(async(req,res)=>{
  try{
   let raw="";for await(const chunk of req)raw+=chunk;
   const p=JSON.parse(raw);
   const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"case-"+wire.length,object:"chat.completion.chunk",model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
   if(wire.length===0){
    assert.deepEqual(p.tools.map(t=>t.function.name),[action]);
    wire.push("offer");
    const calls=["backend_status","browser_layout"].map((a,i)=>({index:i,id:"call-fixture-"+i,type:"function",function:{name:action,arguments:JSON.stringify({action:a})}}));
    res.writeHead(200,{"content-type":"text/event-stream"});
    res.end(frame({role:"assistant",content:"I will check.",tool_calls:calls})+frame({},"tool_calls")+"data: [DONE]\n\n");return;
   }
   assert.deepEqual(wire,["offer"]);
   assert.equal(p.tools,undefined);
   assert.match(p.messages[0].content,/parallel action requests were skipped locally/);
   assert.deepEqual(p.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content)),[{code:"backend-preview-no-active",owned:false}]);
   assert.doesNotMatch(JSON.stringify(p),/browser_layout|workspace-action-skipped|call-fixture-1/);
   wire.push("receipt");
   res.writeHead(200,{"content-type":"text/event-stream"});
   res.end(frame({role:"assistant",content:"First result preserved; second action skipped."})+frame({},"stop")+"data: [DONE]\n\n");
  }catch(e){errors.push(e);res.writeHead(400).end("{}");}
 });
 await new Promise(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const owner={id:"synthetic-owner",tenantId:"synthetic-tenant",name:"Synthetic"};
 const account={origin:"http://127.0.0.1:"+upstream.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async identity(){return owner;},async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"]}]};}};
 let app;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home,binary}),deployment:{state:async()=>({connected:false})},auraCanary:false,daemon:true});
  await app.ensureReady();
  const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});return {status:r.status,data:await r.json()};};
  const {data:{id}}=await api("sessions",{});
  await api("desk/next");
  assert.equal((await api("prompt",{id,model,text:"Check this local project status and tell me what is available.",workspaceTools:true})).status,200);
  let rows=[];
  for(let i=0;i<130;i++){
    assert.ifError(errors[0]);
    assert.deepEqual((await api("desk/next")).data,{},"The extra layout action must not run");
    rows=(await api("messages?id="+id)).data;
    if(rows.some(r=>r.parts.some(p=>p.text==="First result preserved; second action skipped.")))break;
    await new Promise(r=>setTimeout(r,90));
  }
  assert.ifError(errors[0]);assert.deepEqual(wire,["offer","receipt"]);
  assert.ok(rows.some(r=>r.parts.some(p=>p.text==="First result preserved; second action skipped.")));
  assert.ok(rows.some(r=>r.parts.some(p=>p.state?.metadata?.workspaceAction?.code==="backend-preview-no-active")));
  assert.ok(rows.some(r=>r.parts.some(p=>p.state?.metadata?.workspaceAction?.code==="workspace-action-skipped")));
 }finally{
  await app?.close();upstream.closeAllConnections();await new Promise(r=>upstream.close(r));
  if(dirname(root)===temp&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});
 }
});
