import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const root=await mkdtemp(join(tmpdir(),"paasta-reasoning-"));
process.env.PAASTACODE_HOME=join(root,"fixture-state");
const {startServer}=await import("../src/server.mjs");
const profiles=[
 {id:"exact",supported_endpoints:["responses"],supported_parameters:["tools","reasoning_effort"],reasoning_efforts:["low","high","bogus"]},
 {id:"live-compatible",supported_parameters:["tools","reasoning","include_reasoning","reasoning_effort"]},
 {id:"explicit-chat",supported_parameters:["tools","reasoning_effort"],reasoning_efforts:["low","high","max"]},
 {id:"reasoning-only",supported_parameters:["tools","reasoning"],reasoning_efforts:["low","high"]}
].map(m=>({...m,input_toman_per_million:1,output_toman_per_million:1}));
test("installed engine sends exact Paasta reasoning effort without restoring retired task caps",{timeout:85000},async()=>{
 const workspace=join(root,"project");await mkdir(workspace);let app;
 const captured=[];
 const provider=createServer(async(req,res)=>{
   let raw="";for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw);
   if(req.url.endsWith("/responses")){
     if(body.stream)captured.push({path:req.url,body,task:req.headers["x-paasta-task-id"],limit:req.headers["x-paasta-task-budget"]});
     const item={id:"msg_fixture",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"Verified synthetic response.",annotations:[]}]};
     const snapshot={id:"resp_fixture",object:"response",created_at:1,status:"completed",model:body.model,output:[item],usage:{input_tokens:1,input_tokens_details:{cached_tokens:0},output_tokens:1,output_tokens_details:{reasoning_tokens:0},total_tokens:2}};
     if(!body.stream){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(snapshot));return;}
     res.writeHead(200,{"content-type":"text/event-stream"});
     const events=[
       {type:"response.created",response:{...snapshot,status:"in_progress",output:[]}},
       {type:"response.output_item.added",output_index:0,item:{...item,status:"in_progress",content:[]}},
       {type:"response.output_text.delta",output_index:0,content_index:0,item_id:item.id,delta:"Verified synthetic response."},
       {type:"response.output_item.done",output_index:0,item},
       {type:"response.completed",response:snapshot},
     ];
     for(const event of events)res.write("data: "+JSON.stringify(event)+"\n\n");
     res.end("data: [DONE]\n\n");return;
   }
   if(!body.stream){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({choices:[{message:{role:"assistant",content:"fixture"},finish_reason:"stop"}]}));return;}
   captured.push({path:req.url,body,task:req.headers["x-paasta-task-id"],limit:req.headers["x-paasta-task-budget"]});
   res.writeHead(200,{"content-type":"text/event-stream"});
   for(const [delta,finish_reason] of [[{role:"assistant",content:"Verified synthetic response."},null],[{},"stop"]]){
     res.write("data: "+JSON.stringify({id:"alfa",object:"chat.completion.chunk",created:1,model:body.model,choices:[{index:0,delta,finish_reason}]})+"\n\n");
   }
   res.end("data: [DONE]\n\n");
 });
 await new Promise(r=>provider.listen(0,"127.0.0.1",r));
 try{
   app=await startServer({workspace,account:{origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
     async context(){return {account:{id:"local",tenantId:"test"},features:{taskBudgets:true},models:profiles};},
     async request(){return {};}
   },deployment:{state:async()=>({connected:false})}});
   const req=async(path,input,ok=true)=>{
     const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},...(input?{method:"POST",body:JSON.stringify(input)}:{})});
     const data=await response.json();assert.equal(response.ok,ok,JSON.stringify(data));return data;
   };
   const state=await req("state");
   assert.deepEqual(state.models.find(m=>m.id==="exact").reasoningEfforts,["low","high"]);
   assert.deepEqual(state.models.find(m=>m.id==="live-compatible").reasoningEfforts,["low","medium","high"]);
   assert.deepEqual(state.models.find(m=>m.id==="explicit-chat").reasoningEfforts,["low","high","max"]);
   assert.deepEqual(state.models.find(m=>m.id==="reasoning-only").reasoningEfforts,[]);
   const {id}=await req("sessions",{});
   const base={id,text:"Benign local fixture",model:"exact"};
   await req("prompt",{...base,reasoningEffort:"medium"},false);
   await req("prompt",{...base,model:"reasoning-only",reasoningEffort:"high"},false);
   await req("prompt",{...base,model:"explicit-chat",reasoningEffort:"medium"},false);
   await req("prompt",{...base,model:"live-compatible",reasoningEffort:"xhigh"},false);
   await req("prompt",{...base,reasoningEffort:"high",phase:"plan",autoExecute:true,executionModel:"exact",executionReasoningEffort:"medium"},false);
   assert.equal(captured.length,0);
   async function turn(input){
     await req("prompt",{...base,budgetToman:50000,...input});
     for(let i=0;i<160;i++){
       const list=await req("messages?id="+id);
       if(list.at(-1)?.info.time?.completed&&!(await req("status"))[id])return;
       await new Promise(r=>setTimeout(r,150));
     }
     throw Error("Engine did not finish turn");
   }
   await turn({reasoningEffort:"high"});
   await turn({text:"Default turn after selected reasoning"});
   await turn({text:"Manual plan",phase:"plan",reasoningEffort:"low"});
   await turn({model:"live-compatible",text:"Live catalogue shape",reasoningEffort:"medium"});
   await turn({model:"live-compatible",text:"Default turn after Chat effort"});
   assert.deepEqual(captured.map(item=>[item.path.split("/").at(-1),item.body.reasoning?.effort,item.body.reasoning_effort]),[
     ["responses","high",undefined],["completions",undefined,undefined],["responses","low",undefined],["completions",undefined,"medium"],["completions",undefined,undefined]]);
   assert.deepEqual(captured.map(item=>item.body.model),["exact","exact","exact","live-compatible","live-compatible"]);
   assert.ok(captured.filter(item=>item.path.endsWith("/responses")).every(item=>item.body.store===false));
   // The old client still supplies budgetToman above. The provider account
   // is authoritative, so normal prompts must not forward those stale caps.
   assert.ok(captured.every(item=>item.task===undefined&&item.limit===undefined));
   await req("prompt",{...base,text:"Automatic plan and build",budgetToman:50000,phase:"plan",autoExecute:true,
     executionModel:"live-compatible",reasoningEffort:"high",executionReasoningEffort:"medium"});
   for(let i=0;i<160&&captured.length<7;i++)await new Promise(r=>setTimeout(r,150));
   const [planner,executor]=captured.slice(5);
   assert.equal(planner?.body.reasoning?.effort,"high");
   assert.equal(executor?.body.reasoning_effort,"medium");
   assert.equal(executor.body.model,"live-compatible");
   assert.equal(planner.task,undefined);
   assert.equal(executor.task,undefined);
   assert.equal(planner.limit,undefined);
   assert.equal(executor.limit,undefined);
   await turn({model:"explicit-chat",text:"Explicit upper limit",reasoningEffort:"max"});
   assert.equal(captured.at(-1).body.reasoning_effort,"max");
   assert.equal(captured.at(-1).body.model,"explicit-chat");
 }finally{
   await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
   await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});
