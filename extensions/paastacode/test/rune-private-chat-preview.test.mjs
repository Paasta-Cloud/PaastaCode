import test from "node:test";
import assert from "node:assert/strict";
import {openCodeAdapter} from "../src/aura-runtime.mjs";
import {projectOpenCodeV2ReadOnlyTranscript} from "../src/opencode-v2-transcript.mjs";
import {bindRunePrivateTextPreview,createRuneNativeClickGate,projectRunePrivateTurn,runeClickDigest} from "../src/rune-private-chat-preview.mjs";
const sessionID="ses_Owned",modelID="z-ai/glm-5.3-flash",clientMessageID="msg_clicked",text="A synthetic request only.";
const ownedURL=new URL("http://127.0.0.1:7777/api/session/"+sessionID+"/prompt");
const input={id:clientMessageID,text,delivery:"steer",metadata:{agent:"build",model:{providerID:"paasta",modelID}}};
const user={info:{id:"msg_engine",sessionID,role:"user",time:{created:10}},parts:[{type:"text",text}]};
const assistant={info:{id:"msg_answer",sessionID,role:"assistant",parentID:user.info.id,modelID,finish:"stop",time:{created:11,completed:12}},parts:[{type:"text",text:"A synthetic response only."}]};
const nativeGrant={sessionID,messageID:clientMessageID,modelID,textDigest:runeClickDigest(text)};
const body={method:"POST",url:ownedURL,input};
test("native click accepts the exact message/model/text only once; expires and denies replays",()=>{
 let now=0;
 const gate=createRuneNativeClickGate({approved:true,clock:()=>now});
 assert.equal(gate.grant(nativeGrant),true);
 assert.equal(gate.consume({...nativeGrant,text,modelID:"other"}),false);
 assert.equal(gate.consume({...nativeGrant,text:"not approved text"}),false);
 assert.equal(gate.consume({...nativeGrant,text}),false);
 assert.equal(gate.grant(nativeGrant),true);
 now=8000;
 assert.equal(gate.consume({...nativeGrant,text}),false);
 assert.equal(gate.grant(nativeGrant),true);
 assert.equal(gate.consume({...nativeGrant,text}),true);
 assert.equal(gate.consume({...nativeGrant,text}),false);
 gate.close();assert.equal(gate.grant(nativeGrant),false);
});
test("safe terminal projection requires exact engine user, model, same-session parent and final text",()=>{
 const args={baseline:new Set(),sessionID,clientMessageID,text,modelID};
 const good=projectRunePrivateTurn({...args,transcript:[user,assistant]});
 assert.equal(good.text,assistant.parts[0].text);
 assert.equal(good.clientMessageID,clientMessageID);
 assert.equal(good.assistantMessageID,assistant.info.id);
 for(const wrong of [
  {...assistant,info:{...assistant.info,parentID:"msg_other"}},
  {...assistant,info:{...assistant.info,modelID:"other"}},
  {...assistant,info:{...assistant.info,modelID:undefined}},
  {...assistant,info:{...assistant.info,time:{created:11}}},
  ...[undefined,"length","tool-calls","content-filter","other"].map(finish=>({...assistant,info:{...assistant.info,finish}})),
  {...assistant,parts:[...assistant.parts,{type:"tool",text:"external tool result"}]},
  {...assistant,parts:[{type:"text",text:"paasta_"+"A".repeat(22)}]},
 ])assert.equal(projectRunePrivateTurn({...args,transcript:[user,wrong]}),null);
 assert.equal(projectRunePrivateTurn({...args,transcript:[user,assistant,user]}),null);
 assert.equal(projectRunePrivateTurn({...args,baseline:new Set(["msg_old"]),transcript:[user,assistant]}),null);
 const failed=projectRunePrivateTurn({...args,transcript:[user,{...assistant,info:{...assistant.info,error:{private:"never publish this"}}}]});
 assert.deepEqual(failed,{sessionID,clientMessageID,outcome:"failed",time:{created:11,completed:12}});
});
test("native compatibility transcript preserves stop but missing parent/model evidence stays unverified",()=>{
 const native=projectOpenCodeV2ReadOnlyTranscript([
  {id:user.info.id,sessionID,type:"user",time:{created:10},text},
  {id:assistant.info.id,sessionID,type:"assistant",time:{created:11,completed:12},model:{id:modelID,providerID:"paasta"},finish:"stop",
    content:[{type:"text",text:"A synthetic response only."}]}
 ],{sessionId:sessionID});
 assert.equal(native[1].info.finish,"stop");
 // Do not infer identity or linkage from row adjacency alone.
 assert.equal(projectRunePrivateTurn({transcript:native,baseline:new Set(),sessionID,clientMessageID,text,modelID}),null);
});
test("private click bridges one exact turn through actual legacy adapter and emits only validated terminal projection",async()=>{
 let history=[],calls=0,events=0,publish;
 const event=new Promise(resolve=>publish=resolve);
 const seen=[];
 const fakeRuntime={async call(...args){calls++;seen.push(args);history=[user,assistant];return null;}};
 const app=bindRunePrivateTextPreview({approved:true,
  readLease:async()=>({current:()=>true,accountId:"account",tenantId:"tenant",revision:9,funding:"subscription",active:true,walletFallback:false,modelID,sessionID}),
  engine:openCodeAdapter(fakeRuntime),readStatus:async()=>"idle",readHistory:async()=>history,
  onTerminal:value=>{events++;publish(value);},
 });
 assert.equal((await app.receive({...body,userSend:true})).status,403);
 assert.equal(calls,0);
 assert.equal(app.grantNativeClick(nativeGrant),true);
 assert.deepEqual(await app.receive(body),{status:200,body:{data:{id:clientMessageID}}});
 assert.equal((await app.receive(body)).status,403);
 const result=await event;
 assert.equal(result.outcome,"succeeded");assert.equal(result.text,"A synthetic response only.");
 assert.equal(calls,1);assert.equal(events,1);
 assert.deepEqual(seen,[["/session/"+sessionID+"/prompt_async",{method:"POST",body:{
  agent:"build",model:{providerID:"paasta",modelID},parts:[{type:"text",text}]
 }}]]);
 app.close();
});
test("unapproved before-close or a busy real session cannot send or produce events",async()=>{
 let calls=0;
 const app=bindRunePrivateTextPreview({approved:true,
  readLease:async()=>({current:()=>true,accountId:"account",tenantId:"tenant",revision:9,funding:"subscription",active:true,walletFallback:false,modelID,sessionID}),
  engine:openCodeAdapter({async call(){calls++;}}),readStatus:async()=>"busy",readHistory:async()=>[],
  onTerminal:()=>assert.fail("Unexpected projection"),
 });
 assert.equal(app.grantNativeClick(nativeGrant),true);
 assert.equal((await app.receive(body)).body._tag,"RuneChatNotDispatched");
 app.close();assert.equal(app.grantNativeClick(nativeGrant),false);assert.equal(calls,0);
});

test("completed but truncated answer never reaches native UI or re-opens dispatch admission",async()=>{
 let history=[],calls=0,events=0,clock=0;
 const fakeRuntime={async call(){calls++;history=[user,{...assistant,info:{...assistant.info,finish:"length"}}];return null;}};
 const app=bindRunePrivateTextPreview({approved:true,
  readLease:async()=>({current:()=>true,accountId:"account",tenantId:"tenant",revision:9,funding:"subscription",active:true,walletFallback:false,modelID,sessionID}),
  engine:openCodeAdapter(fakeRuntime),readStatus:async()=>"idle",readHistory:async()=>history,
  clock:()=>clock,sleep:async()=>{clock+=180_001;},onTerminal:()=>{events++;},
 });
 try{
  assert.equal(app.grantNativeClick(nativeGrant),true);
  assert.equal((await app.receive(body)).status,200,"Native prompt acceptance is not execution success");
  await new Promise(resolve=>setImmediate(resolve));
  const next="msg_next";
  assert.equal(app.grantNativeClick({...nativeGrant,messageID:next}),true);
  assert.equal((await app.receive({...body,input:{...input,id:next}})).body._tag,"RuneChatUnavailable");
  assert.equal(calls,1);assert.equal(events,0);
 }finally{app.close();}
});

