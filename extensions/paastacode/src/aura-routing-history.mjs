import {createHash} from "node:crypto";
import {modelForPricing,creditWeight} from "../web/credit-pricing.js";

export const ROUTING_PROFILE_SCHEMA=1;
export const ROUTING_WINDOW_MS=30*24*60*60*1000;
const MAX_INPUT_ROWS=2048,MAX_PER_MODEL=120,MIN_SAMPLES=10;
const idPattern=/^[\p{L}\d._:/-]{1,240}$/u;
const runPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const eff=new Set(["default","none","minimal","low","medium","high","xhigh","max"]);
const validModality=new Set(["image","pdf","audio","video"]);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const nonnegative=(n,limit=1e12)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=limit;
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const rate=value=>((typeof value==="string"&&value.trim()!=="")||typeof value==="number")&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
const unitFor=mode=>mode==="subscription"?"credits":mode==="payg"?"toman":null;

export function routingWorkload({route,mode,effort,modalities=[],estimatedInputTokens,estimatedOutputTokens}={}){
  if(!["FAST","STANDARD"].includes(route)||mode!=="build"||!eff.has(effort??"default")||
    !Array.isArray(modalities)||!integer(estimatedInputTokens)||!integer(estimatedOutputTokens)||
    estimatedInputTokens<1||estimatedOutputTokens<1)return null;
  const normalized=[...new Set(modalities.map(x=>x==="file"?"pdf":x).filter(x=>x!=="text"))].sort();
  if(normalized.some(x=>!validModality.has(x)))return null;
  const bucket=(size,levels)=>levels.find(n=>size<=n);
  const input=bucket(estimatedInputTokens,[256,1000,4000,16000,64000,256000]),output=bucket(estimatedOutputTokens,[256,1000,4000,16000,64000]);
  if(!input||!output)return null;
  return ["aura-1",route,mode,effort??"default",normalized.join(",")||"text",input,output].join("|");
}
const workloadPattern=/^aura-1\|(FAST|STANDARD)\|build\|(default|none|minimal|low|medium|high|xhigh|max)\|(?:text|(?:audio,)?(?:image,)?(?:pdf,)?(?:audio|image|pdf|video))\|(256|1000|4000|16000|64000|256000)\|(256|1000|4000|16000|64000)$/;
const validWorkload=w=>typeof w==="string"&&workloadPattern.test(w);

export function routingPricingVersion(model,pricing){
  const unit=unitFor(pricing?.mode);
  if(!unit||!idPattern.test(model?.id||""))return null;
  if(pricing.mode==="subscription"&&(pricing.active!==true||model.codingSubscription!==true||creditWeight(pricing,model.id)===null))return null;
  const rated=modelForPricing(model,pricing);
  const input=rate(rated?.input_toman_per_million),output=rate(rated?.output_toman_per_million),cache=rate(rated?.cache_read_toman_per_million);
  return input===null||output===null||input+output===0?null:hash([hash([model.id,input,output,cache,unit])]);
}
function evidenceOutcome(evidence,run){
  if(evidence?.schemaVersion!==1||evidence.truncated!==false||!Array.isArray(evidence.checks))return null;
  const decisive=evidence.checks.filter(row=>Number.isInteger(row?.level)&&row.level>=2&&row.level<=5&&
    ["engine","actor"].includes(row.source)&&integer(row.timestamp)&&row.timestamp>=run.createdAt&&row.timestamp<=run.finishedAt);
  if(evidence.status==="PASSED"&&decisive.some(row=>row.status==="PASSED")&&!decisive.some(row=>row.status==="FAILED"))return true;
  if(evidence.status==="FAILED"&&decisive.some(row=>row.status==="FAILED"))return false;
  return null;
}

/**
 * Caller supplies already-authorized ledger/engine observations from one scoped
 * project/tenant only. observedModels lists all attributed assistant calls for
 * this run and contains null if any call's model was missing. fundingMode and
 * pricingVersion are send-time observations, not the current dashboard.
 */
export function verifiedRoutingSample({run,evidence,workload,observedModels,fundingMode,pricingVersion,now=Date.now()}={}){
  if(run?.status!=="completed"||run.mode!=="build"||!runPattern.test(run.id||"")||!idPattern.test(run.model||"")||
    !integer(run.createdAt)||!integer(run.finishedAt)||!integer(now)||run.finishedAt<=run.createdAt||run.finishedAt>now||
    now-run.finishedAt>ROUTING_WINDOW_MS||!integer(run.durationMs)||run.durationMs<1||run.durationMs>24*60*60*1000||
    !validWorkload(workload)||workload.split("|")[1]!==run.route||workload.split("|")[3]!== (run.effort??"default")||
    !Array.isArray(observedModels)||!observedModels.length||observedModels.some(model=>model!==run.model)||
    !unitFor(fundingMode)||typeof pricingVersion!=="string"||!/^[a-f0-9]{64}$/.test(pricingVersion))return null;
  const usage=run.usage;
  if(!integer(usage?.modelCallsObserved)||usage.modelCallsObserved<1||usage.modelCallsObserved!==usage.modelCallsWithUsage||
    usage.pricingVersion!==pricingVersion||usage.currency!==unitFor(fundingMode)||!nonnegative(usage.estimatedCost)||
    !integer(usage.inputTokens)||usage.inputTokens<1||!integer(usage.cachedInputTokens)||usage.cachedInputTokens>usage.inputTokens)return null;
  const succeeded=evidenceOutcome(evidence,run);
  if(succeeded===null)return null;
  return Object.freeze({schemaVersion:ROUTING_PROFILE_SCHEMA,id:run.id,model:run.model,workload,fundingMode,pricingVersion,
    finishedAt:run.finishedAt,latencyMs:run.durationMs,priceEstimate:usage.estimatedCost,cacheRatio:usage.cachedInputTokens/usage.inputTokens,succeeded});
}

const validSample=sample=>sample?.schemaVersion===ROUTING_PROFILE_SCHEMA&&runPattern.test(sample.id||"")&&idPattern.test(sample.model||"")&&
  validWorkload(sample.workload)&&unitFor(sample.fundingMode)&&typeof sample.pricingVersion==="string"&&/^[a-f0-9]{64}$/.test(sample.pricingVersion)&&
  integer(sample.finishedAt)&&integer(sample.latencyMs)&&sample.latencyMs>=1&&sample.latencyMs<=24*60*60*1000&&
  nonnegative(sample.priceEstimate)&&nonnegative(sample.cacheRatio,1)&&typeof sample.succeeded==="boolean";
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.floor(values.length*p))];
const sum=values=>values.reduce((a,b)=>a+b,0);
function wilsonLower(success,total){
  if(!total)return 0;
  const p=success/total,z=1.6448536269514722; // one-sided 95% Wilson lower bound.
  return Math.max(0,(p+z*z/(2*total)-z*Math.sqrt((p*(1-p)+z*z/(4*total))/total))/(1+z*z/total));
}
export function buildRoutingProfile({samples,workload,pricing,models,now=Date.now()}={}){
  const metrics=Object.create(null), result={schemaVersion:ROUTING_PROFILE_SCHEMA,workload:validWorkload(workload)?workload:null,metrics,samples:0};
  if(!result.workload||!unitFor(pricing?.mode)||!Array.isArray(samples)||!Array.isArray(models)||!integer(now))return result;
  const tariffs=new Map(models.flatMap(model=>{
    const fp=routingPricingVersion(model,pricing);return fp?[[model.id,fp]]:[];
  }));
  const grouped=new Map(),seen=new Map(),duplicates=new Set(),accepted=new Set();
  const recent=samples.slice(-MAX_INPUT_ROWS).filter(row=>validSample(row)&&row.workload===workload&&
    row.finishedAt<=now&&now-row.finishedAt<=ROUTING_WINDOW_MS&&row.fundingMode===pricing.mode&&tariffs.get(row.model)===row.pricingVersion);
  // A repeated snapshot of an id never increases its sample count; if two
  // versions disagree, neither is trusted (avoid optimistic replay).
  for(const row of recent){
    const fingerprint=JSON.stringify([row.model,row.workload,row.fundingMode,row.pricingVersion,row.finishedAt,row.latencyMs,row.priceEstimate,row.cacheRatio,row.succeeded]);
    if(seen.has(row.id)&&seen.get(row.id)!==fingerprint)duplicates.add(row.id);
    seen.set(row.id,fingerprint);
  }
  for(const row of recent.sort((a,b)=>b.finishedAt-a.finishedAt||(a.id<b.id?-1:a.id>b.id?1:0))){
    if(duplicates.has(row.id)||accepted.has(row.id))continue;
    accepted.add(row.id);
    const group=grouped.get(row.model)??[];
    if(group.length>=MAX_PER_MODEL)continue;
    group.push(row);grouped.set(row.model,group);
  }
  for(const [model,group] of grouped){
    result.samples+=group.length;
    if(group.length<MIN_SAMPLES)continue;
    const passed=group.filter(row=>row.succeeded).length,total=group.length;
    metrics[model]={workload,samples:total,successRate:passed/total,successLower:wilsonLower(passed,total),
      latencyMs:quantile(group.map(row=>row.latencyMs),0.75), cacheRatio:quantile(group.map(row=>row.cacheRatio),0.25),
      observedCost:sum(group.map(row=>row.priceEstimate))/total,overheadUnit:unitFor(pricing.mode),
      source:"verification-v1",pricingVersion:tariffs.get(model)};
  }
  return result;
}

