import test from "node:test";
import assert from "node:assert/strict";
import {createRuneSubscriptionChat,parseRuneSubscriptionPrompt} from "../src/rune-subscription-chat.mjs";
const url=new URL("http://127.0.0.1:7777/api/session/ses_Owned/prompt");
const modelID="z-ai/glm-5.3-flash";
const data=(id="msg_test_one",extra={})=>({id,text:"A deliberately plain synthetic hello.",delivery:"steer",metadata:{agent:"build",model:{providerID:"paasta",modelID}},...extra});
const send=(input=data(),extra={})=>({method:"POST",url,input,userSend:true,...extra});
const lease=(current=()=>true,extra={})=>({current,accountId:"account",tenantId:"tenant",revision:7,funding:"subscription",active:true,walletFallback:false,modelID,sessionID:"ses_Owned",...extra});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test("exact native composer shape; rejects files, secrets, special prompts, queue, provider overrides and wrong origins",()=>{
 assert.equal(parseRuneSubscriptionPrompt(send()).modelID,modelID);
 for(const changed of [
   {files:[]},{metadata:{...data().metadata,secrets:[]}},{text:"/test file"},
   {text:"invoke @mcp:another"},{text:"sk-"+"A".repeat(22)},{delivery:"queue"},
   {metadata:{model:{providerID:"openai",modelID}}},
   {metadata:{model:{providerID:"paasta",modelID,variant:"max"}}},
   {metadata:{agents: ["review"]}},{id:"bad"},{text:" ".repeat(20)},
 ]) assert.equal(parseRuneSubscriptionPrompt(send(data("msg_exact",changed))),null);
 for(const target of ["https://127.0.0.1:7777/api/session/ses_Owned/prompt","http://localhost:7777/api/session/ses_Owned/prompt","http://127.0.0.1:7777/api/session/ses_Owned/prompt?x=1"])
   assert.equal(parseRuneSubscriptionPrompt(send(data(),{url:new URL(target)})),null);
});
test("no call before an explicit send or with an inactive, stale, wrong-session or wallet lease",async()=>{
 let read=0,dispatch=0,row=lease(()=>true,{active:false});
 const chat=createRuneSubscriptionChat({approved:true,readLease:async()=>{read++;return row;},submitText:async()=>{dispatch++;},waitForSettlement:async()=>{}});
 assert.equal((await chat.send(send(data(),{userSend:false}))).status,403);
 assert.equal(read,0);
 for(const denied of [{active:false},{walletFallback:true},{funding:"payg"},{sessionID:"ses_Other"},{current:()=>false},{modelID:"another"}]){
   row=lease(()=>true,denied);
   assert.equal((await chat.send(send())).body._tag,"RuneChatSubscriptionUnavailable");
 }
 assert.equal(dispatch,0);
 chat.close();
});
test("one explicit subscription-only acceptance keeps next send locked until settlement; no repeated ID",async()=>{
 let settle;const requests=[];
 const chat=createRuneSubscriptionChat({approved:true,readLease:async()=>lease(),
   submitText:async request=>{requests.push(request);return {status:"accepted"};},
   waitForSettlement:async()=>new Promise(resolve=>settle=resolve)});
 assert.deepEqual(await chat.send(send()),{status:200,body:{data:{id:"msg_test_one"}}});
 assert.equal((await chat.send(send(data("msg_fresh")))).body._tag,"RuneChatBusy");
 assert.equal((await chat.send(send())).body._tag,"RuneChatNoReplay");
 assert.equal(requests.length,1);
 const x=requests[0];
 assert.equal(x.funding,"subscription");assert.equal(x.walletFallback,false);assert.equal(x.mode,"text-only");
 assert.equal(x.revision,7);assert.equal(x.current(),true);
 for(const option of ["tools","attachments","options","reasoningEffort","url","apiKey","command"])assert.equal(option in x,false);
 settle({settled:true});await flush();
 assert.equal((await chat.send(send(data("msg_fresh")))).status,200);
 await flush();settle({settled:true});await flush();chat.close();assert.equal(x.current(),false);
});
test("account change after admission leaks no acceptance and any unknown settlement locks the view",async()=>{
 let live=true;let dispatch=0;
 const chat=createRuneSubscriptionChat({approved:true,readLease:async()=>lease(()=>live),
  submitText:async request=>{assert.equal(request.current(),true);live=false;dispatch++;return {status:"accepted"};},
  waitForSettlement:async()=>({settled:false})});
 assert.equal((await chat.send(send())).body._tag,"RuneChatScopeChanged");
 await flush();
 assert.equal((await chat.send(send(data("msg_fresh")))).body._tag,"RuneChatUnavailable");
 assert.equal(dispatch,1);chat.close();
});
test("provider acceptance unknown never falls back, retries, or releases admission",async()=>{
 let calls=0;
 const chat=createRuneSubscriptionChat({approved:true,readLease:async()=>lease(),
   submitText:async()=>{calls++;throw Error("synthetic transport disconnected");},waitForSettlement:async()=>{assert.fail();}});
 assert.equal((await chat.send(send())).body._tag,"RuneChatAcceptanceUnverified");
 assert.equal((await chat.send(send(data("msg_retry")))).body._tag,"RuneChatUnavailable");
 assert.equal(calls,1);chat.close();
});
