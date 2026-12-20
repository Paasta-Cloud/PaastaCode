import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readRuneSubscriptionStatus} from "../src/rune-subscription-status.mjs";
const capability="fixture-session-capability-123456";
const seen=new WeakMap();
const state={connected:true,configured:true,codingGate:null,accountRevision:2,account:{id:"private-account",tenantId:"private-tenant",email:"private"},
 billingStatus:{mode:"subscription",active:true,quota:99},models:[{id:"unverified-model"}]};
const ready={status:"subscription-ready",funding:"subscription",runeConnected:false,dispatchEnabled:false,walletFallback:false,
 models:[{id:"provider/a"},{id:"provider/b"}]};
async function fake(t,{initial=state,final=initial,staged=ready,stagedStatus=200}={}){
 let stateReads=0; const paths=[];
 const host=createServer((req,res)=>{
  assert.equal(req.method,"GET");
  paths.push(req.url);
  let body,status=200;
  if(req.headers.authorization!=="Bearer "+capability){status=401;body={};}
  else if(req.url==="/api/state"){body=stateReads++===0?initial:final;}
  else if(req.url==="/api/v2/rune/provider-readiness"){
   assert.equal(req.headers["x-paastacode-account"],String(initial.accountRevision));
   body=staged;status=stagedStatus;
  }else throw Error("Unexpected route");
  res.writeHead(status,{"Content-Type":"application/json"}).end(JSON.stringify(body));
 });
 await new Promise(resolve=>host.listen(0,"127.0.0.1",resolve));
 t.after(()=>{host.closeAllConnections();return new Promise(r=>host.close(r));});
 const app={url:"http://127.0.0.1:"+host.address().port,capability};
 seen.set(app,paths);return app;
}
const call=app=>readRuneSubscriptionStatus({app,approved:true});
test("reads authenticated Paasta legacy status, projects no identity/model/price data",async t=>{
 const app=await fake(t);
 const result=await call(app);
 assert.deepEqual(result,{status:"subscription-active",catalogue:"verified",verifiedModelCount:2,runeConnected:false});
 assert.doesNotMatch(JSON.stringify(result),/private|provider|quota/);
 assert.deepEqual(seen.get(app),["/api/state","/api/v2/rune/provider-readiness","/api/state"]);
});
test("unmodified legacy API remains valid but its catalogue is not reported verified",async t=>{
 const app=await fake(t,{stagedStatus:404});
 assert.deepEqual(await call(app),{status:"subscription-active",catalogue:"unverified",verifiedModelCount:null,runeConnected:false});
});
test("no subscription on payg and no reads on unapproved, sign-in or invalid origin",async t=>{
 const app=await fake(t,{initial:{...state,billingStatus:{mode:"payg",active:true}}});
 assert.equal((await readRuneSubscriptionStatus({app})).status,"not-authorized");
 assert.deepEqual(seen.get(app),[]);
 assert.equal((await call({...app,url:"http://127.0.0.1.invalid:47"})).status,"service-unavailable");
 assert.equal((await call({...app,capability:"wrong-abcdefghijklmnopqrst"})).status,"not-authorized");
 assert.equal((await call(app)).status,"subscription-inactive");
 assert.equal((await call(await fake(t,{initial:{...state,connected:false,account:undefined}}))).status,"sign-in-required");
 assert.equal((await call(await fake(t,{initial:{...state,configured:false,codingGate:"connect"}}))).status,"setup-required");
});
test("revision, wallet, and duplicate catalogue status fail closed",async t=>{
 assert.equal((await call(await fake(t,{final:{...state,accountRevision:3}}))).status,"account-changed");
 assert.equal((await call(await fake(t,{stagedStatus:409}))).status,"account-changed");
 for(const changes of [{walletFallback:true},{models:[{id:"same"},{id:"same"}]}]){
  assert.equal((await call(await fake(t,{staged:{...ready,...changes}}))).catalogue,"unverified");
 }
});

