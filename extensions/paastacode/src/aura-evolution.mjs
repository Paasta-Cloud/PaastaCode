import {createHash,randomUUID,randomInt} from "node:crypto";
import {join} from "node:path";
import {readPrivate,writePrivate} from "./account.mjs";
import {projectEvolutionTrace,evolutionSuggestions} from "./aura-evolution-observe.mjs";
import {evolutionDataset,runEvolutionLab} from "./aura-evolution-lab.mjs";

const SCHEMA=1, DAY=86_400_000, DAYS=30, MAX_TRACES=150, MAX_RUNS=30;
const openStatus=new Set(["queued","running"]);
const traceStatus=new Set(["completed","failed","cancelled","interrupted","uncertain"]);
const scopeName=(project,owner)=>createHash("sha256").update(JSON.stringify([project,owner])).digest("hex");
const fail=(message,status)=>Object.assign(new Error(message),{status});
const policyVersions=Object.freeze([
  Object.freeze({id:"local-baseline",version:1,parent:null,status:"LAB_BASELINE",strategy:"eager"}),
  Object.freeze({id:"local-candidate",version:1,parent:"local-baseline@1",status:"LAB_ONLY",strategy:"required-key-retrieval"}),
]);

export class AuraEvolution{
  #directory;#project;#tail=Promise.resolve();#owner=null;#active=null;#closed=false;#run;#now;#cache=new Map();
  constructor({directory,project,run=runEvolutionLab,clock=Date.now}){
    this.#directory=directory;this.#project=project;this.#run=run;this.#now=clock;
  }
  #serial(fn){const next=this.#tail.then(fn,fn);this.#tail=next.catch(()=>{});return next;}
  #file(owner){return join(this.#directory,scopeName(this.#project,owner)+".json");}
  #clearCache(){this.#cache.clear();}
  async #save(owner,data){
    await writePrivate(this.#file(owner),data);
    this.#cache.clear();this.#cache.set(owner,data);
  }
  async #get(owner){
    if(this.#cache.has(owner))return this.#cache.get(owner);
    const raw=await readPrivate(this.#file(owner));
    if(raw&&(raw.version!==SCHEMA||!Array.isArray(raw.runs)||!Array.isArray(raw.traces)))throw fail("نسخهٔ سوابق آزمایشگاه قابل خواندن نیست.",503);
    const from=this.#now()-DAYS*DAY;
    const runs=(raw?.runs??[]).filter(row=>row.at>=from).slice(0,MAX_RUNS);
    const traces=(raw?.traces??[]).filter(row=>row.at>=from).slice(0,MAX_TRACES);
    let expired=Boolean(raw&&(raw.runs.length!==runs.length||raw.traces.length!==traces.length));
    for(const row of runs)if(openStatus.has(row.status)&&row.id!==this.#active?.id){
      row.status="interrupted";row.finishedAt=this.#now();row.result=null;expired=true;
    }
    const review=raw?.review&&raw.review.at>=from?raw.review:null;
    if(raw?.review&&!review)expired=true;
    const data={version:SCHEMA,runs,traces,review};
    if(expired)await this.#save(owner,data);
    else{this.#cache.clear();this.#cache.set(owner,data);}
    return data;
  }
  #current(data){
    const from=this.#now()-DAYS*DAY;
    return {runs:data.runs.filter(row=>row.at>=from).slice(0,MAX_RUNS),traces:data.traces.filter(row=>row.at>=from).slice(0,MAX_TRACES),review:data.review?.at>=from?data.review:null};
  }
  async list(owner){return this.#serial(async()=>{
    const data=await this.#get(owner),recent=this.#current(data);
    if(recent.runs.length!==data.runs.length||recent.traces.length!==data.traces.length||recent.review!==data.review)await this.#save(owner,{version:SCHEMA,...recent});
    return structuredClone({enabled:true,dataset:evolutionDataset,runs:recent.runs,traces:recent.traces,
      suggestions:evolutionSuggestions(recent.traces),review:recent.review,policies:policyVersions,promotion:{available:false,reason:"LOCAL_FIXTURES_ONLY"},
      scope:"local-workspace",retentionDays:DAYS});
  });}
  record(owner,run,options){
    if(!run?.id||!traceStatus.has(run.status)||this.#closed)return Promise.resolve(false);
    const trace=projectEvolutionTrace(run,options);
    if(!trace?.id)return Promise.resolve(false);
    return this.#serial(async()=>{
      if(this.#closed)return false;
      const data=await this.#get(owner),recent=this.#current(data),previous=recent.traces.find(row=>row.id===trace.id);
      if(!Number.isFinite(trace.at)||trace.at<this.#now()-DAYS*DAY||JSON.stringify(previous)===JSON.stringify(trace))return false;
      await this.#save(owner,{version:SCHEMA,...recent,traces:[trace,...recent.traces.filter(row=>row.id!==trace.id)]
        .sort((a,b)=>b.at-a.at).slice(0,MAX_TRACES)});return true;
    });
  }
  saveReview(owner,{recommendedId,modelId,guard=()=>true}={}){
    return this.#serial(async()=>{
      if(this.#closed||!guard())throw fail("حساب فعال تغییر کرده است.",409);
      const data=await this.#get(owner),recent=this.#current(data);
      if(this.#closed||!guard())throw fail("حساب فعال تغییر کرده است.",409);
      const proposals=evolutionSuggestions(recent.traces),selected=proposals.find(x=>x.id===recommendedId);
      if(!selected||typeof modelId!=="string"||!/^[-a-zA-Z0-9._:/]{1,160}$/.test(modelId))
        throw fail("شواهد یا نتیجهٔ بازبینی دیگر معتبر نیست.",409);
      const review={recommendedId:selected.id,modelId,at:this.#now(),evidenceCount:selected.evidenceCount};
      await this.#save(owner,{version:SCHEMA,...recent,review});
      return review;
    });
  }
  start(owner,{guard=()=>true}={}){
    return this.#serial(async()=>{
      if(this.#closed||!guard())throw fail("حساب فعال تغییر کرده است.",409);
      if(this.#active)throw fail("یک آزمایش محلی در حال اجراست.",409);
      const data=await this.#get(owner);
      if(this.#closed||!guard())throw fail("حساب فعال تغییر کرده است.",409);
      const id=randomUUID(),controller=new AbortController(),seed=randomInt(1,2**31);
      const job={id,controller,done:null};
      const row={id,at:this.#now(),status:"running",finishedAt:null,result:null,seed,concurrency:4,
        datasetVersion:evolutionDataset.version,baselineVersion:"e01-eager-fixture-v1",candidateVersion:"e01-relevance-fixture-v1",
        environment:{platform:process.platform,arch:process.arch,node:process.versions.node},providerCalls:0,providerCostToman:0};
      this.#active=job;this.#owner=owner;
      try{await this.#save(owner,{version:SCHEMA,...this.#current(data),runs:[row,...this.#current(data).runs].slice(0,MAX_RUNS)});}
      catch(error){this.#active=null;this.#owner=null;throw error;}
      if(!guard()||this.#closed)controller.abort("interrupted");
      job.done=Promise.resolve().then(()=>controller.signal.aborted?null:this.#run({signal:controller.signal,concurrency:4,seed}))
        .then(result=>this.#finish(owner,row,controller.signal.aborted?controller.signal.reason:result?.aborted?"interrupted":"completed",result),
          ()=>this.#finish(owner,row,controller.signal.aborted?controller.signal.reason:"failed",null))
        .catch(()=>{this.#clearCache();}).finally(()=>{if(this.#active===job){this.#active=null;this.#owner=null;}});
      return {id,status:"running"};
    });
  }
  async #finish(owner,row,status,result){
    return this.#serial(async()=>{
      const data=await this.#get(owner),recent=this.#current(data);
      const signal=this.#active?.id===row.id?this.#active.controller.signal:null;
      if(signal?.aborted)status=signal.reason;
      const finished={...row,status,finishedAt:this.#now(),result:status==="completed"?result:null};
      await this.#save(owner,{version:SCHEMA,...recent,runs:recent.runs.map(run=>run.id===row.id?finished:run)});
    });
  }
  cancel(owner,id){
    if(!this.#active||id!==this.#active.id||owner!==this.#owner)throw fail("آزمایش در حال اجرا پیدا نشد.",404);
    this.#active.controller.abort("cancelled");return {id,status:"cancelling"};
  }
  interrupt(){this.#active?.controller.abort("interrupted");this.#clearCache();}
  async close(){
    this.#closed=true;this.interrupt();await this.#tail;await this.#active?.done;await this.#tail;
  }
}

