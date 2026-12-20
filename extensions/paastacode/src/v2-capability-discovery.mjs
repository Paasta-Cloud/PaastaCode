
import {buildUnifiedCapabilityRegistry,resolveCapabilityDetails} from "./unified-capability-registry.mjs";
import {readTrustedV2Skill} from "./opencode-v2-bundled-skills.mjs";
const langCue=[
 [/(?:\btest plans?\b|\btest cases?\b|سناریوی تست|تولید تست|تست بنویس)/iu,["test-generation","task-planning","self-verification"]],
 [/(?:\b(?:review|audit)\b|بازبینی کد|بررسی امنیت)/iu,["code-review","security-audit","self-verification"]],
 [/(?:\b(?:debug|traceback|regression|error recovery)\b|باگ|خطایابی|رفع خطا)/iu,["debugging","error-recovery","self-verification"]],
 [/(?:\b(?:refactor|refactoring)\b|بازآرایی)/iu,["refactoring","test-generation","code-review"]],
 [/(?:\b(?:deploy|kubernetes|helm|prometheus|docker|systemd|ci.cd)\b|دیپلوی|استقرار)/iu,["ci-cd-automation","kubernetes-operations","docker-operations","helm-deployment","prometheus-observability","systemd-management"]],
 [/(?:\b(?:research|documentation|docs|sources)\b|تحقیق|مستندات|منابع)/iu,["documentation-retrieval","technical-research","web-research"]],
 [/(?:\b(?:tools|skills|mcp|capabilities)\b|اسکیل|مهارت|قابلیت|ابزار)/iu,["tool-discovery","tool-selection","safe-execution"]],
];
function promptClean(s){return String(s??"").replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g," ").replace(/[\u200c\u200d]/g," ").trim().slice(0,480);}
const proofMap=new WeakMap();
export function prepareCapabilityDiscovery({text,state,registry,requireSignal=false}={}){
 const q=promptClean(text),request=/^\/discover(?:\s|$)/i.test(q),suggested=[...new Set(langCue.filter(([re])=>re.test(q)).flatMap(([,ids])=>ids))];
 if(!q||requireSignal&&!request&&!suggested.length)return null;
 const app=registry??buildUnifiedCapabilityRegistry({integrationState:state,scoped:true});
 const words=q.toLowerCase().split(/[\s,،.?!؟:/]+/).filter(w=>w.length>=4).slice(0,28);
 const ranked=app.entries.map(row=>{
   const hay=[row.id,row.name,row.description].join(" ").toLowerCase();
   const order=suggested.indexOf(row.id);
   const score=(order>=0?40-order:0)+words.reduce((n,w)=>n+Number(hay.includes(w)),0);
   return {row,score};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.row.id.localeCompare(b.row.id));
 const picks=(ranked.length?ranked.map(x=>x.row):app.entries.filter(x=>x.type==="native_tool")).slice(0,8).map(x=>x.id);
 if(!picks.length)return null;
 const value=Object.freeze({ids:Object.freeze(picks)});proofMap.set(value,{registry:app,state});return value;
}
export function lookupCapabilityDiscovery(proof,args={}){
 const scope=proofMap.get(proof);
 if(!scope||!args||typeof args!=="object"||Array.isArray(args))return {code:"capability-not-available"};
 const keys=Object.keys(args);
 if(!keys.length)return {code:"capability-shortlist",entries:proof.ids.map(id=>resolveCapabilityDetails(scope.registry,id)).filter(Boolean)
    .map(({id,name,type,description,availability,health_status})=>({id,name,type,description,availability,health_status}))};
 if(keys.length!==1||keys[0]!=="id"||typeof args.id!=="string"||!proof.ids.includes(args.id))
    return {code:"capability-outside-shortlist"};
 const option=resolveCapabilityDetails(scope.registry,args.id,{includeInputSchema:true});
 if(!option)return {code:"capability-not-available"};
 const skill=option.type==="skill"&&option.availability!=="disabled"?readTrustedV2Skill(scope.state,args.id):null;
 return {code:"capability-details",data:option,...(skill?{guidance:skill.guidance}:{}),notice:"Capability detail does not grant execution."};
}
