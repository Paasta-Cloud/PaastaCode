import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRuneSubscriptionRebind} from "../src/rune-subscription-rebind.mjs";

const guest={accountRevision:2,connected:false};
const identity={id:"private-owner",tenantId:"private-tenant"};
const linked={accountRevision:3,account:identity,connected:true,configured:false,codingGate:"connect",billingStatus:{mode:"subscription",active:true}};
const model={id:"provider/sub",name:"Subscription only",codingSubscription:true,input_modalities:["text"],
 input_modalities_source:"paasta-subscription",supported_parameters:["tools"]};
const working={...linked,accountRevision:4,configured:true,codingGate:null,models:[model]};
const overview={mode:"subscription",credits:{burst:{total:9,used:9,remaining:0,resetAt:"2030-01-01T04:30:00Z"},
  week:{total:99,used:9,remaining:90},period:{total:null,used:null}},current:{burstSeconds:18000},balanceToman:900000};
const ready={status:"subscription-ready",funding:"subscription",runeConnected:false,dispatchEnabled:false,walletFallback:false,
 models:[{id:model.id,inputModalities:["text"]},{id:"provider/not-in-eligible-legacy"}]};
async function harness(t){
 let current=true,state=guest,usage=overview,catalogue=ready,change=null;
 const calls=[],capability="fixture-private-capability-123456";
 const account={origin:"https://console.paasta.cloud",credentials:null};
 const host=createServer((req,res)=>{
  assert.equal(req.method,"GET");assert.equal(req.headers.authorization,"Bearer "+capability);
  calls.push(req.url);
  const route=req.url;
  if(route!=="/api/state")assert.equal(req.headers["x-paastacode-account"],String(state.accountRevision));
  const result={"/api/state":state,"/api/account/overview":usage,"/api/v2/rune/provider-readiness":catalogue}[route];
  if(!result)throw Error("bad route");
  if(change)change(route);
  res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(result));
 });
 await new Promise(resolve=>host.listen(0,"127.0.0.1",resolve));
 const app={url:"http://127.0.0.1:"+host.address().port,capability,runtime:{restricted:true}};
 const controller=createRuneSubscriptionRebind({app,account,scopeCurrent:()=>current});
 t.after(()=>{controller.close();host.closeAllConnections();return new Promise(r=>host.close(r));});
 return {controller,calls,app,account,blur:()=>current=false,transition:(s,c)=>{state=s;account.credentials=c;},
  usage:v=>{usage=v;},catalogue:v=>{catalogue=v;},interleave:fn=>{change=fn;}};
}
const token="fixture-private-console",aiKey="fixture-private-inference";
async function exercise(x){
 const r=x.controller;
 assert.equal((await r.prepareLogin({confirmed:true})).state,"guest-bound");
 x.transition(linked,{token});
 assert.equal((await r.observeLogin({state:"subscription-enable-required"})).state,"subscription-enable-required");
 x.transition(working,{token,aiKey});
 assert.equal((await r.observeEnable({state:"subscription-configured"})).state,"subscription-active");
 return r;
}
test("guest→trusted login→trusted activation replaces only same-scope read-only binding, preserves 0 and unknown",async t=>{
 const x=await harness(t),r=x.controller;
 assert.equal((await r.prepareLogin()).state,"not-authorized");assert.deepEqual(x.calls,[]);
 assert.equal((await r.observeLogin({state:"waiting"})).state,"not-authenticated");
 assert.equal((await r.observeEnable({state:"subscription-configured"})).state,"not-authenticated");
 await exercise(x);
 let current;
 const result=await r.commitReadBinding({replace:lease=>{
  assert.deepEqual(lease.modelIds,[model.id]);assert.equal(lease.dispatchEnabled,false);
  current=lease.verifyCurrent;return current();
 }});
 assert.equal(result.state,"read-binding-replaced");
 assert.equal(result.usage.quota.burst.remaining,0);
 assert.equal(result.usage.quota.week.remaining,90);
 assert.equal(result.usage.quota.period,null);
 assert.deepEqual(result.usage.quotaMeta,{burstSeconds:18000,verifiedFiveHour:true});
 assert.equal(result.usage.modelCount,1);
 assert.doesNotMatch(JSON.stringify(result),/walletBalance|900000|private-owner|private-tenant|fixture-private/);
 assert.equal((await r.commitReadBinding({replace:()=>{throw Error("must not replace again");}})).state,"not-authenticated");
 x.account.credentials.aiKey="fixture-different-generation";
 assert.equal(current(),false);
 assert.equal((await r.usage()).state,"account-changed");
});
test("no binding on cross-owner activation or if account service switched funding mode",async t=>{
 const x=await harness(t),r=x.controller;
 await r.prepareLogin({confirmed:true});
 x.transition(linked,{token});
 await r.observeLogin({state:"subscription-enable-required"});
 x.transition({...working,account:{id:"other",tenantId:identity.tenantId}},{token,aiKey});
 assert.equal((await r.observeEnable({state:"subscription-configured"})).state,"account-changed");
 assert.equal((await r.commitReadBinding({replace:()=>{throw Error("should not rebind");}})).state,"closed");
 const y=await harness(t);await exercise(y);
 y.transition({...working,billingStatus:{mode:"payg",active:true}},{token,aiKey});
 assert.equal((await y.controller.usage()).state,"account-changed");
});
test("unknown quota stays unset; non-5h burst is not relabeled; scope change during read suppresses output",async t=>{
 const x=await harness(t);await exercise(x);
 x.usage({...overview,current:{burstSeconds:7200},credits:{}});
 const first=await x.controller.usage();
 assert.equal(first.quota.week,null);assert.equal(first.quota.burst,null);
 assert.deepEqual(first.quotaMeta,{burstSeconds:7200,verifiedFiveHour:false});
 x.interleave(route=>{if(route==="/api/account/overview")x.account.credentials.aiKey="different";});
 const lost=await x.controller.usage();
 assert.equal(lost.state,"account-changed");assert.equal(lost.quota.week,null);assert.equal(lost.modelCount,null);
});
test("unverified catalogue cannot rebind or make a fallback even if legacy usage is known",async t=>{
 const x=await harness(t);await exercise(x);
 x.catalogue({...ready,walletFallback:true});
 const res=await x.controller.commitReadBinding({replace:()=>{throw Error("no fallback");}});
 assert.equal(res.state,"subscription-preview-unavailable");assert.equal(res.quota.week.remaining,90);
});

