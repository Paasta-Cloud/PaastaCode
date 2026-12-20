
import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir,homedir} from "node:os";
import {PaastaAccount} from "../src/account.mjs";
import {asCredits,modelForPricing,pricingFromContext} from "../web/credit-pricing.js";
import {parseGenerationReceipt} from "../src/aura-billing.mjs";
test("native V2 model receives only bounded geometry from an approved local desktop task",{skip:!process.env.PAASTACODE_V2_LIVE_TEST_BINARY,timeout:65000},async()=>{
const model="fixture-layout-model"; const selected={id:model,name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200};
const wire=[],width=719;
const fixture={viewport:{width,height:428},document:{width:802,height:907},horizontalOverflowPx:83,offscreenElements:[{tag:"div",width:800}],untrusted:"DO_NOT_RETURN_THIS"};
const upstream=createServer(async(req,res)=>{
 const deny=()=>{if(!res.headersSent)res.writeHead(400);res.end("{}");};
 try{
  if(req.method!=="POST"||req.url!=="/api/ai/v1/chat/completions"||wire.length>=2)return deny();
  const chunks=[];let n=0;for await(const x of req){n+=x.length;if(n>6500)return deny();chunks.push(x);}
  const p=JSON.parse(Buffer.concat(chunks).toString());if(p.model!==model||p.stream!==true||p.messages?.length>5||
     p.messages.some(m=>m.content!==null&&typeof m.content!=="string")||
     (p.tools??[]).some(t=>t.function?.name!=="paasta_scope_browser_layout"))return deny();
  const tool=p.messages.find(m=>m.role==="tool");
  if(tool){
   assert.deepEqual(JSON.parse(tool.content),{code:"browser-layout-ok",viewport:{width,height:428},document:{width:802,height:907},horizontalOverflowPx:83,sampledOffscreenElements:1});
  }

  const row={tool:!!tool,exposed:p.tools?.map(x=>x.function.name)??[]};wire.push(row);
  const event=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"synthetic-layout",object:"chat.completion.chunk",model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
  const call={index:0,id:"call_browser_layout_fixture",type:"function",function:{name:"paasta_scope_browser_layout",arguments:"{}"}};
  res.writeHead(200,{"content-type":"text/event-stream"});
  res.end((tool?event({role:"assistant",content:"Viewport width is "+width})+event({},"stop"):event({role:"assistant",tool_calls:[call]})+event({},"tool_calls"))+"data: [DONE]\n\n");

 }catch{deny();}
});
await new Promise(r=>upstream.listen(0,"127.0.0.1",r));
const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-browser-layout-live-"))),workspace=join(root,"project"),home=join(root,"state");
await mkdir(workspace);await mkdir(home);process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
const uid={id:"qa-layout-fixture",tenantId:"qa-layout-fixture",name:"QA only"},detail={account:uid,models:[selected],features:{},coding:{mode:"subscription",active:true},creditWeights:{}};
const account={origin:"http://127.0.0.1:"+upstream.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async context(){return detail},async identity(){return uid}};
const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
let app;
try{
 app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home}),daemon:true,deployment:{async state(){return {connected:false}}},auraCanary:false});
 await app.ensureReady();const api=async(path,body)=>{
  const r=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(55000)});
  return {status:r.status,data:await r.json()};
 };
 const id=(await api("sessions",{})).data.id;await api("desk/next");
 const accepted=await api("prompt",{id,text:"/browser-layout",model,workspaceTools:true});
 let task;for(let i=0;i<120&&!task?.id;i++){task=(await api("desk/next")).data;if(!task?.id)await new Promise(r=>setTimeout(r,200));}
 let approval,completed=false;
 if(task?.id){
  assert.equal(task.action,"layout");assert.equal(task.target,"");
  approval=(await api("desk/result",{id:task.id,check:true})).status;
  await api("desk/result",{id:task.id,result:fixture});
  for(let i=0;i<100;i++){
   const m=await api("messages?id="+id);
   if(m.data.some?.(x=>x.info?.role==="assistant"&&x.info.time?.completed&&x.parts?.some(p=>p.type==="text"&&p.text.includes(String(width))))){completed=true;break;}
   if(wire.some(x=>x.http>=400))break;
   await new Promise(r=>setTimeout(r,250));
  }
 }

 assert.equal(accepted.status,200);assert.equal(task?.action,"layout");assert.equal(approval,200);assert.equal(completed,true);
 assert.deepEqual(wire,[{tool:false,exposed:["paasta_scope_browser_layout"]},{tool:true,exposed:[]}]);
}finally{await app?.close();upstream.closeAllConnections();upstream.close();}

});

