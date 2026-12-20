import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {basename,dirname,isAbsolute} from "node:path";
import {lstatSync,realpathSync} from "node:fs";
import {openCodeAdapter} from "../src/aura-runtime.mjs";
import {bindRunePrivateTextPreview,runeClickDigest} from "../src/rune-private-chat-preview.mjs";

const path=process.env.PAASTA_RUNE_CONSENT_FIXTURE;
function invoke(mode){
 assert.equal(process.platform,"win32");
 assert(isAbsolute(path)&&basename(path)==="paasta-native-consent-fixture.exe");
 assert.match(basename(dirname(path)),/^paasta-native-consent-fixture-[a-f0-9]{32}$/);
 assert.equal(realpathSync(path),path);assert(lstatSync(path).isFile());
 const run=spawnSync(path,[mode],{encoding:"utf8",maxBuffer:8192,timeout:3000,windowsHide:true});
 assert.equal(run.error,undefined);
 return run;
}
const text="سلام\nWindows offline fixture";
const sessionID="ses_OfflineFixture",messageID="msg_native_fixture",modelID="z-ai/glm-5.3-flash";
const expected={sessionID,messageID,modelID,textDigest:runeClickDigest(text)};
const body={method:"POST",
 url:new URL("http://127.0.0.1:7777/api/session/"+sessionID+"/prompt"),
 input:{id:messageID,text,delivery:"steer",metadata:{agent:"build",model:{providerID:"paasta",modelID}}},
};
const user={info:{id:"msg_fixture_engine",sessionID,role:"user",time:{created:10}},parts:[{type:"text",text}]};
const assistant={info:{id:"msg_fixture_answer",sessionID,role:"assistant",parentID:user.info.id,modelID,finish:"stop",time:{created:11,completed:12}},
 parts:[{type:"text",text:"A generated fixture response, not an actual provider."}]};
const lease=current=>({current,accountId:"synthetic-account",tenantId:"synthetic-tenant",revision:17,funding:"subscription",active:true,walletFallback:false,modelID,sessionID});
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test("Windows Rust gate emits only the exact synthetic UTF-8 native consent, and refuses non-user inputs and stale or wallet scopes",{skip:!path},()=>{
 const run=invoke("direct");
 assert.equal(run.status,0);
 assert.deepEqual(JSON.parse(run.stdout),expected);
 for(const mode of ["stale","expired","wallet","unknown","queue","outbox","deferred","programmatic"]){
   const bad=invoke(mode);assert.equal(bad.status,3,mode);assert.equal(bad.stdout,"",mode);
 }
});
test("Rust-issued native grant drives one same-scope plain mocked turn through actual Node path; role/parent/model boundaries survive settlement",{skip:!path},async()=>{
 const grant=JSON.parse(invoke("direct").stdout);
 assert.deepEqual(grant,expected);
 let history=[],calls=0,updates=0;
 let published,emit;const result=new Promise(resolve=>emit=resolve);
 const seen=[];
 const bridge=bindRunePrivateTextPreview({approved:true,readLease:async()=>lease(()=>true),
   engine:openCodeAdapter({async call(...args){calls++;seen.push(args);history=[user,assistant];}}),
   readStatus:async()=>"idle",readHistory:async()=>history,
   onTerminal:async view=>{updates++;published=view;emit(view);}});
 try {
  assert.equal((await bridge.receive({...body,userSend:true})).status,403);
  assert(bridge.grantNativeClick(grant));
  assert.deepEqual(await bridge.receive(body),{status:200,body:{data:{id:messageID}}});
  assert.equal((await bridge.receive(body)).status,403);
  await result;
  assert.equal(updates,1);
  assert.deepEqual(published,{sessionID,clientMessageID:messageID,assistantMessageID:assistant.info.id,outcome:"succeeded",
    time:assistant.info.time,text:assistant.parts[0].text});
  assert.equal(calls,1);
  assert.deepEqual(seen,[["/session/"+sessionID+"/prompt_async",{method:"POST",body:{
    agent:"build",model:{providerID:"paasta",modelID},parts:[{type:"text",text}]}}]]);
 } finally { bridge.close(); }
});
test("revoked while the mocked response is in flight: no answer crosses account scope and no resend",{skip:!path},async()=>{
 const grant=JSON.parse(invoke("direct").stdout);
 let live=true,calls=0,updates=0,read=0,settle,started;
 const pendingRead=new Promise(resolve=>settle=resolve);
 const pendingStarted=new Promise(resolve=>started=resolve);
 const bridge=bindRunePrivateTextPreview({approved:true,readLease:async()=>lease(()=>live),
  engine:openCodeAdapter({async call(){calls++;}}),readStatus:async()=>"idle",
  readHistory:async()=>{if(++read===1)return [];started();return pendingRead;},
  onTerminal:async()=>{updates++;},
 });
 try{
   assert(bridge.grantNativeClick(grant));
   assert.equal((await bridge.receive(body)).status,200);
   await pendingStarted;
   live=false;
   settle([user,assistant]);
   await flush();await flush();
   assert.equal(updates,0);
   assert.equal(calls,1);
   // A second claimed native click cannot replay the accepted request.
   assert(bridge.grantNativeClick(grant));
   const replay=await bridge.receive(body);
   assert.equal(replay.status,409);
   assert.equal(calls,1);
 }finally{bridge.close();}
});
test("tampered text after real Rust fixture grant is rejected before mocked dispatch",{skip:!path},async()=>{
 let calls=0;
 const bridge=bindRunePrivateTextPreview({approved:true,readLease:async()=>lease(()=>true),
   engine:openCodeAdapter({async call(){calls++;}}),readStatus:async()=>"idle",readHistory:async()=>[],
   onTerminal:async()=>assert.fail("Unexpected projection")});
 try {
  assert(bridge.grantNativeClick(JSON.parse(invoke("direct").stdout)));
  assert.equal((await bridge.receive({...body,input:{...body.input,text:text+"!"}})).status,403);
  assert.equal((await bridge.receive(body)).status,403);
  assert.equal(calls,0);
 }finally{bridge.close();}
});
