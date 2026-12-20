import test from "node:test";
import assert from "node:assert/strict";
import {asCredits,creditWeight,pricingFromContext,modelForPricing,referenceCredits,referenceTokens} from "../web/credit-pricing.js";
import {agentCost} from "../web/model-cost.js";
const marked={id:"z-ai/glm-5.3",input_toman_per_million:"1433600",output_toman_per_million:"4505600",cache_read_toman_per_million:"159744",subscription_rate:true,codingSubscription:true};
const normal={id:"deepseek/deepseek-v4.1-flash-1214",input_toman_per_million:"179200",output_toman_per_million:"716800",cache_read_toman_per_million:"25088",codingSubscription:true};
const creditWeights={weights:{[marked.id]:8.7,[normal.id]:1.16,"outside-plan":0.1}};
test("subscription credits use exact catalogue weights, do not multiply premium models twice, and preserve the cache ratio",()=>{
 const models=[marked,normal,{...normal,id:"outside-plan",codingSubscription:false}];
 const pricing=pricingFromContext({coding:{mode:"subscription",active:true},models,creditWeights});
 for(const [model,expected] of [[marked,1740.8],[normal,232.96]]){
  const rates=modelForPricing(model,pricing), credits=asCredits(agentCost(rates,900000,100000));
  assert(Math.abs(credits-expected)<1e-8);
  assert(Math.abs(Number(rates.cache_read_toman_per_million)/Number(rates.input_toman_per_million)-Number(model.cache_read_toman_per_million)/Number(model.input_toman_per_million))<1e-9);
  assert.notEqual(credits,expected*1.43);
 }
 assert.equal(creditWeight(pricing,"outside-plan"),null);
 assert.equal(agentCost(modelForPricing({id:"outside-plan"},pricing),900000,100000),null);
 assert.strictEqual(modelForPricing(marked,pricingFromContext({coding:{mode:"payg"},models,creditWeights})),marked);
});

test("official 173.6 million baseline uses tariff precision, not the rounded Qwen weight",()=>{
 const q={id:"qwen/qwen4-35b-a3b",codingSubscription:true,input_toman_per_million:"14848",output_toman_per_million:"89600",cache_read_toman_per_million:743};
 const p=pricingFromContext({coding:{mode:"subscription",active:true},models:[q],creditWeights:{weights:{[q.id]:0.11}}});
 const per=referenceCredits(q,p);
 assert.equal(creditWeight(p,q.id),0.11);
 assert(Math.abs(per-22.3232)<1e-10);
 for(const [credits,million] of [[3875,"173.6"],[1250,"56.0"],[500,"22.4"]]){
   assert.equal((referenceTokens(credits,per)/1e6).toFixed(1),million);
 }
 assert.equal(referenceTokens(undefined,per),null);
 assert.equal(referenceTokens(0,per),0);
 assert.equal(referenceCredits(q,{mode:"payg"}),null);
});
