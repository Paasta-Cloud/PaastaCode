
import assert from "node:assert/strict";
import test from "node:test";
import {createV2TeamWallet} from "../src/v2-team-wallet.mjs";
const model="qwen/qwen3-coder-next",owner="fixture-owner",revision=7,walletKey="paasta_ai_fixture-wallet-key",subscriptionKey="paasta_ai_fixture-subscription-key";
const request={model,owner,revision,walletKey,subscriptionKey,scopeCurrent:()=>true};
const catalogue={data:[{id:model,input_modalities:["text"],input_toman_per_million:"61440",output_toman_per_million:"409600"}]};
test("wallet quote uses the same restricted key, accepts decimal-string official prices and cannot generate",async()=>{
 const calls=[];const m=createV2TeamWallet({fetcher:async(url,opt)=>{calls.push([url,opt]);return Response.json(catalogue);}});
 await assert.rejects(m.quote({...request,walletKey:subscriptionKey}),{code:"wallet_key_required"});
 assert.equal(calls.length,0);
 const q=await m.quote(request);
 assert.equal(q.estimatedCeilingToman,2864);assert.match(q.ticket,/^[a-f0-9]{48}$/);
 assert.ok(!JSON.stringify(q).includes(walletKey));assert.ok(q.expiresAt>Date.now());
 assert.equal(calls[0][0],"https://console.paasta.cloud/api/ai/v1/models");
 assert.equal(calls[0][1].headers.Authorization,"Bearer "+walletKey);
 const claim={...request,ticket:q.ticket,approvedCount:3};
 assert.throws(()=>m.consume({...claim,model:"wrong"}),{code:"wallet_quote_invalid"});
 assert.throws(()=>m.consume({...claim,owner:"wrong"}),{code:"wallet_quote_invalid"});
 assert.throws(()=>m.consume({...claim,revision:8}),{code:"wallet_quote_invalid"});
 assert.throws(()=>m.consume({...claim,approvedCount:6}),{code:"wallet_quote_invalid"});
 const use=m.consume(claim);assert.equal(use.estimatedCeilingToman,2864);
 assert.throws(()=>m.consume(claim),{code:"wallet_quote_invalid"});
 await assert.rejects(use.dispatch({text:"x".repeat(5000)}),{code:"wallet_input_limit"});
 assert.equal(calls.length,1);m.clear();
});
test("wallet sends at most the approved number, uses only bounded tool-less completion and never retries a 429",async()=>{
 const calls=[];const m=createV2TeamWallet({fetcher:async(url,opt)=>{
   if(opt.method==="GET")return Response.json(catalogue);
   calls.push([url,JSON.parse(opt.body),opt.headers]);
   if(calls.length===2)return Response.json({error:{message:"PRIVATE_RESPONSE"}},{status:429,headers:{"x-paasta-diagnostic-id":"01234567-89ab-4cde-8f01-23456789abcd"}});
   return Response.json({choices:[{finish_reason:"stop",message:{content:"{}"}}]});
 }});
 const q=await m.quote(request),use=m.consume({...request,ticket:q.ticket,approvedCount:3});
 assert.equal(await use.dispatch({text:"fixture"}),"{}");
 await assert.rejects(use.dispatch({text:"fixture"}),{code:"wallet_provider_rejected"});
 assert.deepEqual(use.failure(),{httpStatus:429,diagnosticId:"01234567-89ab-4cde-8f01-23456789abcd"});
 assert.equal(await use.dispatch({text:"fixture"}),"{}");
 await assert.rejects(use.dispatch({text:"fixture"}),{code:"wallet_dispatch_invalid"});
 assert.equal(calls.length,3);
 assert.deepEqual(calls[0],[ "https://console.paasta.cloud/api/ai/v1/chat/completions",
  {model,messages:[{role:"user",content:"fixture"}],max_tokens:768,stream:false},
  {Authorization:"Bearer "+walletKey,"Content-Type":"application/json"}]);
});
test("ambiguous catalogue, unbounded and non-text prices fail closed",async()=>{
 for(const data of [[...catalogue.data,...catalogue.data], [{...catalogue.data[0],input_toman_per_million:"1e8"}],
  [{...catalogue.data[0],input_modalities:["image"]}],[{...catalogue.data[0],billing_mode:"subscription"}]]){
  const m=createV2TeamWallet({fetcher:async()=>Response.json({data})});
  await assert.rejects(m.quote(request),{code:"wallet_model_not_verified"});
 }
});

