import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir,mkdtemp,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {cheapestTitleModel} from "../src/session-title.mjs";

const model=(id,input,output)=>({id,input_toman_per_million:input,output_toman_per_million:output,supported_parameters:["tools"]});
const economical=model("cheap-fixture",20,100),primary=model("paasta/deepseek-v4-flash",100,500);
test("title ranking uses verified short-request tariffs rather than main-model preference",()=>{
  assert.equal(cheapestTitleModel([primary,economical],{mode:"payg"}),economical.id);
  assert.equal(cheapestTitleModel([primary,economical],{mode:"subscription",active:true,weights:{[primary.id]:12}}),primary.id);
  assert.equal(cheapestTitleModel([primary,economical],{mode:"subscription",active:true,weights:{}}),null);
  assert.equal(cheapestTitleModel([primary,economical],{mode:"paused"}),null);
});
test("new chat publishes a cheap native title without changing its execution model",{timeout:55000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paastacode-title-engine-"))),workspace=join(root,"project");
 await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs");const seen=[];
 const relay=createServer(async(req,res)=>{
   try{
    let raw=""; for await(const part of req)raw+=part;
    const input=JSON.parse(raw);seen.push(input.model);
    const title=input.model===economical.id,content=title?"Short verified title":"Primary fixture answer";
    if(!input.stream){
      res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({id:"completion",choices:[{index:0,message:{role:"assistant",content},finish_reason:"stop"}],usage:{prompt_tokens:2,completion_tokens:2,total_tokens:4}}));return;
    }
    res.writeHead(200,{"content-type":"text/event-stream"});
    const send=(delta,finish_reason)=>res.write("data: "+JSON.stringify({id:"completion",object:"chat.completion.chunk",created:1,model:input.model,choices:[{index:0,delta,finish_reason}],usage:{prompt_tokens:2,completion_tokens:2,total_tokens:4}})+"\n\n");
    send({role:"assistant",content},null);send({},"stop");res.end("data: [DONE]\n\n");
   }catch{res.writeHead(400).end();}
 });
 await new Promise(resolve=>relay.listen(0,"127.0.0.1",resolve));
 const account={origin:"http://127.0.0.1:"+relay.address().port,credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"title-fixture",tenantId:"test"},coding:{mode:"payg"},models:[economical,primary],features:{}};}};
 let app;
 try{
  app=await startServer({workspace,account,auraCanary:false});
  const api=async(path,data)=>{
   const response=await fetch(app.url+"/api/"+path,{method:data?"POST":"GET",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
      ...(data?{body:JSON.stringify(data)}:{})});
   const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;
  };
  await api("state");
  const session=await api("sessions",{deferListing:true});
  assert(!(await api("sessions")).some(item=>item.id===session.id));
  await api("prompt",{id:session.id,model:primary.id,text:"Organize the synthetic test fixtures by component."});
  let listed;
  for(let i=0;i<80;i++){
    listed=(await api("sessions?fast=1")).find(item=>item.id===session.id);
    if(listed?.title==="Short verified title"&&seen.includes(primary.id))break;
    await new Promise(r=>setTimeout(r,150));
  }
  assert.equal(listed?.title,"Short verified title","native title calls observed: "+seen.join(", "));
  assert.equal(seen.filter(id=>id===economical.id).length,1);
  assert(seen.includes(primary.id));
 }finally{
  await app?.close();relay.closeAllConnections();await new Promise(r=>relay.close(r));
  assert.equal(dirname(root),base);assert.match(basename(root),/^paastacode-title-engine-/);
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});

