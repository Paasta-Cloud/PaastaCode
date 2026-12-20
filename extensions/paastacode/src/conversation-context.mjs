import {modelForPricing,asCredits} from "../web/credit-pricing.js";
import {estimateModelCost,estimateTextTokens} from "../web/model-cost.js";
import {cacheObservation,compactionHeaderEvidence,planContextBudget} from "./context-budget.mjs";

const token=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const positive=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:null;};
const rate=value=>{if(typeof value!=="number"&&!(typeof value==="string"&&value.trim()))return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;};

export function nativeUsage(info){
  const u=info?.tokens,uncached=token(u?.input),cached=token(u?.cache?.read),cacheWrite=token(u?.cache?.write),visible=token(u?.output),reasoning=token(u?.reasoning);
  if(uncached===null||cached===null||cacheWrite===null||visible===null||reasoning===null)return null;
  const inputTokens=uncached+cached+cacheWrite,outputTokens=visible+reasoning;
  // Providers that don't report usage map to an all-zero object in the pinned engine.
  if(inputTokens+outputTokens===0||!Number.isSafeInteger(inputTokens+outputTokens))return null;
  return {inputTokens,outputTokens,cachedInputTokens:cached,cacheWriteTokens:cacheWrite,reasoningTokens:reasoning};
}

function tariff(usage,model,pricing){
  const rates=modelForPricing(model,pricing),billingMode=pricing?.mode||null;
  if(!usage||!rates||!["payg","subscription"].includes(billingMode))return {billingMode,estimatedCost:null};
  // We have the read-cache rate but no verified cache-write tariff for this model.
  if(usage.cacheWriteTokens>0)return {billingMode,estimatedCost:null};
  const estimateToman=estimateModelCost({input:rate(rates.input_toman_per_million),output:rate(rates.output_toman_per_million),
    cache:rate(rates.cache_read_toman_per_million)},{input:usage.inputTokens,output:usage.outputTokens,cached:usage.cachedInputTokens,runs:1}).total;
  return {billingMode,estimatedCost:billingMode==="subscription"?asCredits(estimateToman):estimateToman};
}

export const compactionMarker=message=>message?.parts?.find(part=>part.type==="compaction");
const compactionText=message=>(message?.parts||[]).filter(part=>part.type==="text").map(part=>part.text||"").join("\n");
export function compactionCheckpoints(history,models=[],pricing={}){
  const markers=new Map(),items=[];
  for(const [index,message] of history.entries()){
    const marker=compactionMarker(message);
    if(marker&&message.info?.role==="user"&&/^msg_[A-Za-z0-9]+$/.test(message.info.id||""))markers.set(message.info.id,{marker,index});
    const info=message.info,point=markers.get(info?.parentID);
    if(!point||info.role!=="assistant"||info.summary!==true||!info.time?.completed||info.error||
      info.finish!=="stop"||!compactionText(message).trim())continue;
    const usage=nativeUsage(info);
    items.push({id:info.parentID,summaryId:info.id,index,createdAt:info.time.completed,model:info.modelID||null,automatic:point.marker.auto===true,
      inputTokens:usage?.inputTokens??null,outputTokens:usage?.outputTokens??null,cachedInputTokens:usage?.cachedInputTokens??null,
      providerCost:null,cache:cacheObservation(usage),fidelity:compactionHeaderEvidence(compactionText(message)),
      ...tariff(usage,models.find(model=>model.id===info.modelID),pricing)});
  }
  return items;
}

const estimateString=value=>estimateTextTokens(value.slice(0,200000));
function estimateParts(parts){
  let messages=0,tools=0,attachments=0;
  for(const part of parts||[]){
    if(part.type==="text")messages+=estimateString(part.text||"");
    else if(part.type==="file")attachments+=part.mime?.startsWith("image/")?1500:2000;
    else if(part.type==="tool"){
      const state=part.state||{};
      tools+=estimateString(part.tool||"")+estimateString(JSON.stringify(state.input||{}))+estimateString(String(state.output??state.error??""));
    }
  }
  return {messages,tools,attachments};
}

export function conversationContext(history,{model,models=[],pricing={},busy=false,localRun=null,imported=[]}={}){
  const checkpoints=compactionCheckpoints(history,models,pricing);
  const last=checkpoints.at(-1),start=last?.index??0,active=history.slice(start);
  const counts={messages:0,tools:0,attachments:0};
  for(const item of active){
    const c=estimateParts(item.parts);
    for(const key of Object.keys(counts))counts[key]+=c[key];
  }
  if(!last&&history.length===0)for(const item of imported)counts.messages+=estimateString(item?.text||"");
  let usedTokens=Object.values(counts).reduce((a,b)=>a+b,0),estimated=true, measuredPromptTokens=null,measurement=null;
  const validMeasurement=item=>item.info?.role==="assistant"&&item.info?.summary!==true&&!item.info?.error&&
    item.info?.time?.completed&&item.info.modelID===model?.id&&nativeUsage(item.info);
  const index=active.findLastIndex(validMeasurement);
  if(index>=0){
    const latest=active[index],usage=nativeUsage(latest.info);
    const tail=active.slice(index+1).reduce((sum,item)=>sum+Object.values(estimateParts(item.parts)).reduce((a,b)=>a+b,0),0);
    measuredPromptTokens=usage.inputTokens;measurement=usage;
    // The last provider result measured its own prompt; cached input is included
    // and its new assistant output/tail still occupy space on the next request.
    usedTokens=usage.inputTokens+usage.outputTokens+tail;
    estimated=tail>0;
  }
  const meaningful=history.slice(last?last.index+1:0).some(item=>item.info?.role==="user"&&(item.parts||[]).some(part=>
    part.type==="text"&&!part.synthetic&&part.text?.trim()||part.type==="file"));
  const marker=history.findLast(item=>compactionMarker(item)),summary=marker&&history.findLast(item=>item.info?.summary===true&&item.info.parentID===marker.info?.id);
  const incomplete=marker&&marker.info?.id!==last?.id;
  const contextLimit=positive(model?.context_length),outputReserve=positive(model?.max_output_tokens);
  const unmeasured=planContextBudget({contextLimit,outputReserve,usedTokens,toolTokens:counts.tools,busy});
  // Seeing little headroom after two compactions is diagnostic only. This
  // intentionally doesn't treat different-model usage as the same context.
  let pressureAfterCompaction=0;
  if(unmeasured.availableInputBudget!==null)for(let i=checkpoints.length-1;i>=Math.max(0,checkpoints.length-2);i--){
    const point=checkpoints[i];
    if(point.model!==model?.id)break;
    const items=history.slice(point.index+1,checkpoints[i+1]?.index??history.length);
    const next=items.find(validMeasurement);
    const usage=nativeUsage(next?.info);
    if(!usage||usage.inputTokens+usage.outputTokens<unmeasured.availableInputBudget)break;
    pressureAfterCompaction++;
  }
  const planning=planContextBudget({contextLimit,outputReserve,usedTokens,toolTokens:counts.tools,busy,pressureAfterCompaction});
  return {auto:true,usedTokens:Number.isFinite(usedTokens)?usedTokens:null,contextLimit,
    outputReserve,estimated,model:model?.id||null,measuredPromptTokens,breakdown:counts,planning,
    pressureAfterCompaction,cache:cacheObservation(measurement),
    status:localRun==="compacting"||busy&&incomplete&&!summary?.info?.time?.completed?"compacting":incomplete||localRun==="failed"?"failed":"idle",
    checkpoints:checkpoints.toReversed().map(({index,...item})=>item),canCompact:!!model&&meaningful&&!busy&&localRun!=="compacting"};
}
