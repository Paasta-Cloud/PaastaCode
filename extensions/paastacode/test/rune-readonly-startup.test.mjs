import test from "node:test";
import assert from "node:assert/strict";
import {realpath,mkdir,mkdtemp,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {startRuneReadOnlyStartupBridge} from "../src/rune-readonly-startup.mjs";

test("Rune stock auth binds exact native boot shapes to actual read-only Paasta service",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-startup-test-")));
 let app,bridge;
 try{
  const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
  const {startServer}=await import("../src/server.mjs");
  const guard={calls:[],remote:0};
  const runtime={restricted:true,url:"http://127.0.0.1:1",async stop(){},async call(path,opts){
   guard.calls.push([path,opts?.method||"GET"]);
   if(path==="/session"&&!opts?.method)return [{id:"ses_fixture",title:"Fixture conversation",directory:workspace,time:{created:10,updated:20}}];
   throw Error("not a startup operation");
  }};
  const account={origin:"https://console.paasta.cloud",credentials:{token:"fixture-console-key",aiKey:"fixture-inference-key"},
   async context(){return {account:{id:"fixture",tenantId:"test-fixture"},coding:{mode:"subscription",active:true},features:{},
    subscriptionModalitiesStatus:"verified",models:[{id:"fixture-model",input_modalities:["text"],input_modalities_source:"paasta-subscription"}]};},
   async request(){guard.remote++;throw Error("No traffic to Paasta Cloud is allowed in the fixture");}};
  app=await startServer({workspace,runtime,account,runeReadIndexEnabled:true,runeProviderReadinessEnabled:true,auraCanary:false});
  await assert.rejects(startRuneReadOnlyStartupBridge({app}),/explicit/);
  bridge=await startRuneReadOnlyStartupBridge({app,approved:true});
  const auth={Authorization:"Basic "+Buffer.from("opencode:"+bridge.nativeEnvironment().OPENCODE_SERVER_PASSWORD).toString("base64")};
  const r=(path,headers=auth,method="GET")=>fetch(bridge.url+path,{headers,method});
  assert.equal((await r("/api/info",{})).status,401);
  assert.equal((await r("/api/info",{Authorization:"Bearer "+app.capability})).status,401);
  assert.equal((await r("/api/info",{...auth,Origin:"http://127.0.0.1:99"})).status,405);
  assert.deepEqual(await r("/api/info").then(r=>r.json()),{data:{version:"2.6.4",paastacodeVersion:"0.2.0-beta.27"}});
  assert.deepEqual(await r("/api/project").then(r=>r.json()),[]);
  assert.deepEqual(await r("/api/session/active").then(r=>r.json()),{data:[]});
  const index="/api/session?order=desc&limit=500&archived=false&parentID=null";
  assert.deepEqual((await r(index).then(r=>r.json())).data.map(row=>row.id),["ses_fixture"]);
  assert.deepEqual((await r("/api/model").then(r=>r.json())).data.map(row=>row.id),["fixture-model"]);
  assert.deepEqual(await r("/api/provider").then(r=>r.json()),{data:[{id:"paasta",name:"Paasta Cloud"}]});
  for(const path of ["/api/state","/api/account","/api/v2/rune/provider-readiness",index+"&limit=500"])
   assert.equal((await r(path)).status,404);
  for(const path of ["/api/session/ses_fixture/prompt","/api/team/wallet","/api/login","/api/session","/api/config"])
   assert.equal((await r(path,auth,"POST")).status,405);
  const c=new AbortController();
  const ev=await fetch(bridge.url+"/api/event",{headers:auth,signal:c.signal});
  const chunk=await ev.body.getReader().read();c.abort();
  assert.match(new TextDecoder().decode(chunk.value),/server.connected/);
  assert.deepEqual(guard.calls,[["/session","GET"]]);
  assert.equal(guard.remote,0);
 }finally{
  await bridge?.close();await app?.close();
  if(dirname(root)===base&&root===await realpath(root).catch(()=>null))await rm(root,{force:true,recursive:true});
 }
});
test("startup rejects unsafe transport targets before any account request",async()=>{
 const app={runtime:{restricted:true},capability:"x".repeat(32),url:"http://127.0.0.1.invalid:100"};
 await assert.rejects(startRuneReadOnlyStartupBridge({app,approved:true}),/isolated loopback/);
 await assert.rejects(startRuneReadOnlyStartupBridge({app:{...app,reused:true},approved:true}),/staged Paasta runtime/);
});

