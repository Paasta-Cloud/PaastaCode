const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES=["reserved","submitted","running","completed","failed","cancelled","interrupted","uncertain"];
const PROVIDERS=["paasta","paasta-responses"];
const EFFORT=["minimal","low","medium","high","xhigh","max","ultra"];
const FAILURE=Object.freeze({
  model:["MODEL_FAILURE","high","model","Evaluate this model on the same task before changing routing."],
  "rate-limit":["RATE_LIMIT","medium","provider","Compare request scheduling policies without raising provider limits."],
  network:["NETWORK_FAILURE","medium","transport","Measure recovery and avoid duplicate dispatches."],
  tool:["TOOL_FAILURE","high","tools","Re-run a representative call with independent acceptance checks."],
  permission:["PERMISSION_FAILURE","medium","permissions","Review the task's required permissions without widening access."],
  context:["CONTEXT_OR_OUTPUT_LIMIT","high","context","Compare context strategies and verify retained facts independently."],
  budget:["BUDGET_EXHAUSTION","medium","billing","Check official budget and shorten benchmark requests before retesting."],
  interrupted:["EXECUTION_INTERRUPTED","medium","runtime","Check restart recovery against a repeatable local task."],
  unknown:["UNKNOWN_FAILURE","unknown","unknown","Gather independent evidence before proposing a change."]
});
const oneOf=(x,options)=>options.includes(x)?x:null;
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const amount=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
const nonzero=x=>count(x)>0?x:null;
export function classifyEvolutionFailure({id,status,errorClass,verification}={}){
  const reported=typeof errorClass==="string"&&Object.hasOwn(FAILURE,errorClass)?errorClass:null;
  if(!reported&&verification!=="failed"&&!["failed","interrupted"].includes(status))return null;
  const key=reported??(status==="interrupted"?"interrupted":"unknown");
  const [category,severity,affectedComponent,suggestedFix]=!reported&&verification==="failed"?
    ["VERIFICATION_FAILURE","high","verification","Inspect the independent check and reproduce the discrepancy."]:FAILURE[key];
  return {id:UUID.test(id??"")?id:null,category,severity,
    observedEvidence:reported?"ledger:"+reported:verification==="failed"?"verification:failed":"status:"+status,
    suspectedCause:null,confidence:null,reproducibility:"unknown",suggestedFix,affectedComponent};
}

/** Input is scoped, normalized ledger data, not raw prompt history.
 * A caller may pass a provider-catalog Set of trusted IDs as allowedModels.
 * Verification is independently attested by the caller, never inferred from 'completed'.
 */
export function projectEvolutionTrace(run,{allowedModels,verification}={}){
  if(typeof run?.id!=="string"||!UUID.test(run.id))return null;
  const status=oneOf(run.status,STATUSES),u=run.usage,calls=count(u?.modelCallsObserved),measured=count(u?.modelCallsWithUsage);
  const completeUsage=calls!==null&&calls>0&&measured===calls;
  const checked=oneOf(verification,["passed","failed"]);
  const receipt=run.receipt,dispatched=count(receipt?.dispatched),captured=count(receipt?.captured),settled=count(receipt?.settled);
  const observed=count(receipt?.observedBilledToman);
  const observedReceipt=receipt?.status==="observed"&&observed!==null&&settled>0&&captured>=settled&&dispatched>=captured;
  const currency=oneOf(u?.currency,["credits","toman"]);
  return {id:run.id,at:count(run.finishedAt)??count(run.createdAt),status,
    startedAt:count(run.startedAt),finishedAt:count(run.finishedAt),durationMs:count(run.durationMs),
    model:typeof run.model==="string"&&allowedModels instanceof Set&&allowedModels.has(run.model)&&/^[A-Za-z0-9._:/-]{1,160}$/.test(run.model)?run.model:null,
    provider:oneOf(run.provider,PROVIDERS),reasoningEffort:oneOf(run.effort,EFFORT),
    policyVersion:null,promptVersion:null,modelVersion:null,
    contextStrategy:null,memoryStrategy:null,toolStrategy:null,agentCount:null,
    modelLatencyMs:null,toolLatencyMs:null,verificationLatencyMs:null,
    modelCallsObserved:calls,modelCallsWithUsage:measured,
    inputTokens:completeUsage?nonzero(u?.inputTokens):null,outputTokens:completeUsage?nonzero(u?.outputTokens):null,
    cachedInputTokens:completeUsage?nonzero(u?.cachedInputTokens):null,cacheWriteTokens:completeUsage?nonzero(u?.cacheWriteTokens):null,
    reasoningTokens:completeUsage?nonzero(u?.reasoningTokens):null,
    toolCalls:count(u?.toolCalls),compactions:count(u?.compactions),retries:null,
    verification:checked,
    cost:{estimated:completeUsage&&currency?amount(u?.estimatedCost):null,estimateCurrency:completeUsage&&currency&&amount(u?.estimatedCost)!==null?currency:null,
      observedBilledToman:observedReceipt?observed:null,receiptCoverage:observedReceipt?"partial":"unknown",receiptsSettled:observedReceipt?settled:null,
      exactTotalToman:null,modelToman:null,toolToman:null,verificationToman:null},
    failure:classifyEvolutionFailure({id:run.id,status,errorClass:run.errorClass,verification:checked})};
}
const PROPOSALS=Object.freeze({
  CONTEXT_OR_OUTPUT_LIMIT:["context-retrieval","context","Retrieving only relevant context may reduce output-limit failures.","verified_success_rate","Fewer limit failures","Essential context omitted"],
  RATE_LIMIT:["request-scheduling","scheduling","Spreading dispatches may reduce rate-limit rejections.","rate_limit_failure_rate","Fewer rate-limit failures","Higher wait time"],
  VERIFICATION_FAILURE:["independent-verification","verification","An independent check may catch more incomplete outputs.","verified_success_rate","Fewer missed errors","Higher verification overhead"]
});
/** Manual, read-only hypotheses derived from repeated distinct traces; no policy edits. */
export function evolutionSuggestions(traces){
  const seen=new Set(),counts=new Map();
  for(const trace of Array.isArray(traces)?traces:[]){
    if(typeof trace?.id!=="string"||!UUID.test(trace.id)||seen.has(trace.id))continue;
    seen.add(trace.id);
    const category=trace.failure?.category;
    if(typeof category==="string"&&Object.hasOwn(PROPOSALS,category))counts.set(category,(counts.get(category)??0)+1);
  }
  return [...counts].flatMap(([category,evidenceCount])=>{
    if(evidenceCount<2)return [];
    const [id,component,hypothesis,targetMetric,expectedBenefit,potentialRegression]=PROPOSALS[category];
    return [{id,category,hypothesis,targetMetric,expectedBenefit,potentialRegression,affectedComponents:[component],evidenceCount,
      observedEvidence:"repeated_distinct_failures",confidence:"hypothesis",implementationDiff:null,requiredApproval:true,
      evaluationPlan:"Paired baseline and candidate with one changed variable and independent verification.",
      rollbackPlan:"Keep stable policy unchanged unless a separately approved rollout succeeds."}];
  }).sort((a,b)=>b.evidenceCount-a.evidenceCount||a.id.localeCompare(b.id));
}

