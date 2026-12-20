import { modelForPricing, asCredits, creditWeight } from "../web/credit-pricing.js";
import {routingPricingVersion,routingWorkload} from "./aura-routing-history.mjs";

const version=1;
const allowedEfforts=new Set(["none","minimal","low","medium","high","xhigh","max"]);
const validMimes=new Set(["text","image","pdf","file","audio","video"]);
const knownRisk=new Set(["normal","elevated","critical"]);
const knownComplexity=new Set(["small","standard","deep"]);
const token=n=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?n:null;
const rate=n=>{
  if((typeof n!=="number"&&typeof n!=="string")||!String(n).trim())return null;
  const number=Number(n);return Number.isFinite(number)&&number>=0?number:null;
};
const has=(x,key)=>Object.prototype.hasOwnProperty.call(x,key);
const read=(x,key)=> x instanceof Map?x.get(key):x&&has(x,key)?x[key]:null;
const percentile=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
function advertised(model){
  const limit=rate(model.context_length), output=rate(model.max_output_tokens);
  return {limit:limit>0?limit:null, maxOutput:output>0?output:null};
}
function classify(task){
  const text=typeof task.text==="string"?task.text.slice(0,8000):"";
  // A hint, never a security boundary: the caller's trusted risk can raise it,
  // and a tool remains subject to permissions irrespective of this result.
  const sensitive=/(?:production.{0,60}(?:deploy|delete|migrat|database)|(?:deploy|delete|migrat).{0,60}production|(?:rotate|export).{0,40}(?:secret|credential|token)|(?:حذف|مهاجرت|دیپلوی|انتشار).{0,45}(?:پروداکشن|محیط اصلی|پایگاه دادهٔ اصلی|دیتابیس اصلی))/isu.test(text);
  const declared=knownRisk.has(task.risk)?task.risk:"normal",risk=sensitive?"critical":declared;
  if(risk==="critical")return {route:"CRITICAL",risk};
  const files=token(task.affectedFiles),complexity=knownComplexity.has(task.complexity)?task.complexity:null;
  if(complexity==="deep"||(files!==null&&files>=5))return {route:"DEEP",risk};
  if(risk==="normal"&&complexity!=="standard"&&((complexity==="small"&&(files===null||files<=1))||
     (files!==null&&files<=1&&text.length<=400)))return {route:"FAST",risk};
  return {route:"STANDARD",risk};
}
function capability(model,task,effort){
  if(task.requiresTools!==false&&!model.supported_parameters?.includes("tools"))return {ok:false,reason:"tools_unsupported"};
  const modalities=Array.isArray(model.input_modalities)?model.input_modalities.map(x=>x==="file"?"pdf":x):[];
  const required=new Set(Array.isArray(task.modalities)?task.modalities:[]);
  for(const kind of required)if(!validMimes.has(kind)||kind!=="text"&&!modalities.includes(kind==="file"?"pdf":kind))return {ok:false,reason:"modality_unsupported"};
  if(effort!==undefined&&(!allowedEfforts.has(effort)||!model.reasoningEfforts?.includes(effort)))return {ok:false,reason:"effort_unsupported"};
  const count=token(task.contextTokens)??token(task.estimatedInputTokens), output=token(task.estimatedOutputTokens)??0;
  const {limit,maxOutput}=advertised(model);
  if(limit!==null&&count!==null&&count+output>limit||maxOutput!==null&&output>maxOutput)return {ok:false,reason:"context_does_not_fit"};
  // Missing context metadata does not block explicit selection. It does make
  // a background switch unsafe when the request actually supplies a size.
  return {ok:true,contextVerified:count===null||limit!==null};
}
function measured(model,metrics,workload,pricing,verifiedWorkload){
  const row=read(metrics,model.id);
  if(!row||row.workload!==workload||!Number.isSafeInteger(row.samples)||row.samples<10)return null;
  const success=percentile(row.successRate,0,1);
  if(success===null)return null;
  const verified=row.source==="verification-v1";
  if(verified&&(!verifiedWorkload||row.workload!==verifiedWorkload||row.pricingVersion!==routingPricingVersion(model,pricing)))return null;
  const observed=verified?percentile(row.observedCost,0,1e12):null;
  const lower=verified?percentile(row.successLower,0,success):null;
  if(verified&&(observed===null||lower===null))return null;
  return {success,samples:row.samples,verified,observed,lower,latencyMs:percentile(row.latencyMs,1,1e9),
    overhead:row.overheadUnit===(pricing?.mode==="subscription"?"credits":pricing?.mode==="payg"?"toman":null)?percentile(row.measuredOverhead,0,1e12):null, cacheRatio:percentile(row.cacheRatio,0,1)};
}
function estimate(model,pricing,task,history,useMeasuredCache){
  if(pricing?.mode!=="payg"&&pricing?.mode!=="subscription")return null;
  if(pricing.mode==="subscription"&&(pricing.active!==true||model.codingSubscription!==true||creditWeight(pricing,model.id)===null))return null;
  const input=token(task.estimatedInputTokens)??token(task.contextTokens),output=token(task.estimatedOutputTokens);
  if(input===null||output===null)return null;
  const rates=modelForPricing(model,pricing), i=rate(rates.input_toman_per_million),o=rate(rates.output_toman_per_million);
  if(i===null||o===null)return null;
  let cache=rate(rates.cache_read_toman_per_million), cached=useMeasuredCache&&cache!==null&&history?.cacheRatio!=null?Math.floor(input*history.cacheRatio):0;
  const tokens=(i*(input-cached)+o*output+(cache??0)*cached)/1e6;
  const unit=pricing.mode==="subscription"?"credits":"toman";
  const amount=unit==="credits"?asCredits(tokens):tokens;
  // Overhead can only come from observed, same-workload measurements expressed
  // in the account's active billing unit. Absent costs are not filled with zero.
  const expectedTotal=history?.overhead!=null&&history.success>0?(amount+history.overhead)/history.success:null;
  // Observed opportunity includes all measured model calls of a verified run
  // (not infrastructure or billed wallet withdrawals). Keep it distinct from
  // the single-call estimate and the full cost+overhead estimate.
  const verifiedModelCost=history?.verified&&history.success>0?history.observed/history.success:null;
  return {unit,amount,expectedTotal,cached,modelOnly:true,...(verifiedModelCost===null?{}:{verifiedModelCost})};
}
const verification={FAST:"targeted",STANDARD:"related",DEEP:"strong",CRITICAL:"independent"};

/**
 * Pure advisory policy. Call only with caller-authorized account-scoped models.
 * Passing modelId pins the model; passing reasoningEffort pins that effort.
 * Missing, stale, or incomparable application metrics never justify an automatic switch.
 */
export function decideAuraRoute({models=[],pricing,modelId,reasoningEffort,fallbackModelId,currentModelId,task={},
   metrics,preference="balanced",allowModelChange=false}={}){
  const {route,risk}=classify(task);
  const needApproval=route==="CRITICAL",reasons=[],workload=task.workload||route;
  const verifiedWorkload=routingWorkload({route,mode:task.mode,effort:reasoningEffort,modalities:task.modalities,
    estimatedInputTokens:task.estimatedInputTokens,estimatedOutputTokens:task.estimatedOutputTokens});
  const candidates=(Array.isArray(models)?models:[]).filter(model=>typeof model?.id==="string"&&model.id&&!model.disabled&&model.available!==false);
  const assessments=candidates.map(model=>{
    const capabilityResult=capability(model,task,reasoningEffort);
    const history=measured(model,metrics,workload,pricing,verifiedWorkload);
    return {model,capability:capabilityResult,history,estimate:estimate(model,pricing,task,history,model.id===currentModelId)};
  });
  const result=(entry,options={})=>{
    const suggested=entry?.model.reasoningEfforts?.includes({FAST:"low",STANDARD:"medium",DEEP:"high",CRITICAL:"high"}[route])
      ?{FAST:"low",STANDARD:"medium",DEEP:"high",CRITICAL:"high"}[route]:null;
    return {version,route,risk,modelId:entry?.model.id??options.invalidId??null,
      reasoningEffort, reasoningSuggestion:options.runnable===false?null:suggested,
      reasons,estimate:entry?.estimate??null,verification:verification[route],
      needsApproval:needApproval,agentCount:1,
      ...(entry?.history?.verified?{observations:{schemaVersion:1,samples:entry.history.samples,verifiedSuccessRate:entry.history.success,
        verifiedSuccessLower:entry.history.lower,p75LatencyMs:entry.history.latencyMs}}:{}),
      runnable:options.runnable??Boolean(entry?.capability.ok)};
  };
  if(modelId!==undefined&&modelId!==null){
    const pinned=assessments.find(item=>item.model.id===modelId);
    if(!pinned){reasons.push("pinned_model_unavailable");return result(null,{invalidId:modelId,runnable:false});}
    if(!pinned.capability.ok){reasons.push(pinned.capability.reason);return result(pinned,{runnable:false});}
    reasons.push("explicit_model_preserved");
    if(reasoningEffort!==undefined)reasons.push("explicit_reasoning_preserved");
    return result(pinned);
  }
  const eligible=assessments.filter(item=>item.capability.ok);
  // No automatic funding migration, no automatic move to unknown rates. A
  // caller-provided active model may continue under its existing policy only.
  const baseline=eligible.find(item=>item.model.id===currentModelId)??eligible.find(item=>item.model.id===fallbackModelId);
  if(!baseline){reasons.push("no_verified_baseline");return result(null,{runnable:false});}
  if(!allowModelChange||needApproval||route==="DEEP"||pricing?.mode!=="subscription"&&pricing?.mode!=="payg"){
    reasons.push("kept_baseline");return result(baseline);
  }
  if(!baseline.history||!baseline.estimate||task.recentModelSwitch===true){
    reasons.push(task.recentModelSwitch===true?"switch_cooldown":"insufficient_comparable_evidence");return result(baseline);
  }
  const old=baseline.history;
  const comparableCost=entry=>!old.verified?entry.estimate.expectedTotal:entry===baseline?
    entry.estimate.verifiedModelCost:Math.max(entry.estimate.amount,entry.estimate.verifiedModelCost);
  const alternatives=eligible.filter(item=>{
    if(item===baseline||!item.capability.contextVerified||!item.history||!item.estimate)return false;
    const h=item.history;
    // Do not down-route on rate alone; require same-workload observed quality,
    // a materially lower projected total, and no known latency regression.
    if(h.verified!==old.verified)return false;
    const reference=comparableCost(baseline), proposed=comparableCost(item);
    if(h.success<Math.max(old.success,0.8)||h.verified&&(h.lower<Math.max(old.lower,0.7))||!reference||proposed===null||!(proposed<reference))return false;
    if(!h.latencyMs||!old.latencyMs||h.latencyMs>old.latencyMs*1.1)return false;
    if(preference==="speed")return proposed<=reference&&h.latencyMs<=old.latencyMs*0.8;
    const gain=preference==="economy"?0.15:0.25;
    return proposed<=reference*(1-gain);
  });
  alternatives.sort((a,b)=>(preference==="speed"?a.history.latencyMs-b.history.latencyMs:0)||
    comparableCost(a)-comparableCost(b)||(a.model.id<b.model.id?-1:a.model.id>b.model.id?1:0));
  if(!alternatives.length){reasons.push("kept_cache_and_quality_baseline");return result(baseline);}
  reasons.push(preference==="speed"?"observed_lower_latency":old.verified?"verified_model_cost_advantage":"observed_total_cost_advantage");
  return result(alternatives[0]);
}

