import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,readFile,realpath,readdir,rm,writeFile} from "node:fs/promises";
import {dirname,basename,join} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID,createHash} from "node:crypto";
const isolatedState=await mkdtemp(join(tmpdir(),"paasta-evolution-state-"));
process.env.PAASTACODE_HOME=isolatedState;
const {writePrivate}=await import("../src/account.mjs");
const {AuraEvolution}=await import("../src/aura-evolution.mjs");

const cleanup=async root=>{
  const canonical=await realpath(root),temp=await realpath(tmpdir());
  assert.equal(dirname(canonical),temp);assert.match(basename(canonical),/^paasta-evolution-/);
  await rm(canonical,{recursive:true,force:true,maxRetries:5,retryDelay:200});
};
test.after(()=>cleanup(isolatedState));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test("registry scopes telemetry, refuses duplicate jobs, and recovers interrupted disk state without replay",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"paasta-evolution-registry-"));
  const owner="fixture-owner",project="fixture-a";
  const letRun=async({signal})=>new Promise((resolve,reject)=>{
    if(signal.aborted){reject(Error("Interrupted"));return;}
    signal.addEventListener("abort",()=>reject(Error("Interrupted")),{once:true});
  });
  const a=new AuraEvolution({directory,project,run:letRun});
  try {
    const id=randomUUID(), now=Date.now();
    const run={id,status:"failed",createdAt:now,errorClass:"context",userContent:"must-not-be-saved",
      usage:{modelCallsObserved:2,modelCallsWithUsage:1,inputTokens:9}};
    assert(await a.record(owner,run));
    assert.equal(await a.record(owner,run),false);
    assert.equal((await a.list("another-owner")).traces.length,0);
    const trace=(await a.list(owner)).traces[0];
    assert.equal(trace.inputTokens,null);
    assert.equal(trace.failure.category,"CONTEXT_OR_OUTPUT_LIMIT");
    assert(!JSON.stringify(trace).includes("must-not-be-saved"));
    const started=await a.start(owner);
    await assert.rejects(a.start(owner),{status:409});
    assert.throws(()=>a.cancel("another-owner",started.id),{status:404});
    assert.equal(a.cancel(owner,started.id).status,"cancelling");
    for(let i=0;i<30&&(await a.list(owner)).runs[0].status!=="cancelled";i++)await sleep(50);
    assert.equal((await a.list(owner)).runs[0].status,"cancelled");
    await a.close();
    const filename=createHash("sha256").update(JSON.stringify([project,owner])).digest("hex")+".json";
    await writePrivate(join(directory,filename),{version:1,runs:[{id:started.id,at:now,status:"running"}],traces:[]});
    const recovered=new AuraEvolution({directory,project,run:()=>{throw Error("must not dispatch");}});
    try{
      const history=await recovered.list(owner);
      assert.equal(history.runs[0].status,"interrupted");
      assert.equal(history.runs[0].result,null);
    }finally{await recovered.close();}
  }finally{await a.close();await cleanup(directory);}
});

test("Capability-protected real app API runs worker pairs, persists results and never calls a provider",{timeout:55000},async()=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-evolution-api-"));
  const workspace=join(root,"project");await mkdir(workspace);await writeFile(join(workspace,"keep.txt"),"untouched");
  const {startServer}=await import("../src/server.mjs");
  const touches=[];
  let app,tenantId="tenant-a";
  const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
    async context(){return {account:{id:"local",tenantId},coding:{mode:"payg"},features:{},models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}]};},
    async request(){touches.push("network");throw Error("No provider in this test");}
  };
  const launch=async(cap=true)=>{app=await startServer({workspace,account,auraCanary:true,evolutionCanary:cap,
    deployment:{state:async()=>({connected:false})}});await request("state");};
  const request=async(path,{input,expected=200,auth=true}={})=>{
    const response=await fetch(app.url+"/api/"+path,{...(input?{method:"POST",body:JSON.stringify(input)}:{}),
      headers:{...(auth?{Authorization:"Bearer "+app.capability}:{}),"Content-Type":"application/json"}});
    const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return data;
  };
  try{
    await launch();
    assert.equal((await request("state")).features.auraEvolution,true);
    await request("aura/evolution",{expected:401,auth:false});
    assert.equal((await request("aura/evolution")).runs.length,0);
    await request("aura/evolution/start",{input:{confirm:false},expected:400});
    await request("aura/evolution/start",{input:{confirm:true,command:"invalid"},expected:400});
    const {id}=await request("aura/evolution/start",{input:{confirm:true},expected:202});
    let last;
    for(let i=0;i<80;i++){
      last=(await request("aura/evolution")).runs.find(row=>row.id===id);
      if(last?.status==="completed")break;
      assert.equal(last?.status,"running");await sleep(100);
    }
    assert.equal(last.status,"completed");
    assert.equal(last.result.pairs,60);
    assert.equal(last.result.decision,"INCONCLUSIVE");
    assert.equal(last.providerCalls,0);
    assert.equal(await readFile(join(workspace,"keep.txt"),"utf8"),"untouched");
    assert.deepEqual(await readdir(workspace),["keep.txt"]);
    assert.deepEqual(touches,[]);
    await request("aura/evolution/cancel",{input:{id},expected:404});
    await app.close();await launch();
    assert.equal((await request("aura/evolution")).runs[0].id,id);
    tenantId="tenant-b";
    await request("state");
    await request("aura/evolution/cancel",{input:{id},expected:404});
    assert.equal((await request("aura/evolution")).runs.length,0);
    await app.close();await launch(false);
    await request("aura/evolution",{expected:404});
  }finally{await app?.close();await cleanup(root);}
});

test("Model Review requires an account-bound quote, dispatches once and persists only a recommendation",{timeout:30000},async()=>{
  const workspace=await mkdtemp(join(tmpdir(),"paasta-evolution-review-"));
  const origin="https://console.paasta.cloud";
  const {startServer}=await import("../src/server.mjs");
  const {workspaceKey}=await import("../src/runtime.mjs");
  const model={id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
    input_toman_per_million:100,output_toman_per_million:200};
  const account={origin,credentials:{token:"fixture",aiKey:"fixture"},
    async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},features:{},models:[model]};},
    async request(){throw Error("unexpected connector request");}};
  const project=workspaceKey(await realpath(workspace)),owner=origin+":tenant-fixture:local";
  const registry=new AuraEvolution({directory:join(isolatedState,"aura-evolution-v1"),project});
  for(const errorClass of ["context","context","rate-limit","rate-limit"]){
    await registry.record(owner,{id:randomUUID(),status:"failed",createdAt:Date.now(),errorClass,privateText:"REVIEW_DO_NOT_SEND"});
  }
  await registry.close();
  let app,dispatches=0;
  try {
    app=await startServer({workspace,account,auraCanary:true,evolutionCanary:true,deployment:{state:async()=>({connected:false})},
      evolutionReviewFetch:async(url,input)=>{
        dispatches++;assert.equal(url,origin+"/api/ai/v1/chat/completions");assert.equal(input.redirect,"error");
        assert.doesNotMatch(input.body,/REVIEW_DO_NOT_SEND|tenant-fixture/);
        const body=JSON.parse(input.body);assert.equal(body.max_tokens,384);assert.equal(body.tools,undefined);
        const options=JSON.parse(body.messages[1].content).options;
        assert.equal(options.length,2);assert(options.every(x=>x.evidenceCount===2));
        const res=new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:'{"recommendedId":"context-retrieval"}'}}]}),
          {headers:{"Content-Type":"application/json"}});
        Object.defineProperty(res,"url",{value:url});return res;
      }});
    let revision=null;
    const call=async(path,input,expected=200)=>{
      const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
      if(revision!==null)headers["X-PaastaCode-Account"]=revision;
      const response=await fetch(app.url+"/api/"+path,{headers,...(input?{method:"POST",body:JSON.stringify(input)}:{})});
      const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
    };
    const state=await call("state");
    await call("aura/evolution/review-quote",{model:"fixture"},409);
    revision=state.accountRevision;
    const ready="aura/evolution/review";
    const quote=await call(ready+"-quote",{model:"fixture"});
    assert(quote.amount>0);assert.equal(quote.unit,"toman");assert.equal(dispatches,0);
    await call(ready,{quoteId:quote.id,confirm:false},400);assert.equal(dispatches,0);
    const result=await call(ready,{quoteId:quote.id,confirm:true});
    assert.equal(result.review.recommendedId,"context-retrieval");
    await call(ready,{quoteId:quote.id,confirm:true},429);assert.equal(dispatches,1);
    const report=await call("aura/evolution");
    assert.equal(report.review.recommendedId,"context-retrieval");
    assert.equal(report.promotion.available,false);assert.equal(report.runs.length,0);
  }finally{await app?.close();await cleanup(workspace);}
});
