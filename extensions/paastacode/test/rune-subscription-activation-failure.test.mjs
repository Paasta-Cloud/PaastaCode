import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {PassThrough} from "node:stream";
import {setImmediate as flush} from "node:timers/promises";
import {createRuneNativeOnboarding} from "../src/rune-native-onboarding.mjs";
import {bindRuneNativePanelStdio} from "../src/rune-native-panel-stdio.mjs";

const prefix="PAASTA-RUNE-PANEL/1 ";
const cap="synthetic-native-account-capability-123456";
const scope={connected:true,configured:false,accountRevision:6,account:{id:"synthetic-A",tenantId:"synthetic-T"},billingStatus:{mode:"subscription",active:true}};
const confirm={confirmed:true};

async function mock(t,{connectStatus=503,dropAck=false,commitBeforeLoss=false,stateSequence=[],unavailableStateReads=0}={}){
 let state=structuredClone(scope),postCount=0,reads=0;
 const calls=[];
 const server=createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,"Bearer "+cap);
  calls.push(req.method+" "+req.url);
  if(req.method==="GET"&&req.url==="/api/state"){
   if(reads++<unavailableStateReads)return res.writeHead(503,{"Content-Type":"application/json"}).end("{}");
   const value=stateSequence[reads-1]??state;
   return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(value));
  }
  assert.equal(req.method,"POST");assert.equal(req.url,"/api/connect");
  assert.equal(req.headers["x-paastacode-account"],String(scope.accountRevision));
  let raw="";for await(const s of req)raw+=s;assert.equal(raw,"{}");postCount++;
  if(commitBeforeLoss)state={...state,accountRevision:state.accountRevision+1,configured:true};
  if(dropAck){res.destroy();return;} // Fault only after authenticated activation POST has been received.
  return res.writeHead(connectStatus,{"Content-Type":"application/json"}).end(JSON.stringify({message:"never exposed raw"}));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const broker=createRuneNativeOnboarding({app:{url:"http://127.0.0.1:"+server.address().port,capability:cap},
  isCurrent:()=>true,openAuthorization:async()=>{throw Error("No browser expected");}});
 t.after(()=>{broker.close();server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 return {broker,calls,get writes(){return postCount;},set:value=>{state=value;}};
}
test("a fresh activation offer requires both exact matched owner/tenant/revision reads and active subscription",async t=>{
 const x=await mock(t);
 const inspected=await x.broker.readActivationStatus();
 assert.equal(inspected.state,"subscription-enable-required");
 assert.deepEqual(Object.keys(inspected.subscriptionOffer),["eligible","sameAccountVerified","expiresAtMs"]);
 assert.equal(inspected.subscriptionOffer.sameAccountVerified,true);
 assert.ok(inspected.subscriptionOffer.expiresAtMs>Date.now()&&inspected.subscriptionOffer.expiresAtMs-Date.now()<=45_000);
 assert.equal(x.writes,0);
 for(const variant of [
  {...scope,account:{...scope.account,id:"synthetic-other"}},
  {...scope,account:{...scope.account,tenantId:"synthetic-cross"}},
  {...scope,accountRevision:7},
  {...scope,billingStatus:{mode:"payg",active:true}},
 ]){
  const y=await mock(t,{stateSequence:[scope,variant]});
  const result=await y.broker.readActivationStatus();
  assert.equal(result.state,"account-changed");assert.equal(result.subscriptionOffer,undefined);
  assert.equal((await y.broker.enableSubscription(confirm)).state,"account-not-ready");
  assert.equal(y.writes,0);
 }
 const payg=await mock(t);
 payg.set({...scope,billingStatus:{mode:"payg",active:true}});
 assert.equal((await payg.broker.readActivationStatus()).state,"subscription-required");assert.equal(payg.writes,0);
});
test("explicit denial and temporary activation error preserve authenticated state, issue no fallback and never replay",async t=>{
 for(const [http,kind] of [[403,"subscription-enable-failed"],[503,"subscription-enable-unverified"]]){
  const x=await mock(t,{connectStatus:http});
  assert.equal((await x.broker.enableSubscription({})).state,"confirmation-required");
  assert.equal(x.writes,0);
  assert.equal((await x.broker.enableSubscription(confirm)).state,kind);
  assert.equal((await x.broker.readActivationStatus()).state,"subscription-enable-unverified");
  assert.equal((await x.broker.enableSubscription(confirm)).state,"already-attempted");
  assert.equal(x.writes,1);
  assert.ok(x.calls.every(path=>["GET /api/state","POST /api/connect"].includes(path)));
 }
});
test("lost acknowledgement reconciles configured state read-only only if same generation",async t=>{
 const x=await mock(t,{dropAck:true,commitBeforeLoss:true});
 assert.equal((await x.broker.enableSubscription(confirm)).state,"subscription-enable-unverified");
 const verified=await x.broker.readActivationStatus();
 assert.deepEqual(verified,{state:"subscription-configured"});
 assert.equal((await x.broker.enableSubscription(confirm)).state,"already-attempted");
 assert.equal(x.writes,1);
 const y=await mock(t,{dropAck:true,commitBeforeLoss:false});
 assert.equal((await y.broker.enableSubscription(confirm)).state,"subscription-enable-unverified");
 y.set({...scope,accountRevision:7,configured:true,account:{...scope.account,tenantId:"cross"}});
 assert.deepEqual(await y.broker.readActivationStatus(),{state:"account-changed"});
 assert.equal(y.writes,1);
});
test("preflight unavailability is not an ambiguous activation and issues no POST",async t=>{
 const x=await mock(t,{unavailableStateReads:1});
 assert.deepEqual(await x.broker.enableSubscription(confirm),{state:"subscription-enable-status-unavailable"});
 assert.equal(x.writes,0);
 assert.equal((await x.broker.readActivationStatus()).state,"subscription-enable-required");
 assert.deepEqual(x.calls,["GET /api/state","GET /api/state","GET /api/state"]);
 assert.equal(x.writes,0);
});
test("private UI packet only projects fresh eligible proof and passes unknown/failure states distinctly",async()=>{
 const fromChild=new PassThrough(),toChild=new PassThrough(),rows=[];
 toChild.on("data",c=>rows.push(JSON.parse(c.toString().slice(prefix.length))));
 let proof={eligible:true,sameAccountVerified:true,expiresAtMs:Date.now()+30_000,privateToken:"hidden"};
 const broker={begin(){},openAuthorization(){},poll(){return{state:"subscription-enable-unverified",secret:"hidden"};},
  enableSubscription(){},close(){},readActivationStatus(){return {state:"subscription-enable-required",subscriptionOffer:proof};}};
 const controller=bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent:()=>true,readAccount:async()=>null});
 const token=rows.shift().token;
 try{
  const request=async(seq,command)=>{
   fromChild.write(prefix+JSON.stringify({seq,token,command})+"\n");await flush();return rows.shift();
  };
  assert.deepEqual(await request(1,"activation-status"),{seq:1,state:"subscription-enable-required",
   subscriptionOffer:{eligible:true,sameAccountVerified:true,expiresAtMs:proof.expiresAtMs}});
  proof={...proof,expiresAtMs:Date.now()-1};
  assert.equal((await request(2,"activation-status")).subscriptionOffer,undefined);
  assert.deepEqual(await request(3,"poll"),{seq:3,state:"subscription-enable-unverified"});
 }finally{controller.close();}
});

