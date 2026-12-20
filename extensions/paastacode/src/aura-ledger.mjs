import {createHash,randomUUID} from "node:crypto";
import {mkdir,open,readFile,rename,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {nativeUsage} from "./conversation-context.mjs";
import {modelForPricing,asCredits} from "../web/credit-pricing.js";
import {estimateModelCost} from "../web/model-cost.js";

import {toolArgumentIssue} from "../web/model-issue.js";
export const AURA_LEDGER_VERSION=1;
const requestPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nativeId=/^msg_[a-z0-9]{1,120}$/i,sessionId=/^ses_[a-z0-9]{1,120}$/i;
const modelsId=/^[\p{L}\d._:/-]{1,240}$/u;
const allowed=(value,values)=>values.includes(value)?value:null;
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const safeText=(value,max=1024)=>typeof value==="string"&&value.length>0&&value.length<=max;
const number=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const rate=value=>((typeof value==="string"&&value.trim()!=="")||typeof value==="number")&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
const statuses=["reserved","submitted","running","completed","failed","cancelled","interrupted","uncertain"];
const terminal=["completed","failed","cancelled","interrupted"];
const pending=status=>!terminal.includes(status);
const steps=new Map([
  ["reserved",["submitted","running","failed","cancelled","interrupted","uncertain"]],
  ["submitted",["running","failed","cancelled","interrupted","uncertain"]],
  ["uncertain",["running","failed","cancelled","interrupted"]],
  ["running",["failed","cancelled","interrupted","uncertain"]],
]);
const queues=new Map();
function serial(file,work){
  const next=(queues.get(file)||Promise.resolve()).catch(()=>{}).then(work);
  queues.set(file,next);
  return next.finally(()=>{if(queues.get(file)===next)queues.delete(file);});
}
function invalid(){return new Error("شناسه یا نسخهٔ ثبت اجرای AURA معتبر نیست.");}
function scopePart(value){if(!safeText(value,8192))throw invalid();return value;}
async function load(file){
  let raw;
  try{raw=await readFile(file,"utf8");}catch(e){if(e.code==="ENOENT")return {version:AURA_LEDGER_VERSION,runs:[]};throw e;}
  let doc;
  try{doc=JSON.parse(raw);}catch{throw invalid();}
  if(doc?.version!==AURA_LEDGER_VERSION||!Array.isArray(doc.runs)||doc.runs.some(run=>!requestPattern.test(run?.id||"")||!statuses.includes(run.status)||typeof run.key!=="string"))throw invalid();
  return doc;
}
async function save(directory,file,value){
  await mkdir(directory,{recursive:true,mode:0o700});
  const temp=file+"-"+randomUUID()+".tmp";
  let handle;
  try{
    handle=await open(temp,"wx",0o600);await handle.writeFile(JSON.stringify(value),"utf8");await handle.sync();await handle.close();handle=null;
    await rename(temp,file);
  }finally{if(handle)await handle.close().catch(()=>{});await rm(temp,{force:true}).catch(()=>{});}
}
function transition(run,status,now){
  if(run.status===status)return;
  run.status=status;
  run.events??=[];
  run.events.push({status,at:now});
  if(run.events.length>32)run.events.splice(1,run.events.length-32);
}
function redact(run){
  const {key,anchor,root,nativePrompt,...rest}=run;
  return structuredClone(rest);
}
function catalogRate(sum,model,pricing){
  const rated=modelForPricing(model,pricing),unit=pricing?.mode==="subscription"?"credits":pricing?.mode==="payg"?"toman":null;
  if(!rated||!unit||sum.cacheWriteTokens>0)return {value:null,unit};
  const output=rate(rated.output_toman_per_million),input=rate(rated.input_toman_per_million),cache=rate(rated.cache_read_toman_per_million);
  const {total}=estimateModelCost({input,output,cache},{input:sum.inputTokens,output:sum.outputTokens,cached:sum.cachedInputTokens,runs:1});
  if(!Number.isFinite(total))return {value:null,unit};
  const amount=unit==="credits"?asCredits(total):total;
  const cached=input!==null&&cache!==null?sum.cachedInputTokens*Math.max(0,input-cache)/1e6:null;
  return {value:amount,unit,cacheSaving:unit==="credits"?asCredits(cached):cached,
    tariff:hash([rated.id,input,output,cache,unit])};
}
function normalizedModel(message){
  const value=message?.info?.modelID;
  return typeof value==="string"&&modelsId.test(value)?value:null;
}
export function collectAuraUsage(replies,{models=[],pricing}={}){
  const usage={modelCallsObserved:0,modelCallsWithUsage:0,inputTokens:0,outputTokens:0,cachedInputTokens:0,cacheWriteTokens:0,reasoningTokens:0,
    toolCalls:0,toolStates:{completed:0,error:0,running:0,pending:0,unknown:0},compactions:0,estimatedCost:null,billedCost:null,currency:null,cacheSavingEstimate:null,pricingVersion:null};
  const toolIds=new Set(),tariffs=new Set();
  let total=0,savings=0,ratedCalls=0,pricedCache=0;
  for(const reply of replies){
    if(reply?.info?.role!=="assistant")continue;
    if(reply.info.summary===true)usage.compactions++;
    const parts=Array.isArray(reply.parts)?reply.parts:[];
    for(const [index,part] of parts.entries())if(part?.type==="tool"){
      const id=typeof part.callID==="string"?part.callID:(part.id??reply.info.id+":"+index);
      if(toolIds.has(id))continue;
      toolIds.add(id);usage.toolCalls++;
      const status=toolArgumentIssue(part)?"error":allowed(part.state?.status,["completed","error","running","pending"])||"unknown";usage.toolStates[status]++;
    }
    const measuredSteps=parts.filter(part=>part?.type==="step-finish");
    const calls=measuredSteps.length?measuredSteps:[reply.info];
    const model=models.find(row=>row?.id===normalizedModel(reply));
    for(const call of calls){
      if(!measuredSteps.length&&!reply.info.time?.completed&&!reply.info.error&&!nativeUsage(call))continue;
      usage.modelCallsObserved++;
      const sum=nativeUsage(call);
      if(!sum)continue;
      usage.modelCallsWithUsage++;
      for(const field of ["inputTokens","outputTokens","cachedInputTokens","cacheWriteTokens","reasoningTokens"])usage[field]+=sum[field];
      const estimate=catalogRate(sum,model,pricing);
      if(estimate.value!==null){total+=estimate.value;ratedCalls++;tariffs.add(estimate.tariff);}
      if(typeof estimate.cacheSaving==="number"){savings+=estimate.cacheSaving;pricedCache++;}
    }
  }
  if(usage.modelCallsWithUsage===0)for(const field of ["inputTokens","outputTokens","cachedInputTokens","cacheWriteTokens","reasoningTokens"])usage[field]=null;
  if(usage.modelCallsObserved>0&&ratedCalls===usage.modelCallsObserved){
    usage.currency=pricing.mode==="subscription"?"credits":"toman";usage.estimatedCost=total;
    usage.pricingVersion=hash([...tariffs].sort());
  }
  if(usage.modelCallsObserved>0&&pricedCache===usage.modelCallsObserved)usage.cacheSavingEstimate=savings;
  return usage;
}
const isUser=message=>message?.info?.role==="user"&&nativeId.test(message.info.id||"");
const isHandoff=message=>isUser(message)&&message.parts?.some(part=>part?.type==="text"&&part.metadata?.aura_handoff===true);
const isPrompt=message=>isUser(message)&&Array.isArray(message.parts)&&!isHandoff(message)&&!message.parts.some(part=>part?.type==="compaction")&&message.parts.some(part=>
  part?.type==="file"||part?.type==="text"&&part.synthetic!==true&&typeof part.text==="string"&&!!part.text.trim());
const isLineage=message=>message?.info?.role==="assistant"&&nativeId.test(message.info.parentID||"");
const safeClock=(value,fallback)=>number(value)??fallback;

export class AuraLedger{
  constructor({directory,project,clock=Date.now,staleMs=60000}={}){
    this.directory=resolve(scopePart(directory));this.project=scopePart(project);this.clock=clock;this.staleMs=Math.max(1000,number(staleMs)??60000);
  }
  #file(tenant,session){
    if(typeof session!=="string"||!sessionId.test(session))throw invalid();
    return join(this.directory,hash([this.project,scopePart(tenant),session])+".json");
  }
  async start({tenant,session,requestId,model,effort,mode,route,provider,workload,fundingMode,pricingVersion,baselineIds=[],nativePromptId}={}){
    if(typeof requestId!=="string"||!requestPattern.test(requestId)||typeof model!=="string"||!modelsId.test(model)||!Array.isArray(baselineIds))throw invalid();
    if(nativePromptId!==undefined&&(typeof nativePromptId!=="string"||!nativeId.test(nativePromptId)))throw invalid();
    const file=this.#file(tenant,session);
    return serial(file,async()=>{
      const doc=await load(file),key=hash(requestId.toLowerCase()),seen=doc.runs.find(run=>run.key===key);
      if(seen)return {created:false,run:redact(seen)};
      const active=doc.runs.find(run=>pending(run.status));
      if(active)return {created:false,conflict:true,run:redact(active)};
      const baseline=baselineIds.filter(id=>typeof id==="string"&&nativeId.test(id));
      const run={id:randomUUID(),key,anchor:baseline.length?hash(baseline.at(-1)):null,root:null,
        nativePrompt:nativePromptId?hash(nativePromptId):null,
        model,effort:allowed(effort,["minimal","low","medium","high","xhigh","max","ultra"]),
        mode:allowed(mode,["build","plan","auto"]),provider:allowed(provider,["paasta","paasta-responses"]),
        route:allowed(route,["FAST","STANDARD","DEEP","CRITICAL"]),
        workload:typeof workload==="string"&&/^aura-1\|[a-zA-Z0-9,|]{7,120}$/.test(workload)?workload:null,
        fundingMode:allowed(fundingMode,["subscription","payg"]),
        sendPricingVersion:typeof pricingVersion==="string"&&/^[a-f0-9]{64}$/.test(pricingVersion)?pricingVersion:null,status:"reserved",
        createdAt:this.clock(),submittedAt:null,startedAt:null,finishedAt:null,durationMs:null,usage:null,
        errorClass:null};
      run.events=[{status:"reserved",at:run.createdAt}];
      doc.runs.push(run);
      await save(this.directory,file,doc);return {created:true,run:redact(run)};
    });
  }
  async mark({tenant,session,id,status,errorClass}={}){
    if(typeof id!=="string"||!requestPattern.test(id)||!statuses.includes(status))throw invalid();
    const file=this.#file(tenant,session);
    return serial(file,async()=>{
      const doc=await load(file),run=doc.runs.find(value=>value.id===id);
      if(!run)return null;
      if(!steps.get(run.status)?.includes(status))return redact(run);
      const now=this.clock();transition(run,status,now);
      if(status==="submitted")run.submittedAt=now;
      if(status==="running")run.startedAt??=now;
      if(terminal.includes(status)){run.finishedAt=now;run.durationMs=Math.max(0,now-(run.startedAt??run.submittedAt??run.createdAt));}
      run.errorClass=allowed(errorClass,["model","rate-limit","network","tool","permission","context","budget","interrupted","unknown"]);
      await save(this.directory,file,doc);
      return redact(run);
    });
  }
  async observe({tenant,session,messages,busy,models,pricing,recovered=false}={}){
    if(!Array.isArray(messages)||typeof busy!=="boolean")throw invalid();
    const file=this.#file(tenant,session);
    return serial(file,async()=>{
      const doc=await load(file),run=doc.runs.find(value=>pending(value.status));
      if(!run)return null;
      const before=JSON.stringify(run),now=this.clock();
      const indexed=messages.flatMap(message=>nativeId.test(message?.info?.id||"")?[[hash(message.info.id),message]]:[]);
      const anchorIndex=run.anchor?indexed.findIndex(([value])=>value===run.anchor):-1;
      const anchorAvailable=!run.anchor||anchorIndex>=0;
      const tail=anchorAvailable?indexed.slice(anchorIndex+1):[];
      // Prefer an engine-supported exact prompt ID. Otherwise bind only to a single
      // genuine new user prompt; distinct candidates are ambiguous, never guessed.
      const candidates=tail.filter(([,message])=>isPrompt(message)&&safeClock(message.info.time?.created,run.createdAt)>=run.createdAt-3000);
      const root=run.root||run.nativePrompt;
      const bound=root?indexed.find(([id,message])=>id===root&&isPrompt(message)):
        candidates.length===1?candidates[0]:null;
      if(bound){
        run.root=bound[0];
        const id=bound[1].info.id,start=messages.indexOf(bound[1]);
        const children=new Set([id]);const replies=[];
        for(const entry of messages.slice(start+1)){
          if(isPrompt(entry))break;
          if(isHandoff(entry)||isUser(entry)&&entry.parts?.some(part=>part?.type==="compaction"||part?.type==="text"&&part.synthetic===true&&part.metadata?.compaction_continue===true))children.add(entry.info.id);
          if(isLineage(entry)&&children.has(entry.info.parentID))replies.push(entry);
        }
        run.startedAt??=safeClock(bound[1].info.time?.created,run.submittedAt??run.createdAt);
        transition(run,"running",now);run.errorClass=null;
        if(replies.length)run.usage=collectAuraUsage(replies,{models,pricing});
        const latest=replies.at(-1)?.info;
        if(!busy&&latest?.time?.completed&&latest.summary!==true){
          if(latest.error||latest.finish==="length"){
            transition(run,"failed",now);run.errorClass=latest.finish==="length"?"context":"model";
          }else if(!["tool-calls","unknown"].includes(latest.finish))transition(run,"completed",now);
          if(terminal.includes(run.status)){
            run.finishedAt=safeClock(latest.time.completed,now);
            run.durationMs=Math.max(0,run.finishedAt-run.startedAt);
          }
        }
      }
      if(!busy&&pending(run.status)&&(recovered||now-run.createdAt>=this.staleMs)&&(!bound||!run.usage||run.status==="running")){
        // No demonstrated completion. This becomes an explicit interruption, never retried.
        transition(run,"interrupted",now);run.errorClass="interrupted";run.finishedAt=now;run.durationMs=Math.max(0,now-(run.startedAt??run.createdAt));
      }
      if(before!==JSON.stringify(run))await save(this.directory,file,doc);
      return redact(run);
    });
  }
  async findRequest({tenant,session,requestId}={}){
    if(typeof requestId!=="string"||!requestPattern.test(requestId))throw invalid();
    const file=this.#file(tenant,session),key=hash(requestId.toLowerCase());
    return serial(file,async()=>{
      const run=(await load(file)).runs.find(value=>value.key===key);
      return run?redact(run):null;
    });
  }
  async recordReceipt({tenant,session,id,receipt}={}){
    const amount=receipt?.observedBilledToman;
    if(!requestPattern.test(id||"")||!Number.isSafeInteger(amount)||amount<0||
       !Number.isSafeInteger(receipt.dispatched)||receipt.dispatched<1||!Number.isSafeInteger(receipt.captured)||
       !Number.isSafeInteger(receipt.settled)||receipt.settled<1||receipt.dispatched<receipt.captured||receipt.captured<receipt.settled)throw invalid();
    const file=this.#file(tenant,session);
    return serial(file,async()=>{
      const doc=await load(file),run=doc.runs.find(x=>x.id===id);
      if(!run||!["completed","failed","cancelled","interrupted"].includes(run.status)||run.receipt?.settled>=receipt.settled)return run?redact(run):null;
      run.receipt={status:"observed",observedBilledToman:amount,dispatched:receipt.dispatched,captured:receipt.captured,settled:receipt.settled};
      await save(this.directory,file,doc);return redact(run);
    });
  }
  async evidenceAnchor({tenant,session,id,messages}={}){
    if(typeof id!=="string"||!requestPattern.test(id)||!Array.isArray(messages))throw invalid();
    const file=this.#file(tenant,session);
    return serial(file,async()=>{
      const run=(await load(file)).runs.find(value=>value.id===id);
      if(!run?.root)return null;
      return messages.find(message=>isPrompt(message)&&hash(message.info.id)===run.root)?.info.id??null;
    });
  }
  async list({tenant,session}={}){
    const file=this.#file(tenant,session);
    return serial(file,async()=>(await load(file)).runs.map(redact).reverse());
  }
}

