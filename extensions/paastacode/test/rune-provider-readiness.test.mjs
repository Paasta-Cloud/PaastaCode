import test from "node:test";
import assert from "node:assert/strict";
import {realpath,mkdir,mkdtemp,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {inspectRuneProviderReadiness,runeProviderPickerEnvelope} from "../src/rune-provider-readiness.mjs";
const endpoint="/api/v2/rune/provider-readiness";
const model=(id,source="paasta-subscription",modalities=["text","file"])=>({id,input_modalities:modalities,input_modalities_source:source,secret:"fixture-secret"});
const context={account:{id:"fixture",tenantId:"test-fixture",name:"never expose fixture name"},coding:{mode:"subscription",active:true},
 subscriptionModalitiesStatus:"verified",features:{},models:[model("provider/good"),model("provider/public","catalogue"),
  model("provider/dupe"),model("provider/dupe","catalogue"),model("provider/image",undefined,["image"])]};
function account(overrides={}){
 return {origin:"https://console.paasta.cloud",credentials:{token:"fixture-secret-console",aiKey:"fixture-secret-inference"},
   async context(){return structuredClone(context);},...overrides};
}
test("checks actual subscription catalog lineage and never marks Rune connected",async()=>{
 const actual=await inspectRuneProviderReadiness({account:account(),previous:context,current:()=>true});
 assert.deepEqual(actual,{status:"subscription-ready",funding:"subscription",models:[{id:"provider/good",inputModalities:["text","file"]}],
  runeConnected:false,dispatchEnabled:false,walletFallback:false});
 assert.doesNotMatch(JSON.stringify(actual),/fixture-secret|test-fixture|fixture name/);
});
test("rejects foreign origin / existing payg without asking its control plane",async()=>{
 let called=0;
 const lookup=async()=>{called++;return context;};
 const verify=(options,previous=context)=>inspectRuneProviderReadiness({account:account({context:lookup,...options}),previous,current:()=>true});
 assert.equal((await verify({origin:"https://console.paasta.cloud.invalid"})).status,"unsupported-origin");
 assert.equal((await verify({},{...context,coding:{mode:"payg",active:true}})).status,"subscription-required");
 assert.equal((await verify({credentials:null})).status,"sign-in-required");
 assert.equal(called,0);
});
test("refresh loss or a switch after the account read is fail-closed",async()=>{
 const check=patch=>inspectRuneProviderReadiness({account:account({async context(){return {...context,...patch};}}),previous:context,current:()=>true});
 assert.deepEqual((await check({subscriptionModalitiesStatus:"unavailable"})).models,[]);
 assert.equal((await check({coding:{mode:"payg",active:true}})).status,"subscription-required");
 assert.equal((await check({account:{id:"other",tenantId:"test-fixture"}})).status,"stale-context");
 const a=account();a.context=async()=>{a.credentials.aiKey="new-fixture";return context;};
 assert.equal((await inspectRuneProviderReadiness({account:a,previous:context,current:()=>true})).status,"stale-context");
});
test("production Paasta loopback route opt-in and existing capability/account guards",async()=>{
 const parent=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(parent,"paasta-rune-provider-test-")));
 try{
  const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"home");
  const {startServer}=await import("../src/server.mjs");
  const a=account({async request(){throw Error("No outbound requests");}});
  const runtime={restricted:true,url:"http://127.0.0.1:1",async stop(){},async call(){throw Error("No model dispatch");}};
  for(const enabled of [false,true]){
   const app=await startServer({workspace,account:a,runtime,runeProviderReadinessEnabled:enabled,auraCanary:false});
   try{
    const auth={Authorization:"Bearer "+app.capability};
    const get=(path,headers=auth)=>fetch(app.url+path,{headers});
    assert.equal((await get("/api/state")).status,200);
    if(!enabled){
     assert.notEqual((await get(endpoint)).status,200);
     assert.notEqual((await get("/api/model")).status,200);
     assert.notEqual((await get("/api/provider")).status,200);
     continue;
    }
    assert.equal((await get(endpoint,{})).status,401);
    assert.equal((await get(endpoint,{...auth,Origin:"http://127.0.0.1:2"})).status,403);
    assert.equal((await get(endpoint,{...auth,"X-PaastaCode-Account":"999"})).status,409);
    assert.equal((await get(endpoint+"?force=true")).status,400);
    const ok=await get(endpoint);assert.equal(ok.status,200);assert.equal(ok.headers.get("cache-control"),"no-store");
    const verified=await ok.json();assert.equal(verified.status,"subscription-ready");assert.equal(verified.runeConnected,false);
    assert.deepEqual(verified.models,[{id:"provider/good",inputModalities:["text","file"]}]);
    assert.equal((await get("/api/model",{})).status,401);
    assert.equal((await get("/api/model?providerID=openai")).status,400);
    assert.deepEqual(await get("/api/provider").then(x=>x.json()),{data:[{id:"paasta",name:"Paasta Cloud"}]});
    assert.deepEqual(await get("/api/model").then(x=>x.json()),{data:[{
     id:"provider/good",modelID:"provider/good",name:"provider/good",providerID:"paasta",enabled:true,variants:[],
     capabilities:{tools:false,input:["text"],output:["text"]},
    }]});
    a.context=async()=>({...context,coding:{mode:"payg",active:true}});
    assert.deepEqual(await get("/api/model").then(x=>x.json()),{data:[]});
    assert.deepEqual(await get("/api/provider").then(x=>x.json()),{data:[]});
   }finally{await app.close();}
  }
 }finally{
  if(dirname(root)===parent&&root===await realpath(root).catch(()=>null))await rm(root,{force:true,recursive:true});
 }
});


test("picker encoder never manufactures a provider from unverified or dispatchable data",()=>{
 const value={status:"subscription-ready",funding:"subscription",dispatchEnabled:false,walletFallback:false,
  models:[{id:"z-ai/glm-test",inputModalities:["text","file"]}]};
 for(const change of [{status:"catalogue-unverified"},{funding:"payg"},{walletFallback:true},{dispatchEnabled:true},{models:[]}]){
   assert.deepEqual(runeProviderPickerEnvelope("/api/model",{...value,...change}),{data:[]});
   assert.deepEqual(runeProviderPickerEnvelope("/api/provider",{...value,...change}),{data:[]});
 }
 assert.throws(()=>runeProviderPickerEnvelope("/api/config",value),TypeError);
});
