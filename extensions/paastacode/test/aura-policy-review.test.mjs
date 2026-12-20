import test from "node:test";
import assert from "node:assert/strict";
import {auraReviewQuote,reviewAuraOptions} from "../src/aura-policy-review.mjs";
const endpoint="https://console.paasta.cloud/api/ai/v1/chat/completions";
const model={id:"test-local/model",input_toman_per_million:9000,output_toman_per_million:10000};
const proposals=[{id:"context-retrieval",category:"CONTEXT_OR_OUTPUT_LIMIT",evidenceCount:3,secret:"PRIVATE_TEXT"},{id:"arbitrary",category:"TEST",evidenceCount:990}];
const input={origin:new URL(endpoint).origin,aiKey:"test-not-credential",model,pricing:{mode:"payg"},proposals};
function payload(body,{status=200,url=endpoint}={}){
 const response=new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
 Object.defineProperty(response,"url",{value:url});return response;
}
const wrap=(content,finish_reason="stop")=>({choices:[{finish_reason,message:{content}}]});
test("quote keeps subscription/payg separate and needs known admissible pricing",()=>{
 const payg=auraReviewQuote(input);
 assert.equal(payg.unit,"toman");assert.equal(payg.maxTokens,384);assert.equal(payg.amount,14.64);
 const sub=auraReviewQuote({...input,model:{...model,codingSubscription:true},pricing:{mode:"subscription",active:true,weights:{[model.id]:.0455}}});
 assert.equal(sub.unit,"credits");assert.equal(sub.amount,.01464);
 assert.equal(auraReviewQuote({...input,pricing:{mode:"subscription",active:false}}),null);
 assert.equal(auraReviewQuote({...input,model:{...model,input_toman_per_million:null}}),null);
 assert.equal(auraReviewQuote({...input,proposals:[]}),null);
});
test("only fixed numeric signals are sent exactly once and only an allowed recommendation survives",async()=>{
 let count=0;
 const actual=await reviewAuraOptions({...input,fetchImpl:async(url,settings)=>{
  count++;assert.equal(url,endpoint);assert.equal(settings.method,"POST");assert.equal(settings.redirect,"error");
  assert.doesNotMatch(settings.body,/PRIVATE_TEXT|arbitrary|test-not-credential/);
  const body=JSON.parse(settings.body);assert.equal(body.max_tokens,384);assert.equal(body.tools,undefined);
  assert.deepEqual(JSON.parse(body.messages[1].content).options,[{id:"context-retrieval",category:"CONTEXT_OR_OUTPUT_LIMIT",evidenceCount:3}]);
  return payload(wrap('{"recommendedId":"context-retrieval"}'));
 }});
 assert.equal(count,1);assert.deepEqual(actual,{recommendedId:"context-retrieval",providerStatus:200});
});
test("rejects foreign URL, insufficient evidence, unsupported candidate, invalid schema, and non-stop response",async()=>{
 let count=0;
 const never=()=>{count++;throw Error("unexpected");};
 assert.equal((await reviewAuraOptions({...input,origin:"https://bad.invalid",fetchImpl:never})).providerStatus,null);
 assert.equal((await reviewAuraOptions({...input,proposals:[],fetchImpl:never})).providerStatus,null);
 assert.equal(count,0);
 for(const body of [wrap('{"recommendedId":"arbitrary"}'),wrap('{"recommendedId":"context-retrieval","extra":"data"}'),
   wrap('{"recommendedId":"context-retrieval"}',"length"),wrap('x'.repeat(33000)),{choices:[{finish_reason:"stop",message:{content:'{"recommendedId":"context-retrieval"}',tool_calls:[{}]}}]}]){
  assert.deepEqual(await reviewAuraOptions({...input,fetchImpl:async()=>payload(body)}),{recommendedId:null,providerStatus:200});
 }
 assert.deepEqual(await reviewAuraOptions({...input,fetchImpl:async()=>payload({}, {status:503})}),{recommendedId:null,providerStatus:503});
 assert.deepEqual(await reviewAuraOptions({...input,fetchImpl:async()=>payload(wrap('{"recommendedId":"context-retrieval"}'),{url:"https://bad.invalid"})}),{recommendedId:null,providerStatus:null});
});

