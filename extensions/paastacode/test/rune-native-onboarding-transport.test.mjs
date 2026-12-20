import test from "node:test";
import assert from "node:assert/strict";
import {startRuneNativeOnboardingTransport} from "../src/rune-native-onboarding-transport.mjs";
const confirm={confirmed:true};
async function setup(t,overrides={}){
 let time=100,current=true;
 const calls=[];
 const broker={
  async begin(input){calls.push(["begin",input]);return {state:"browser-approval-required",userCode:"TEST-CODE",url:"should not escape"};},
  async openAuthorization(input){calls.push(["open",input]);return {state:"waiting",pollAfterMs:3500,url:"should not escape"};},
  async poll(){calls.push(["poll"]);return {state:"subscription-enable-required",token:"private"};},
  async enableSubscription(input){calls.push(["enable",input]);return{state:"subscription-configured",key:"private"};},
  close(){calls.push(["close"]);},...overrides,
 };
 const transport=await startRuneNativeOnboardingTransport({broker,isCurrent:()=>current,clock:()=>time});
 t.after(()=>transport.close());
 const auth={Authorization:transport.nativeAuthorization(),"Content-Type":"application/json"};
 const call=(path,body={},headers=auth,method="POST")=>fetch(transport.url+path,{method,headers,
  ...(method==="POST"?{body:typeof body==="string"?body:JSON.stringify(body)}:{})});
 return {transport,call,auth,calls,advance:x=>time+=x,blur:()=>current=false};
}
test("a deliberate login button opens official browser through broker once; activation is separate",async t=>{
 const x=await setup(t);
 assert.equal((await x.call("/login",{grant:"X".repeat(43)})).status,403);
 assert.deepEqual(x.calls,[]);
 const grant=x.transport.authorizeClick("login");
 assert.equal((await x.call("/enable-subscription",{grant})).status,403);
 assert.deepEqual(await x.call("/login",{grant}).then(r=>r.json()),{state:"waiting",pollAfterMs:3500});
 assert.deepEqual(x.calls,[["begin",confirm],["open",confirm]]);
 assert.equal((await x.call("/login",{grant})).status,403);
 assert.deepEqual(await x.call("/poll").then(r=>r.json()),{state:"subscription-enable-required"});
 assert.equal((await x.call("/enable-subscription",{grant})).status,403);
 const activate=x.transport.authorizeClick("enable-subscription");
 assert.deepEqual(await x.call("/enable-subscription",{grant:activate}).then(r=>r.json()),{state:"subscription-configured"});
 assert.deepEqual(x.calls,[["begin",confirm],["open",confirm],["poll"],["enable",confirm]]);
});
test("dedicated authorization, exact allowlist payloads and expiring tickets",async t=>{
 const x=await setup(t);
 assert.equal((await x.call("/login",{},{})).status,401);
 assert.equal((await x.call("/poll",{},x.auth,"GET")).status,405);
 assert.equal((await x.call("/poll",{},{...x.auth,Origin:"http://127.0.0.1:99"})).status,405);
 for(const path of ["/","/login?target=https://example.com","/authorizeClick","/api/state","/api/login",
  "/login/poll","/wallet","/connect","/extend","/api/session","/api/session/ses_fixture/prompt"])
  assert.equal((await x.call(path)).status,404);
 assert.equal((await x.call("/poll",{openBrowser:true})).status,400);
 const grant=x.transport.authorizeClick("login");
 assert.equal((await x.call("/login",{grant,url:"https://bad.invalid"})).status,400);
 assert.equal((await x.call("/login",JSON.stringify({grant}).replace("}",',"grant":"'+grant+'"}'))).status,400);
 x.advance(15001);
 assert.equal((await x.call("/login",{grant})).status,403);
 assert.deepEqual(x.calls,[]);
});
test("cancellation during single-click start prevents browser opening and invalidates tickets",async t=>{
 let signalStart,release;
 const started=new Promise(ok=>{signalStart=ok;});
 const x=await setup(t,{async begin(){signalStart();await new Promise(ok=>release=ok);return{state:"browser-approval-required"};}});
 const grant=x.transport.authorizeClick("login");
 const sending=x.call("/login",{grant});
 await started;
 assert.deepEqual(await x.call("/cancel").then(r=>r.json()),{state:"closed"});
 release();
 assert.equal((await sending).status,410);
 assert.deepEqual(x.calls,[["close"]]);
 assert.equal((await x.call("/poll")).status,410);
 assert.equal(x.transport.authorizeClick("login"),null);
});
test("loss of the native main-process scope cannot trigger existing account writes",async t=>{
 const x=await setup(t),grant=x.transport.authorizeClick("enable-subscription");
 x.blur();
 assert.equal((await x.call("/enable-subscription",{grant})).status,410);
 assert.deepEqual(x.calls,[["close"]]);
});

