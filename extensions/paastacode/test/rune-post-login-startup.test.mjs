import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,realpath,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {PassThrough} from "node:stream";
import {startRuneAuthPreviewService,createRuneAuthPreviewController} from "../native/rune-migration/launch-rune-auth-preview.mjs";
import {bindRuneNativePanelStdio,readRuneSidebarAccount} from "../src/rune-native-panel-stdio.mjs";

const prefix="PAASTA-RUNE-PANEL/1 ";
const owner={id:"private-account",tenantId:"private-tenant",name:"Local synthetic account",balanceToman:0};
const model={id:"fixture/subscription-model",name:"Fixture coding model",codingSubscription:true,input_modalities:["text"],
 input_modalities_source:"paasta-subscription",output_modalities:["text"],supported_parameters:["tools"],context_length:8192,
 input_toman_per_million:100,output_toman_per_million:100};
const fakeToken="synthetic-console-token",fakeAI="synthetic-inference-key";
test("whole staged launcher: native guest clicks sign in then explicit enable; stock model+credit reads bind once, then fail closed",async()=>{
 const base=await realpath(tmpdir()),profile=await realpath(await mkdtemp(join(base,"paastacode-rune-auth-preview-")));
 let stage,controller,pipe,signal;
 try{
  process.env.PAASTACODE_HOME=join(profile,"state");
  let time=0,current=true,activeOwner=owner,usageUnavailable=true,mode="subscription",enabled=0,stateUnavailable=false;
  const calls=[];
  const account={
   origin:"https://console.paasta.cloud",credentials:null,
   async context(){
    if(!this.credentials||stateUnavailable)throw Error("Not available");
    return {account:activeOwner,coding:{mode,active:true},features:{},subscriptionModalitiesStatus:"verified",models:[model]};
   },
   async begin(){calls.push("begin");return {url:"https://console.paasta.cloud/cli/authorize?code=TEST-CODE",code:"TEST-CODE"};},
   async poll(){calls.push("poll");this.credentials={token:fakeToken};return {pending:false};},
   async connect(){calls.push("enable");enabled++;this.credentials={token:fakeToken,aiKey:fakeAI};return {dailyLimitToman:null};},
   async request(path,opts){
    assert.equal(path,"/api/paastacode/subscription");assert.equal(opts.token,fakeToken);
    if(usageUnavailable)throw Error("Synthetic temporarily unavailable");
    return {account:activeOwner,mode,current:{plan:{burstSeconds:18000},credits:{burst:{total:9,used:9,remaining:0,resetAt:"2030-01-01T04:30:00Z"},
      week:{total:99,used:9,remaining:90},period:{total:null}}}};
   },
  };
  stage=await startRuneAuthPreviewService({profile,accountFactory:async()=>account,postLoginRebind:true});
  controller=createRuneAuthPreviewController({stage,isCurrent:()=>current,clock:()=>time,
   openAuthorization:async url=>{assert.equal(url,"https://console.paasta.cloud/cli/authorize?code=TEST-CODE");calls.push("browser");return true;}});
  const fromChild=new PassThrough(),toChild=new PassThrough(),frames=[];
  toChild.on("data",c=>frames.push(JSON.parse(c.toString().slice(prefix.length))));
  pipe=bindRuneNativePanelStdio({fromChild,toChild,broker:controller,isCurrent:()=>current,
   readAccount:({signal})=>readRuneSidebarAccount({app:stage.app,isCurrent:()=>current,signal}),readUsage:()=>controller.readUsage()});
  const token=frames.shift().token;
  let seq=0;
  async function send(command){
   fromChild.write(prefix+JSON.stringify({seq:++seq,token,command})+"\n");
   for(let i=0;i<100&&!frames.length;i++)await new Promise(r=>setTimeout(r,15));
   const frame=frames.shift();assert.equal(frame?.seq,seq);return frame;
  }
  const headers={Authorization:"Basic "+Buffer.from("opencode:"+stage.bridge.nativeEnvironment().OPENCODE_SERVER_PASSWORD).toString("base64")};
  const get=(path,method="GET")=>fetch(stage.bridge.url+path,{headers,method});
  assert.deepEqual(await get("/api/model").then(r=>r.json()),{data:[]});
  signal=new AbortController();
  const stream=await fetch(stage.bridge.url+"/api/event",{headers,signal:signal.signal});
  const reader=stream.body.getReader(), connected=await reader.read();
  assert.match(new TextDecoder().decode(connected.value),/server.connected/);
  assert.equal((await send("login")).state,"waiting");
  time=3500;
  assert.equal((await send("poll")).state,"subscription-enable-required");
  assert.equal(enabled,0,"Successful user login must not enroll automatically");
  assert.deepEqual(await get("/api/model").then(r=>r.json()),{data:[]});
  assert.equal((await send("enable-subscription")).state,"subscription-configured");
  assert.equal(enabled,1);
  // Login is retained when usage is temporarily unavailable; explicit refresh retries read-only.
  assert.equal((await send("usage")).state,"usage-unavailable");
  assert.deepEqual(await get("/api/model").then(r=>r.json()),{data:[]});
  usageUnavailable=false;
  const credits=await send("usage");
  assert.equal(credits.state,"usage-ready");
  assert.deepEqual(credits.usage.quotaMeta,{burstSeconds:18000,verifiedFiveHour:true});
  assert.equal(credits.usage.quota.burst.remaining,0); assert.equal(credits.usage.quota.week.remaining,90);
  assert.equal(credits.usage.quota.period,null);assert.equal(credits.usage.modelCount,1);
  assert.doesNotMatch(JSON.stringify(credits),/private-account|private-tenant|synthetic-inference|balanceToman/);
  assert.match(new TextDecoder().decode((await reader.read()).value),/provider.updated/);
  signal.abort();
  const models=await get("/api/model").then(r=>r.json());
  assert.deepEqual(models.data.map(row=>[row.providerID,row.modelID]),[["paasta",model.id]]);
  assert.equal((await get("/api/session","POST")).status,405);
  assert.equal((await get("/api/session/ses_1/prompt","POST")).status,405);
  assert.equal((await get("/api/wallet","POST")).status,405);
  // Transient state failure preserves the valid binding and lets the user retry.
  stateUnavailable=true;
  assert.equal((await get("/api/model")).status,503);
  assert.equal((await send("usage")).state,"usage-unavailable");
  stateUnavailable=false;
  assert.equal((await get("/api/model")).status,200);
  assert.equal((await send("usage")).state,"usage-ready");
  // Same process, same local capability, owner changed upstream.
  activeOwner={...owner,id:"opaque-other-owner"};
  assert.equal((await get("/api/model")).status,409);
  assert.equal((await send("usage")).state,"usage-unavailable");
  activeOwner=owner;mode="payg";
  assert.equal((await get("/api/provider")).status,409);
  assert.deepEqual(calls,["begin","browser","poll","enable"]);
 }finally{
  signal?.abort();pipe?.close();controller?.close();
  try{await stage?.bridge.close();}finally{await stage?.app.close();}
  if(dirname(profile)===base&&profile===await realpath(profile).catch(()=>null))await rm(profile,{force:true,recursive:true});
 }
});

