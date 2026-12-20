
import {randomUUID} from "node:crypto";
import {estimateTextTokens} from "../web/model-cost.js";
import {decideAuraRoute} from "./aura-router.mjs";
import {buildRoutingProfile,routingWorkload} from "./aura-routing-history.mjs";

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const auraKey=value=>{
  if(value===undefined)return randomUUID();
  if(typeof value!=="string"||!uuid.test(value))throw new Error("شناسهٔ اجرای AURA معتبر نیست.");
  return value;
};
export function engineProvider(model,effort){
  return effort!==undefined&&model.reasoningTransport==="responses"?"paasta-responses":"paasta";
}
// The Paasta catalogue exposes both Chat and Responses, while the tool loop
// is owned by the embedded engine. No provider or billing mutation here.
export function openCodeAdapter(runtime){
  return Object.freeze({
    submit({session,agent,model,effort,parts}){
      return runtime.call("/session/"+session+"/prompt_async",{method:"POST",
        body:{agent,model:{providerID:engineProvider(model,effort),modelID:model.id},
          ...(effort===undefined?{}:{variant:"paasta-effort-"+effort}),parts}});
    }
  });
}
export function analyzeAuraTask(text){
  const words=String(text||"").slice(0,8000).normalize("NFKC");
  const sensitive=/(?:payment|authentication|credentials?|permissions?|database migration|صورتحساب|پرداخت|احراز هویت|دسترسی|مهاجرت پایگاه داده)/iu.test(words);
  const files=new Set([...words.matchAll(/[a-z0-9._/-]+\.(?:js|jsx|mjs|ts|tsx|css|html|py|go|rs|php|json|md)\b/ig)].map(x=>x[0]));
  const separate=/(?:independent tasks|in parallel|separate worktrees|کارهای مستقل|جداگانه و موازی|به صورت موازی|به‌صورت موازی)/iu.test(words);
  const intentionalTeam=/(?:team|workers|agents|تیم|ایجنت|عامل)/iu.test(words);
  const splitSignals=files.size>=2||words.split("\n").filter(line=>/^\s*(?:\d+[.)]|[-*])\s+\S/u.test(line)).length>=2;
  const complex=files.size>=5||separate&&splitSignals||/(?:end.to.end refactor|multi.service migration|بازنویسی چند بخش|مهاجرت معماری)/iu.test(words);
  const small=words.length<250&&/(?:typo|rename (?:the )?label|change (?:the )?copy|غلط املایی|تغییر متن دکمه|اصلاح لیبل)/iu.test(words);
  return {risk:sensitive?"elevated":"normal",complexity:complex?"deep":small&&!sensitive?"small":"standard",
    affectedFiles:files.size||undefined,teamCandidate:!sensitive&&separate&&intentionalTeam&&splitSignals};
}
export function advisor({text,model,effort,models,pricing,parts=[],compare=false,mode="build",samples=[]}){
  const modalities=[...new Set(parts.filter(p=>p.type==="file").map(p=>p.mime==="application/pdf"?"file":"image"))];
  const embedded=parts.reduce((sum,p)=>sum+(p.type==="text"?estimateTextTokens(p.text||""):p.mime==="application/pdf"?2000:1500),0);
  const signals=analyzeAuraTask(text);
  const task={...signals,text,modalities,requiresTools:true,estimatedInputTokens:estimateTextTokens(text)+embedded,estimatedOutputTokens:1200,mode};
  const common={models,pricing,modelId:compare?undefined:model.id,
    fallbackModelId:model.id,currentModelId:model.id,reasoningEffort:effort,allowModelChange:compare};
  const first=decideAuraRoute({...common,task});
  const workload=routingWorkload({...task,route:first.route,effort});
  if(!compare||!workload)return {...first,workload,samples:0,teamCandidate:signals.teamCandidate&&!first.needsApproval};
  const profile=buildRoutingProfile({samples,workload,pricing,models});
  return {...decideAuraRoute({...common,task:{...task,workload},metrics:profile.metrics}),workload,samples:profile.samples};
}
export function runTrace(history,anchor){
  const start=anchor?history.findIndex(m=>m.info?.id===anchor):-1;
  if(start<0)return {bounded:[],models:[]};
  const end=history.findIndex((m,index)=>index>start&&m.info?.role==="user"&&m.parts?.some(part=>
    part.type==="file"||part.type==="text"&&!part.synthetic&&part.metadata?.aura_handoff!==true&&part.text?.trim()));
  const bounded=history.slice(start,end<0?undefined:end),parents=new Set([anchor]),models=[];
  for(const entry of bounded.slice(1)){
    if(entry.info?.role==="user"&&entry.parts.some(p=>p.type==="compaction"||p.metadata?.aura_handoff===true||p.synthetic&&p.metadata?.compaction_continue===true))parents.add(entry.info.id);
    if(entry.info?.role==="assistant"&&parents.has(entry.info.parentID))models.push(entry.info.modelID??null);
  }
  return {bounded,models};
}
export const auraMarkError=error=>{
  // A definite HTTP rejection need not be retried by this process either.
  // Timeouts and unknown engine errors are ambiguous, not evidence of failure.
  const status=Number(error?.status);
  return Number.isInteger(status)&&status>=400&&status<500&&status!==408&&status!==429?"failed":"uncertain";
};

