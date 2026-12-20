import test from "node:test";
import assert from "node:assert/strict";
import {projectEvolutionTrace,evolutionSuggestions,classifyEvolutionFailure} from "../src/aura-evolution-observe.mjs";
const id="a4000000-0000-4000-8000-000000000001";
const baseline={id,model:"qwen/qwen4",provider:"paasta",status:"completed",createdAt:3,finishedAt:8,durationMs:5,usage:{
  modelCallsObserved:2,modelCallsWithUsage:2,inputTokens:24,outputTokens:12,cachedInputTokens:0,cacheWriteTokens:2,reasoningTokens:0,
  toolCalls:0,compactions:0,estimatedCost:0,currency:"credits"},receipt:{status:"observed",observedBilledToman:0,dispatched:2,captured:1,settled:1}};
test("allowlisted projection, unknown provenance, and partial receipt",()=>{
  const trace=projectEvolutionTrace({...baseline,prompt:"SECRET",error:"SECRET",session:"SECRET",provider:"SECRET"},
    {allowedModels:new Set(["qwen/qwen4"])});
  assert.equal(trace.model,"qwen/qwen4");
  assert.equal(trace.provider,null);
  assert.equal(trace.inputTokens,24);
  assert.equal(trace.cacheWriteTokens,2);
  assert.equal(trace.reasoningTokens,null);
  assert.equal(trace.cachedInputTokens,null);
  assert.equal(trace.toolCalls,0);
  assert.equal(trace.verification,null);
  assert.equal(trace.cost.estimated,0);
  assert.equal(trace.cost.observedBilledToman,0);
  assert.equal(trace.cost.exactTotalToman,null);
  assert.equal(trace.cost.receiptCoverage,"partial");
  assert.equal(JSON.stringify(trace).includes("SECRET"),false);
});
test("rejects partial usage totals and unverified model IDs",()=>{
  const trace=projectEvolutionTrace({...baseline,usage:{...baseline.usage,modelCallsWithUsage:1}});
  assert.equal(trace.inputTokens,null);
  assert.equal(trace.outputTokens,null);
  assert.equal(trace.cost.estimated,null);
  assert.equal(trace.model,null);
  assert.equal(projectEvolutionTrace({...baseline,id:"not-a-uuid"}),null);
});
test("failure evidence does not present diagnosis as confirmed",()=>{
  const failure=classifyEvolutionFailure({id,status:"failed",errorClass:"context"});
  assert.equal(failure.category,"CONTEXT_OR_OUTPUT_LIMIT");
  assert.equal(failure.suspectedCause,null);
  assert.equal(failure.confidence,null);
  assert.equal(classifyEvolutionFailure({id,status:"completed",verification:"failed"}).category,"VERIFICATION_FAILURE");
  assert.equal(classifyEvolutionFailure({id,status:"failed",errorClass:"constructor"}).category,"UNKNOWN_FAILURE");
});
test("manual hypotheses require distinct repeated evidence",()=>{
  const trace=projectEvolutionTrace({...baseline,status:"failed",errorClass:"rate-limit"});
  assert.deepEqual(evolutionSuggestions([trace,trace]),[]);
  const suggestions=evolutionSuggestions([trace,{...trace,id:id.slice(0,-1)+"2"}]);
  assert.equal(suggestions[0].targetMetric,"rate_limit_failure_rate");
  assert.equal(suggestions[0].requiredApproval,true);
  assert.equal(suggestions[0].implementationDiff,null);
});
