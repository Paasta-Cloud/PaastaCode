import {test} from "node:test";
import assert from "node:assert/strict";
import {verificationEvidence} from "../src/aura-evidence.mjs";
import {collectAuraUsage} from "../src/aura-ledger.mjs";
import {decideAuraRoute} from "../src/aura-router.mjs";
import {routingWorkload,routingPricingVersion,verifiedRoutingSample,buildRoutingProfile,ROUTING_WINDOW_MS} from "../src/aura-routing-history.mjs";

const now=1_800_000_000_000,createdAt=now-30000,finishedAt=now-10000;
const pricing={mode:"payg"};
const task={mode:"build",modalities:["text"],estimatedInputTokens:5000,estimatedOutputTokens:500,complexity:"small"};
const workload=routingWorkload({route:"FAST",...task});
const model=(id,input,output)=>({id,supported_parameters:["tools"],codingSubscription:true,context_length:32000,max_output_tokens:4096,
  input_toman_per_million:input,output_toman_per_million:output,cache_read_toman_per_million:10000});
const a=model("a",150000,650000),b=model("b",40000,100000),models=[a,b];
const audit=(model,seq,{fail=false}={})=>{
  const tool={type:"tool",tool:"bash",id:"prt_check",state:{status:"completed",time:{start:createdAt+100,end:finishedAt-500},
    input:{command:"node --test"},output:fail?"# tests 3, 1 failed":"# tests 3, # pass 3",metadata:{exit:fail?1:0}}};
  const positive={info:{role:"assistant",id:"msg_answer",modelID:model.id,time:{completed:finishedAt},tokens:{input:4000,output:800,reasoning:20,cache:{read:0,write:0}}},
    parts:[tool]};
  const history=[{info:{role:"user",id:"msg_prompt",time:{created:createdAt}},parts:[{type:"text",text:"do not retain this content"}]},positive];
  return {run:{id:"00000000-0000-4000-8000-"+seq.toString(16).padStart(12,"0"),status:"completed",route:"FAST",effort:null,mode:"build",
    model:model.id,createdAt,finishedAt,durationMs:model===a?7000:5000,usage:collectAuraUsage([positive],{models,pricing})},
    evidence:verificationEvidence(history,{afterMessageId:"msg_prompt",requiredLevel:2}),workload,
    observedModels:[model.id],fundingMode:pricing.mode,pricingVersion:routingPricingVersion(model,pricing),now};
};
const sample=(model,seq,opts)=>verifiedRoutingSample(audit(model,seq,opts));

test("scope uses exact normalized phase, effort, modalities and conservative input/output bands",()=>{
  assert.equal(workload,"aura-1|FAST|build|default|text|16000|1000");
  assert.equal(routingWorkload({route:"DEEP",...task}),null);
  assert.equal(routingWorkload({route:"FAST",...task,mode:"auto"}),null);
  assert.equal(routingWorkload({route:"FAST",...task,estimatedInputTokens:0}),null);
  assert.equal(routingWorkload({route:"FAST",...task,effort:"none",modalities:["file","image","pdf","text"]}),"aura-1|FAST|build|none|image,pdf|16000|1000");
});
test("ledger tariff and verification evidence form a compact permitted sample with no raw history",()=>{
  const example=audit(a,1);
  assert.equal(example.run.usage.pricingVersion,example.pricingVersion);
  const registered=verifiedRoutingSample(example);
  assert.equal(registered.succeeded,true);
  assert.equal(registered.cacheRatio,0);
  assert.doesNotMatch(JSON.stringify(registered),/command|history|content|path|SECRET/);
  assert.equal(sample(a,2,{fail:true}).succeeded,false);
  assert.equal(verifiedRoutingSample({...example,observedModels:["a","b"]}),null);
  assert.equal(verifiedRoutingSample({...example,observedModels:["a",null]}),null);
  assert.equal(verifiedRoutingSample({...example,run:{...example.run,status:"failed"}}),null);
  assert.equal(verifiedRoutingSample({...example,evidence:{...example.evidence,status:"NOT_VERIFIED"}}),null);
  assert.equal(verifiedRoutingSample({...example,evidence:{...example.evidence,checks:[]}}),null);
  assert.equal(verifiedRoutingSample({...example,evidence:{...example.evidence,checks:example.evidence.checks.map(x=>({...x,timestamp:now}))}}),null);
  assert.equal(verifiedRoutingSample({...example,fundingMode:"subscription"}),null);
  assert.equal(verifiedRoutingSample({...example,now:now-20000}),null);
  assert.equal(verifiedRoutingSample({...example,run:{...example.run,usage:{...example.run.usage,modelCallsWithUsage:0}}}),null);
});
test("profiles abstain for under-sampled, stale, differently funded/repriced or differently scoped records",()=>{
  const samples=Array.from({length:9},(_,i)=>sample(a,i+1)),profile=extra=>buildRoutingProfile({samples,workload,pricing,models,now,...extra});
  assert.equal(profile().samples,9);
  assert.equal(Object.keys(profile().metrics).length,0);
  assert.equal(profile({now:now+ROUTING_WINDOW_MS}).samples,0);
  assert.equal(profile({pricing:{mode:"subscription",active:true,weights:{a:1}}}).samples,0);
  assert.equal(profile({models:[{...a,input_toman_per_million:150001},b]}).samples,0);
  assert.equal(profile({workload:routingWorkload({route:"FAST",...task,effort:"high"})}).samples,0);
  assert.equal(profile({samples:[...samples,samples[0]]}).samples,9);
  assert.equal(profile({samples:[...samples,{...samples[0],succeeded:false}]}).samples,8);
});
test("router uses current trustworthy evidence only as an opt-in comparison; manual choice wins",()=>{
  const samples=[...Array.from({length:14},(_,i)=>sample(a,i+1)),...Array.from({length:14},(_,i)=>sample(b,i+101))];
  const profile=buildRoutingProfile({samples,workload,pricing,models,now});
  assert.equal(profile.metrics.a.samples,14);
  assert.equal(profile.metrics.b.latencyMs,5000);
  assert.equal(profile.metrics.b.successRate,1);
  assert(profile.metrics.b.successLower>0.8);
  const base={models,currentModelId:"a",pricing,metrics:profile.metrics,task:{...task,workload},allowModelChange:true};
  const decision=decideAuraRoute(base);
  assert.equal(decision.modelId,"b");
  assert.equal(decision.reasons[0],"verified_model_cost_advantage");
  assert.equal(decision.estimate.expectedTotal,null);
  assert(decision.estimate.verifiedModelCost>0);
  assert.equal(decision.observations.samples,14);
  assert.equal(decideAuraRoute({...base,modelId:"a"}).modelId,"a");
  assert.equal(decideAuraRoute({...base,allowModelChange:false}).modelId,"a");
  assert.equal(decideAuraRoute({...base,task:{...base.task,estimatedInputTokens:160}}).modelId,"a");
  assert.equal(decideAuraRoute({...base,task:{...base.task,text:"production database migration"}}).needsApproval,true);
});

