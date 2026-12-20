import test from "node:test";
import assert from "node:assert/strict";
import {createAuraReceiptScope,parseGenerationReceipt} from "../src/aura-billing.mjs";

const origin="https://console.paasta.cloud";
const route=origin+"/api/ai/v1/chat/completions";
const runId="a0000000-0000-4000-8000-000000000001";
const one="a0000000-0000-4000-8000-000000000002";
const two="a0000000-0000-4000-8000-000000000003";
const sessionId="ses_AuraA",model="test/model";
const dispatch={runId,sessionId,path:"/chat/completions",model};
const make=(value,id,status=200,url=route)=>Object.defineProperty(new Response(JSON.stringify(value),{
 status,headers:{"Content-Type":"application/json",...(id?{"X-Paasta-Request-Id":id}:{})}}),"url",{value:url});
const payload=(id,charged_toman=72,extra={})=>({data:{id,model,charged_toman,status:"succeeded",
 created_at:"2026-12-17T19:00:00Z",usage:{prompt_tokens:128,completion_tokens:10,reasoning_tokens:4,cached_tokens:48},...extra}});

test("reconcile real receipt contract only from captured responses; pending and settled stay distinct",async()=>{
 let now=0;
 const calls=[];
 const scope=createAuraReceiptScope({origin,aiKey:"fixture-private",runId,sessionId,clock:()=>now,
  fetchImpl:async(url,options)=>{
   assert.equal(url.origin,origin);assert.equal(url.pathname,"/api/ai/v1/generation");
   assert.equal(options.method,"GET");assert.equal(options.redirect,"error");
   assert.equal(options.headers.Authorization,"Bearer fixture-private");
   const id=url.searchParams.get("id");calls.push(id);
   if(calls.length===1)return make(payload(id,0,{status:"reserved"}),null,200,url.href);
   return make(payload(id,id===one?72:5),null,200,url.href);
  }});
 assert.equal(scope.beginDispatch({...dispatch,sessionId:"ses_Anything"}),null);
 assert.equal(scope.beginDispatch({...dispatch,path:"/generation"}),null);
 await scope.reconcile();assert.deepEqual(calls,[]);
 scope.beginDispatch(dispatch).complete(make({},one));
 scope.beginDispatch(dispatch).complete(make({},two));
 const pending=await scope.reconcile();assert.equal(pending.billedToman,null);assert.equal(pending.settled,1);
 assert.equal(scope.seal({completeCoverage:true}).status,"pending");
 now+=2_001;
 const exact=await scope.reconcile();
 assert.deepEqual(exact,{status:"settled",dispatched:2,captured:2,settled:2,billedToman:77,observedBilledToman:77});
 assert.equal(JSON.stringify(exact).includes(one),false);
 assert.deepEqual(calls,[one,two,one]);
 assert.equal(scope.beginDispatch(dispatch),null);
});

test("capture gaps, duplicates, guessed IDs and different origin never become a billed total",async()=>{
 let calls=0;
 const scope=createAuraReceiptScope({origin,aiKey:"fixture",runId,sessionId,
   fetchImpl:async(url)=>{calls++;return make(payload(one),null,200,url.href);}});
 scope.beginDispatch(dispatch).complete(make({},one));
 scope.beginDispatch(dispatch).complete(make({},one));
 scope.beginDispatch(dispatch).complete(make({},two,200,"https://outside.test/api/ai/v1/chat/completions"));
 scope.beginDispatch(dispatch).miss();
 scope.seal({completeCoverage:true});
 const partial=await scope.reconcile();
 assert.equal(calls,1);
 assert.deepEqual(partial,{status:"unavailable",dispatched:4,captured:1,settled:1,billedToman:null,observedBilledToman:72});
 const noProof=createAuraReceiptScope({origin,aiKey:"fixture",runId,sessionId,
   fetchImpl:async url=>make(payload(one),null,200,url.href)});
 noProof.beginDispatch(dispatch).complete(make({},one));noProof.seal();
 assert.equal((await noProof.reconcile()).billedToman,null);
 noProof.close();
});

test("a 404 after streaming isn't proof of no charge and cannot trigger a replay",async()=>{
 let now=0,tries=0;
 const scope=createAuraReceiptScope({origin,aiKey:"fixture",runId,sessionId,clock:()=>now,
   fetchImpl:async(url,opts)=>{
    assert.equal(opts.method,"GET");tries++;
    return tries===1?make({},null,404,url.href):make(payload(one,0,{status:"failed",usage:{}}),null,200,url.href);
   }});
 scope.beginDispatch(dispatch).complete(make({},one));
 scope.seal({completeCoverage:true});
 assert.equal((await scope.reconcile()).status,"pending");
 await scope.reconcile();assert.equal(tries,1);
 now+=2_001;
 assert.equal((await scope.reconcile()).billedToman,0);
 scope.close();
});

test("strict parser doesn't confuse output details, reserved amounts or invalid payloads",()=>{
 const valid=parseGenerationReceipt(payload(one),{id:one,model});
 assert.equal(valid.chargedToman,72);
 assert.equal(valid.usage.completion_tokens,10);
 assert.equal(valid.usage.reasoning_tokens,4);
 assert.equal(valid.usage.cache_write_tokens,null);
 assert.equal(parseGenerationReceipt(payload(one),{id:two,model}),null);
 assert.equal(parseGenerationReceipt(payload(one),{id:one,model:"unmatched"}),null);
 assert.equal(parseGenerationReceipt(payload(one,-1),{id:one,model}),null);
 assert.equal(parseGenerationReceipt(payload(one,"72"),{id:one,model}),null);
 assert.deepEqual(parseGenerationReceipt(payload(one,99,{status:"reserved"}),{id:one,model}),{status:"reserved"});
});

test("official Paasta TEE suffix is accepted only for the same model and captured ID",()=>{
 const id="a3fde0b9-4c33-4f4a-af74-dff5c540ad4b",model="z-ai/glm-5.3-flash";
 const base={id,model:model+":tee",status:"succeeded",created_at:"2026-12-17T19:00:00Z",
  charged_toman:0,usage:{prompt_tokens:34,completion_tokens:256,reasoning_tokens:256}};
 assert.equal(parseGenerationReceipt({data:base},{id,model}).chargedToman,0);
 assert.equal(parseGenerationReceipt({data:{...base,model:model+":other"}},{id,model}),null);
 assert.equal(parseGenerationReceipt({data:{...base,model:"z-ai/other:tee"}},{id,model}),null);
 assert.equal(parseGenerationReceipt({data:{...base,id:"c940bc44-64ed-4678-918b-f58f235c9ef9"}},{id,model}),null);
});
