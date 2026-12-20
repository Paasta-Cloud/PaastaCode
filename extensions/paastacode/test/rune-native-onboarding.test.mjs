import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRuneNativeOnboarding} from "../src/rune-native-onboarding.mjs";
const code="TEST-TEST";
const capability="fixture-session-capability-123456";
const absolute="https://console.paasta.cloud/cli/authorize?code="+code;
const loggedOut={connected:false,accountRevision:2};
const loggedIn={connected:true,accountRevision:3,account:{id:"private-owner",tenantId:"private-tenant"},configured:false,
 billingStatus:{mode:"subscription",active:true}};
async function setup(t,options={}){
 let state=options.initial||loggedOut, calls=[],opened=[],time=100,current=true,polls=0;
 const host=createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,"Bearer "+capability);
  let body,status=200;
  if(req.method==="GET"&&req.url==="/api/state")body=state;
  else if(req.method==="POST"){
   let raw=""; for await(const x of req)raw+=x;
   assert.equal(raw,"{}");assert.equal(req.headers["x-paastacode-account"],String(state.accountRevision));
   calls.push(req.url);
   if(req.url==="/api/login")body={url:options.url||absolute,code,private:"never use this"};
   else if(req.url==="/api/login/poll"){
    polls++;
    if(options.pending&&polls===1)body={pending:true};
    else{state=options.authenticated||loggedIn;body={pending:false};}
   }
   else if(req.url==="/api/connect"){
    state=options.after||{...state,accountRevision:state.accountRevision+1,configured:true};
    body={dailyLimitToman:900};
   }else throw Error("Unexpected route");
  }else throw Error("Unexpected method");
  res.writeHead(status,{"Content-Type":"application/json"}).end(JSON.stringify(body));
 });
 await new Promise(resolve=>host.listen(0,"127.0.0.1",resolve));
 const app={url:"http://127.0.0.1:"+host.address().port,capability};
 const props={app,clock:()=>time,isCurrent:()=>current,openAuthorization:async url=>{opened.push(url);return true;}};
 const broker=createRuneNativeOnboarding(props);
 t.after(()=>{broker.close();host.closeAllConnections();return new Promise(r=>host.close(r));});
 return {app,props,broker,calls,opened,advance:n=>time+=n,blur:()=>current=false,change:s=>state=s};
}
const yes={confirmed:true};
test("uses the established authenticated start, explicit system-browser click, poll and explicit connect only",async t=>{
 const x=await setup(t,{pending:true});const b=x.broker;
 assert.equal((await b.begin()).state,"confirmation-required");
 assert.equal((await b.poll()).state,"not-pending");
 assert.deepEqual(x.calls,[]);
 assert.deepEqual(await b.begin(yes),{state:"browser-approval-required",userCode:code});
 assert.equal((await b.begin(yes)).state,"already-started");
 assert.deepEqual(x.opened,[]);
 assert.equal((await b.openAuthorization()).state,"confirmation-required");
 assert.equal((await b.openAuthorization(yes)).state,"waiting");
 assert.equal((await b.openAuthorization(yes)).state,"not-pending-browser");
 assert.deepEqual(x.opened,[absolute]);
 assert.equal((await b.poll()).state,"waiting");assert.deepEqual(x.calls,["/api/login"]);
 x.advance(3500);assert.equal((await b.poll()).state,"waiting");
 x.advance(3500);assert.equal((await b.poll()).state,"subscription-enable-required");
 assert.equal((await b.poll()).state,"not-pending");
 assert.equal((await b.enableSubscription()).state,"confirmation-required");
 assert.equal((await b.enableSubscription(yes)).state,"subscription-configured");
 assert.equal((await b.enableSubscription(yes)).state,"already-attempted");
 assert.deepEqual(x.calls,["/api/login","/api/login/poll","/api/login/poll","/api/connect"]);
});
test("rejects foreign, altered or credential-bearing authorization without opening",async t=>{
 for(const url of [
  "https://console.paasta.cloud.invalid/cli/authorize?code="+code,
  "https://console.paasta.cloud/cli/authorize?code="+code+"&next=https://example.com",
  "https://name:secret@console.paasta.cloud/cli/authorize?code="+code,
  "https://console.paasta.cloud/cli/authorize?code=OTHER-OTHER",
  "http://console.paasta.cloud/cli/authorize?code="+code,
  "https://console.paasta.cloud/cli/authorize?code="+code+"#fragment",
 ]){
  const x=await setup(t,{url});
  assert.equal((await x.broker.begin(yes)).state,"authorization-url-denied");
  assert.equal((await x.broker.openAuthorization(yes)).state,"not-pending-browser");
  assert.deepEqual(x.opened,[]);x.broker.close();
 }
});
test("expiry, owner/revision changes or window close prevent later actions",async t=>{
 const x=await setup(t),b=x.broker;
 await b.begin(yes);await b.openAuthorization(yes);
 x.advance(301000);assert.equal((await b.poll()).state,"expired");
 assert.deepEqual(x.calls,["/api/login"]);
 const y=await setup(t);await y.broker.begin(yes);y.change(loggedIn);
 assert.equal((await y.broker.openAuthorization(yes)).state,"account-changed");
 assert.deepEqual(y.opened,[]);
 const z=await setup(t);await z.broker.begin(yes);z.blur();
 assert.equal((await z.broker.openAuthorization(yes)).state,"closed");
 assert.deepEqual(z.opened,[]);
});
test("enable is dedicated subscription-only and checks owner after operation",async t=>{
 const x=await setup(t,{initial:{...loggedIn,billingStatus:{mode:"payg",active:true}}});
 assert.equal((await x.broker.enableSubscription(yes)).state,"subscription-required");assert.deepEqual(x.calls,[]);
 const y=await setup(t,{initial:loggedIn,after:{...loggedIn,accountRevision:4,configured:true,
  account:{id:"different",tenantId:"private-tenant"}}});
 assert.equal((await y.broker.enableSubscription(yes)).state,"account-changed");
 assert.equal((await y.broker.enableSubscription(yes)).state,"already-attempted");assert.deepEqual(y.calls,["/api/connect"]);
});
test("a single native window flow per Paasta app and concurrent click are serialized",async t=>{
 const x=await setup(t);
 assert.throws(()=>createRuneNativeOnboarding(x.props),/already active/);
 const values=await Promise.all([x.broker.begin(yes),x.broker.begin(yes)]);
 assert.ok(values.some(r=>r.state==="busy"));assert.deepEqual(x.calls,["/api/login"]);
 x.broker.close();const second=createRuneNativeOnboarding(x.props);second.close();
});

