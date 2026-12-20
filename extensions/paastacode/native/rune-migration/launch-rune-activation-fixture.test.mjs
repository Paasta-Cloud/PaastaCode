import test from "node:test";
import assert from "node:assert/strict";
import {PassThrough} from "node:stream";
import {setTimeout as delay} from "node:timers/promises";
import {bindRuneNativePanelStdio} from "../../src/rune-native-panel-stdio.mjs";
import {createSyntheticActivationFixture,startSyntheticActivationBootstrap} from "./launch-rune-activation-fixture.mjs";

const prefix="PAASTA-RUNE-PANEL/1 ";
for(const [scenario,result] of [["verified","subscription-configured"],["refused","subscription-enable-failed"],["unknown","subscription-enable-unverified"]]){
 test(`private native activation fixture: ${scenario} remains explicit and single-shot`,async t=>{
  const fromChild=new PassThrough(),toChild=new PassThrough(),out=[];
  toChild.on("data",c=>out.push(JSON.parse(c.toString().slice(prefix.length))));
  const fixture=createSyntheticActivationFixture({approved:true,scenario,isCurrent:()=>true});
  const wire=bindRuneNativePanelStdio({fromChild,toChild,broker:fixture.broker,isCurrent:()=>true,
    readAccount:fixture.readAccount,readUsage:fixture.readUsage});
  t.after(()=>wire.close());
  const token=out.shift().token;
  let seq=0;
  async function send(command){
   fromChild.write(prefix+JSON.stringify({seq:++seq,token,command})+"\n");
   for(let i=0;i<50&&!out.length;i++)await delay(5);
   const answer=out.shift();assert.equal(answer?.seq,seq);return answer;
  }
  assert.equal((await send("snapshot")).state,"account-unavailable");
  assert.equal((await send("activation-status")).state,"account-not-ready");
  assert.equal((await send("enable-subscription")).state,"subscription-required");
  assert.equal(fixture.counts().attempts,0);
  assert.equal((await send("login")).state,"waiting");
  const poll=await send("poll");assert.equal(poll.state,"subscription-enable-required");
  assert.equal(poll.subscriptionOffer.sameAccountVerified,true);
  assert.ok(poll.subscriptionOffer.expiresAtMs>Date.now()&&poll.subscriptionOffer.expiresAtMs<Date.now()+45000);
  assert.equal((await send("activation-status")).subscriptionOffer.eligible,true);
  assert.deepEqual((await send("snapshot")).account,{name:"کاربر آزمایشی",balanceToman:null});
  assert.equal(fixture.counts().attempts,0);
  assert.equal((await send("enable-subscription")).state,result);
  assert.deepEqual(fixture.counts(),{loginStarts:1,browserMocks:1,attempts:1});
  assert.equal((await send("activation-status")).state,result);
  assert.equal((await send("enable-subscription")).state,"already-attempted");
  assert.equal(fixture.counts().attempts,1);
  assert.equal((await send("snapshot")).state,"account-ready","Sign-in must be retained for all three outcomes");
  assert.deepEqual(fixture.diagnostics(),{statusReads:3,accountReads:3,usageReads:0,verifiedUsageReads:0});
  const usage=await send("usage");
  if(scenario==="verified"){
   assert.equal(usage.usage.quota.burst.remaining,0);assert.equal(usage.usage.quota.week.remaining,80);
   assert.equal(usage.usage.quotaMeta.verifiedFiveHour,true);assert.equal(usage.usage.dispatchEnabled,false);
  }else{
   assert.equal(usage.state,"usage-unavailable");assert.equal(usage.usage,null);
  }
  assert.deepEqual(fixture.diagnostics(),{statusReads:3,accountReads:3,usageReads:1,verifiedUsageReads:scenario==="verified"?1:0});
  assert.equal((await send("cancel")).state,"closed");
 });
}
test("standalone fake boot cannot connect to account, prompt, wallet or any real API",async t=>{
 await assert.rejects(startSyntheticActivationBootstrap(),TypeError);
 const stage=await startSyntheticActivationBootstrap({approved:true});t.after(()=>stage.close());
 const auth={Authorization:"Basic "+Buffer.from("opencode:"+stage.nativeEnvironment().OPENCODE_SERVER_PASSWORD).toString("base64")};
 const request=(path,method="GET")=>fetch(stage.url+path,{method,headers:auth});
 assert.equal((await fetch(stage.url+"/api/info")).status,401);
 assert.equal((await request("/api/info")).status,200);
 assert.deepEqual(await request("/api/model").then(r=>r.json()),{data:[]});
 assert.deepEqual(await request("/api/project").then(r=>r.json()),[]);
 assert.ok(stage.nativeArgs().includes("--paasta-native-panel-ipc"));
 for(const path of ["/api/state","/api/account/overview","/api/paastacode/connection","/v1/models"])
  assert.equal((await request(path)).status,404);
 for(const path of ["/api/login","/api/login/poll","/api/connect","/api/prompt","/api/session","/api/wallet"])
  assert.equal((await request(path,"POST")).status,405);
});

