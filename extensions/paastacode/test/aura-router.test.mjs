import {test} from "node:test";
import assert from "node:assert/strict";
import {decideAuraRoute} from "../src/aura-router.mjs";

const model=(id,input=150000,output=650000,extra={})=>({id,supported_parameters:["tools","reasoning_effort"],
  codingSubscription:true,reasoningEfforts:["low","medium","high"],input_toman_per_million:input,output_toman_per_million:output,
  context_length:32000,max_output_tokens:4096,cache_read_toman_per_million:10000,...extra});
const task={estimatedInputTokens:5000,estimatedOutputTokens:500,contextTokens:5000,workload:"edit",complexity:"small"};
const models=[model("a"),model("b",40000,100000,{input_modalities:["file"]})];
const pricing={mode:"payg"};
const metrics={
  a:{workload:"edit",samples:30,latencyMs:400,successRate:0.9,measuredOverhead:10,overheadUnit:"toman"},
  b:{workload:"edit",samples:30,latencyMs:250,successRate:0.94,measuredOverhead:10,overheadUnit:"toman"},
};

test("an explicit selection and level pin cannot be superseded",()=>{
  const result=decideAuraRoute({models,modelId:"a",reasoningEffort:"high",task,metrics,pricing,allowModelChange:true});
  assert.equal(result.modelId,"a");assert.equal(result.reasoningEffort,"high");
  assert.deepEqual(result.reasons,["explicit_model_preserved","explicit_reasoning_preserved"]);
  assert.deepEqual(result.estimate,{unit:"toman",amount:1075,expectedTotal:1085/0.9,cached:0,modelOnly:true});
});
test("no missing, unsupported or over-context alternative is silently substituted",()=>{
  assert.equal(decideAuraRoute({models,modelId:"missing",task}).runnable,false);
  assert.equal(decideAuraRoute({models,modelId:"a",task:{...task,modalities:["file"]}}).reasons[0],"modality_unsupported");
  assert.equal(decideAuraRoute({models,modelId:"b",task:{...task,modalities:["pdf"]}}).runnable,true);
  assert.equal(decideAuraRoute({models,modelId:"a",task:{...task,contextTokens:32000}}).reasons[0],"context_does_not_fit");
  assert.equal(decideAuraRoute({models,modelId:"a",reasoningEffort:"max",task}).reasons[0],"effort_unsupported");
});
test("routes use limited deterministic scope hints; critical risk remains independent from pricing",()=>{
  assert.equal(decideAuraRoute({models,modelId:"a",task}).route,"FAST");
  assert.equal(decideAuraRoute({models,modelId:"a",task:{}}).route,"STANDARD");
  assert.equal(decideAuraRoute({models,modelId:"a",task:{affectedFiles:5}}).route,"DEEP");
  const critical=decideAuraRoute({models,fallbackModelId:"a",allowModelChange:true,pricing,metrics,
    task:{...task,text:"Deploy in production? production database migration."}});
  assert.equal(critical.route,"CRITICAL");assert.equal(critical.modelId,"a");
  assert.equal(critical.needsApproval,true);assert.equal(critical.agentCount,1);
});
test("cold starts, lower quality, unknown overhead, cooldown and no opt-in keep the existing baseline",()=>{
  const base={models,currentModelId:"a",task,pricing,metrics,allowModelChange:true};
  assert.equal(decideAuraRoute({...base,metrics:null}).modelId,"a");
  assert.equal(decideAuraRoute({...base,metrics:{...metrics,b:{...metrics.b,successRate:0.85}}}).modelId,"a");
  assert.equal(decideAuraRoute({...base,metrics:{...metrics,b:{...metrics.b,overheadUnit:"credits"}}}).modelId,"a");
  assert.equal(decideAuraRoute({...base,task:{...task,recentModelSwitch:true}}).modelId,"a");
  assert.equal(decideAuraRoute({...base,allowModelChange:false}).modelId,"a");
  assert.equal(decideAuraRoute({...base,pricing:{mode:"paused"}}).modelId,"a");
  assert.equal(decideAuraRoute({...base,currentModelId:undefined}).runnable,false);
});
test("same-workload evidence can justify opt-in change, and a switch does not inherit cache",()=>{
  const compared={...metrics,a:{...metrics.a,cacheRatio:0},b:{...metrics.b,cacheRatio:0.95}};
  const chosen=decideAuraRoute({models,currentModelId:"a",task,pricing,metrics:compared,allowModelChange:true});
  assert.equal(chosen.modelId,"b");assert.equal(chosen.estimate.cached,0);
  assert.equal(chosen.reasoningEffort,undefined);
  assert.equal(chosen.reasoningSuggestion,"low");
  assert.deepEqual(chosen.reasons,["observed_total_cost_advantage"]);
  const cached=decideAuraRoute({models:[models[0],model("b",50000,150000)],currentModelId:"a",task,pricing,metrics:{...metrics,a:{...metrics.a,cacheRatio:1}},allowModelChange:true});
  assert.equal(cached.modelId,"a");
});
test("subscription credits use exact reference rate when it matches, never a second manual surcharge",()=>{
  const adjusted={...pricing,mode:"subscription",active:true,weights:{a:1}};
  let chosen=decideAuraRoute({models,modelId:"a",task,pricing:adjusted});
  assert.equal(chosen.estimate.unit,"credits");assert.equal(chosen.estimate.amount,1.075);
  chosen=decideAuraRoute({models,modelId:"b",task,pricing:adjusted});
  assert.equal(chosen.estimate,null);
  assert.equal(chosen.modelId,"b");
});

