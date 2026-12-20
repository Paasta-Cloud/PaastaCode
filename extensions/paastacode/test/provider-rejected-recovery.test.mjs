import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {modelIssue,resumePromptText} from "../web/model-issue.js";

const failure=(status=400,code="provider_rejected",isRetryable=false)=>({name:"APIError",
 data:{statusCode:status,isRetryable,responseBody:JSON.stringify({error:{code,type:code,message:"provider detail"}})}});
test("only a definite curated provider rejection opens alternate-model recovery",()=>{
 assert.equal(modelIssue(failure()),"rejected");
 assert.equal(modelIssue(failure(409,"idempotency_conflict")),"duplicate-request");
 assert.equal(modelIssue(failure(400,"idempotency_conflict")),"duplicate-request");
 assert.equal(modelIssue(failure(503,"idempotency_conflict")),null);
 assert.equal(modelIssue({data:{statusCode:409,message:"idempotency_conflict"}}),null);
 for(const err of [failure(503),failure(400,"invalid_request_error"),failure(400,"provider_rejected",true),
  {data:{statusCode:400,message:"provider_rejected"}}, {data:{responseBody:"x".repeat(16001)}}])assert.equal(modelIssue(err),null);
});
test("existing completed tool results stay in the same conversation and only explicit alternate-model continuation dispatches",{timeout:30000},async()=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-rejected-provider-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
 const {startServer}=await import("../src/server.mjs");
 let app;const dispatched=[];let aborts=0;
 const rejectedModel="z-ai/glm-5.3-flash",alternate="fixture-alternate",id="ses_fixture";
 const session={id,title:"Test fixture",directory:workspace};
 const results=[{info:{id:"msg_original",role:"user"},parts:[{type:"text",text:"Original fixture task"}]},
   {info:{id:"msg_tools",role:"assistant",parentID:"msg_original",modelID:rejectedModel,finish:"tool-calls"},parts:[
     {type:"tool",tool:"read",callID:"fixture-call",state:{status:"completed",output:"fixture tool results"}}]},
   {info:{id:"msg_error",role:"assistant",parentID:"msg_original",modelID:rejectedModel,error:failure()},parts:[]}];
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},
   models:[rejectedModel,alternate].map(id=>({id,name:id,supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
   input_toman_per_million:100,output_toman_per_million:200})),features:{}};},
   async request(){throw Error("unexpected external request");}};
 const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
   if(path==="/session")return [session];
   if(path==="/session/status")return {};
   if(path==="/session/"+id)return session;
   if(path==="/session/"+id+"/message")return results;
   if(path==="/session/"+id+"/prompt_async"){dispatched.push(opts.body);return {};}
   if(path==="/session/"+id+"/abort"){aborts++;return {};}
   return [];
 }};
 try{
   app=await startServer({workspace,account,runtime,deployment:{state:async()=>({connected:false})},auraCanary:false});
   const call=async(path,{input,expected=200}={})=>{
     const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
       ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
     const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
   };
   await call("state");
   const history=await call("messages?id="+id);
   assert.equal(modelIssue(history.at(-1).info.error),"rejected");assert.equal(dispatched.length,0);
   const request={id,text:"Continue",restart:true,resumeProvider:true};
   await call("prompt",{input:{...request,model:rejectedModel},expected:400});
   results.at(-1).info.error=failure(503);
   await call("prompt",{input:{...request,model:alternate},expected:400});
   assert.equal(dispatched.length,0);
   results.at(-1).info.error=failure();
   await call("prompt",{input:{...request,model:alternate}});
   assert.equal(dispatched.length,1);assert.equal(aborts,0);
   assert.equal(dispatched[0].model.modelID,alternate);
   assert.equal(dispatched[0].parts[0].text,resumePromptText);
   assert.equal(results[1].parts[0].state.output,"fixture tool results");
 }finally{
   await app?.close();
   const full=await realpath(base);assert.equal(dirname(full),await realpath(tmpdir()));assert.match(basename(full),/^paasta-rejected-provider-/);
   await rm(full,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
});

