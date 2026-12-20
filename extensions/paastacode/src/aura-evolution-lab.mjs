import {Worker} from "node:worker_threads";
import {performance} from "node:perf_hooks";
import {arch,platform} from "node:os";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {evolutionDataset,labFixtures,verifyFixture} from "./aura-evolution-dataset.mjs";

export {evolutionDataset};
const workerUrl=new URL("./aura-evolution-lab-worker.mjs",import.meta.url);
const taskTimeoutMs=2500,runTimeoutMs=45000;
const randomFrom=seed=>()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
function shuffled(values,random) {
  const copy=values.slice();
  for(let i=copy.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}
  return copy;
}
function percentile(values,ratio) {
  if(!values.length)return null;
  const sorted=values.slice().sort((a,b)=>a-b);
  return sorted[Math.max(0,Math.ceil(sorted.length*ratio)-1)];
}
function pairedInterval(differences,random) {
  if(differences.length<2)return null;
  const boot=Array.from({length:2000},()=>differences.reduce(sum=>sum+differences[Math.floor(random()*differences.length)],0)/differences.length);
  return {low:percentile(boot,.025),high:percentile(boot,.975)};
}
function evaluateFixture(fixture,arm,signal,track) {
  return new Promise(resolve=>{
    if(signal.aborted){resolve({status:"cancelled",verified:false,durationMs:null,policyMs:null,outputBytes:null});return;}
    const start=performance.now();
    let worker,timer,settled=false;
    const stop=()=>finish("cancelled");
    async function finish(status,message) {
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      signal.removeEventListener("abort",stop);
      if(worker){try{await worker.terminate();}catch{}track(-1);}
      if(status!=="complete"){resolve({status,verified:false,durationMs:null,policyMs:null,outputBytes:null});return;}
      const verification=verifyFixture(fixture,message,arm);
      resolve({status, ...verification,durationMs:performance.now()-start,
        policyMs:Number.isFinite(message?.policyMs)&&message.policyMs>=0?message.policyMs:null});
    }
    try {
      // No project paths, command strings, reference answers, or inherited environment are passed.
      worker=new Worker(workerUrl,{workerData:{arm,requiredKeys:fixture.requiredKeys,documents:fixture.documents},
        env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8,stackSizeMb:2}});
    } catch {void finish("worker-error");return;}
    track(1);
    signal.addEventListener("abort",stop,{once:true});
    timer=setTimeout(()=>void finish("timeout"),taskTimeoutMs);
    worker.once("message",message=>void finish("complete",message));
    worker.once("error",()=>void finish("worker-error"));
    worker.once("exit",()=>void finish("worker-exit"));
    if(signal.aborted)stop();
  });
}
function summarize(rows) {
  const latency=rows.map(row=>row.durationMs).filter(Number.isFinite);
  const sizes=rows.map(row=>row.outputBytes).filter(Number.isFinite);
  return {successRate:rows.length?rows.filter(row=>row.verified).length/rows.length:null,
    p50Ms:percentile(latency,.50),p95Ms:percentile(latency,.95),
    policyP50Ms:percentile(rows.map(row=>row.policyMs).filter(Number.isFinite),.50),
    outputBytes:sizes.length?sizes.reduce((a,b)=>a+b,0):null,
    observedBytesRuns:sizes.length,attempts:rows.length,verified:rows.filter(row=>row.verified).length,
    missingLatency:rows.length-latency.length,modelTokens:null,cost:null};
}
export async function runEvolutionLab({signal,concurrency=4,seed=20261217}={}) {
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4)throw new RangeError("Lab concurrency must be 1–4.");
  if(!Number.isSafeInteger(seed)||seed<1||seed>0xffffffff)throw new RangeError("Invalid Lab seed.");
  const clock=AbortSignal.timeout(runTimeoutMs);
  const abort=signal?AbortSignal.any([clock,signal]):clock;
  const random=randomFrom(seed);
  const timestamp=new Date().toISOString();
  const environmentHash=createHash("sha256").update(JSON.stringify({os:platform(),arch:arch(),node:process.version,v8:process.versions.v8}))
    .update(await readFile(workerUrl)).digest("hex");
  const jobs=shuffled(labFixtures(),random).map(fixture=>({fixture,order:random()<.5?["baseline","candidate"]:["candidate","baseline"]}));
  let queue=0,active=0,peakWorkers=0;
  const track=delta=>{active+=delta;peakWorkers=Math.max(peakWorkers,active);};
  const results=new Array(jobs.length);
  async function lane(){
    while(!abort.aborted) {
      const index=queue++;
      if(index>=jobs.length)return;
      const {fixture,order}=jobs[index],out={id:fixture.id,category:fixture.category,split:fixture.split,order};
      for(const arm of order)out[arm]=await evaluateFixture(fixture,arm,abort,track);
      results[index]=out;
    }
  }
  await Promise.all(Array.from({length:concurrency},lane));
  const records=results.filter(Boolean);
  const complete=records.filter(row=>row.baseline.status==="complete"&&row.candidate.status==="complete");
  const baseline=summarize(records.map(row=>row.baseline)),candidate=summarize(records.map(row=>row.candidate));
  const delta=complete.map(row=>row.candidate.durationMs-row.baseline.durationMs);
  const sizeDelta=complete.filter(row=>row.baseline.verified&&row.candidate.verified).map(row=>row.candidate.outputBytes-row.baseline.outputBytes);
  const regressions=complete.filter(row=>row.baseline.verified&&!row.candidate.verified).length;
  return {kind:"deterministic-fixtures",datasetVersion:evolutionDataset.version,datasetFingerprint:evolutionDataset.fingerprint,
    baselineVersion:"e01-eager-fixture-v1",candidateVersion:"e01-relevance-fixture-v1",testVersion:"e01-independent-reference-v1",
    repositoryCommit:null,environmentHash,timestamp,seed,concurrency,peakWorkers,pairs:complete.length,scheduledPairs:records.length,
    baseline,candidate,ciMs:pairedInterval(delta,random),ciOutputBytes:pairedInterval(sizeDelta,random),regressions,
    aborted:abort.aborted,decision:regressions?"REJECTED":"INCONCLUSIVE",reason:regressions?"fixture-regression":
    abort.aborted?(clock.aborted?"lab-timeout":"cancelled"):"fixture-only-not-production-evidence",
    completionStates:records.reduce((out,row)=>{for(const arm of row.order){const key=row[arm].status;out[key]=(out[key]??0)+1;}return out;},{}),
    examples:records.slice(0,12),modelVersion:null,provider:null,budget:{maxModelCalls:0,maxToolCalls:0,runTimeoutMs,taskTimeoutMs}};
}
