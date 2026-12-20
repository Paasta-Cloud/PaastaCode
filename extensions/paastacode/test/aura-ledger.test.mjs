import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp,readdir,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {AuraLedger,collectAuraUsage} from "../src/aura-ledger.mjs";

const scope={tenant:"owner-auth-only:tenant-a",session:"ses_fixture"};
const model={id:"fixture/text",input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10};
const submit={...scope,model:model.id,mode:"auto",effort:"high",provider:"paasta-responses",route:"STANDARD"};
const tokens={input:100,cache:{read:50,write:0},output:20,reasoning:30};
const old={info:{id:"msg_old",role:"assistant",parentID:"msg_prior"},parts:[]};
const req=(id,created=10000,metadata)=>({info:{id,role:"user",time:{created}},parts:[{type:"text",text:"never-persist-this-secret",...(metadata?{metadata}:{})}]});
const ans=(id,parent,completed=11000,parts=[],extra={})=>({info:{id,parentID:parent,role:"assistant",modelID:model.id,time:{completed},finish:"stop",tokens,cost:328,...extra},parts});
async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),"paasta-aura-ledger-"));
  const absolute=resolve(home);assert.equal(resolve(tmpdir(),absolute),absolute);assert.ok(absolute.startsWith(resolve(tmpdir())+(process.platform==="win32"?"\\":"/")));
  t.after(()=>rm(absolute,{recursive:true,force:true}));
  let now=10000;
  return {absolute,inc:by=>now+=by,make:(project="D:/test/workspace")=>new AuraLedger({directory:absolute,project,clock:()=>now})};
}

test("durable immutable request reservation; concurrent duplicate, account, and project isolation",async t=>{
  const {absolute,make}=await fixture(t);const ledger=make(),requestId=randomUUID();
  const [a,b]=await Promise.all([ledger.start({...submit,requestId}),make().start({...submit,requestId})]);
  assert.equal(a.created,true);assert.equal(b.created,false);assert.equal(a.run.id,b.run.id);
  assert.equal((await make().findRequest({...scope,requestId})).id,a.run.id);
  assert.equal(await make().findRequest({...scope,tenant:"other",requestId}),null);
  assert.equal(a.run.status,"reserved");assert.equal(a.run.provider,"paasta-responses");assert.equal(a.run.route,"STANDARD");
  const conflict=await ledger.start({...submit,requestId:randomUUID()});
  assert.equal(conflict.conflict,true);assert.equal(conflict.run.id,a.run.id);
  assert.deepEqual(await make().list({...scope,tenant:"owner-auth-only:tenant-b"}),[]);
  assert.deepEqual(await make("D:/other-project").list(scope),[]);
  assert.deepEqual(await make().list({...scope,session:"ses_other"}),[]);
  await assert.rejects(ledger.list({...scope,session:"../../secrets"}));
  const [file]=await readdir(absolute),raw=await readFile(join(absolute,file),"utf8");
  assert.doesNotMatch(raw,new RegExp(requestId));assert.ok(!raw.includes(scope.tenant));
  assert.equal(JSON.parse(raw).version,1);assert.equal((await make().list(scope))[0].id,a.run.id);
  await writeFile(join(absolute,file),JSON.stringify({version:2,runs:[]}));
  await assert.rejects(make().start({...submit,requestId:randomUUID()}));assert.equal(JSON.parse(await readFile(join(absolute,file),"utf8")).version,2);
});
test("ambiguous dispatch is never replayed, and state survives restart",async t=>{
  const {make,inc}=await fixture(t);const ledger=make(),requestId=randomUUID();
  const {run}=await ledger.start({...submit,requestId,baselineIds:["msg_old"]});
  await ledger.mark({...scope,id:run.id,status:"uncertain",errorClass:"network"});
  const amb=[old,req("msg_one"),req("msg_two"),ans("msg_ans","msg_two")];
  const next=await make().observe({...scope,messages:amb,busy:false});
  assert.equal(next.status,"uncertain");
  assert.equal(await make().evidenceAnchor({...scope,id:run.id,messages:amb}),null);
  inc(61000);
  assert.equal((await make().observe({...scope,messages:amb,busy:false})).status,"interrupted");
  assert.equal((await make().start({...submit,requestId})).run.status,"interrupted");
  assert.equal((await make().start({...submit,requestId})).created,false);
});
test("measured calls, cache, reasoning, compaction, and native handoff lineage are deduplicated and persisted without raw content",async t=>{
  const {absolute,make}=await fixture(t);const ledger=make(),requestId=randomUUID();
  const {run}=await ledger.start({...submit,requestId,baselineIds:["msg_old"]});
  const tool={type:"tool",callID:"fixture_call",tool:"read",state:{status:"completed",input:{filename:"private-key-file"},output:"raw decoded secret"}};
  const first=[old,req("msg_root"),ans("msg_plan","msg_root",11001,[tool,{type:"step-finish",tokens}])];
  const observed=await ledger.observe({...scope,messages:first,busy:true,models:[model],pricing:{mode:"payg"}});
  assert.equal(observed.status,"running");assert.equal(observed.usage.modelCallsObserved,1);
  const marker={info:{id:"msg_marker",role:"user"},parts:[{type:"compaction",auto:true}]};
  const continuation={info:{id:"msg_cont",role:"user"},parts:[{type:"text",text:"synthetic",synthetic:true,metadata:{compaction_continue:true}}]};
  const messages=[...first,req("msg_handoff",11002,{aura_handoff:true}),ans("msg_build","msg_handoff",11003,[tool]),marker,
    ans("msg_summary","msg_marker",11004,[],{summary:true}),continuation,ans("msg_finish","msg_cont",11005),req("msg_unrelated",11006),
    ans("msg_unrelatedreply","msg_unrelated",11007)];
  const result=await make().observe({...scope,messages,busy:false,models:[model],pricing:{mode:"payg"}});
  assert.equal(result.status,"completed");assert.equal(result.durationMs,1005);
  assert.deepEqual(result.events.map(event=>event.status),["reserved","running","completed"]);
  assert.equal(result.usage.modelCallsObserved,4);assert.equal(result.usage.modelCallsWithUsage,4);
  assert.equal(result.usage.compactions,1);assert.equal(result.usage.toolCalls,1);
  assert.equal(result.usage.toolStates.completed,1);assert.equal(result.usage.reasoningTokens,120);
  assert.equal(result.usage.cachedInputTokens,200);
  assert.equal(result.usage.estimatedCost,.082);assert.equal(result.usage.billedCost,null);
  assert.equal(result.usage.cacheSavingEstimate,.018);
  assert.ok(result.usage.pricingVersion);
  assert.equal(await make().evidenceAnchor({...scope,id:run.id,messages}),"msg_root");
  assert.equal(await make().evidenceAnchor({...scope,tenant:"other",id:run.id,messages}),null);
  assert.equal(await make().observe({...scope,messages,busy:false}),null);
  const [file]=await readdir(absolute),raw=await readFile(join(absolute,file),"utf8");
  assert.doesNotMatch(raw,/private-key-file|never-persist|raw decoded secret|msg_root|fixture_call/);
  assert.equal((await make().list(scope))[0].usage.estimatedCost,.082);
});
test("exact native linkage can recover an uncertain dispatch without recapturing a different prompt",async t=>{
  const {make}=await fixture(t),ledger=make();
  const {run}=await ledger.start({...submit,requestId:randomUUID(),baselineIds:["msg_missing"],nativePromptId:"msg_expected"});
  await ledger.mark({...scope,id:run.id,status:"uncertain",errorClass:"network"});
  const wrong=[req("msg_someother"),ans("msg_wrong","msg_someother")];
  assert.equal((await ledger.observe({...scope,messages:wrong,busy:false})).status,"uncertain");
  const right=[...wrong,req("msg_expected"),ans("msg_right","msg_expected")];
  assert.equal((await make().observe({...scope,messages:right,busy:false})).status,"completed");
  assert.equal((await make().mark({...scope,id:run.id,status:"cancelled"})).status,"completed");
});
test("unknown usage and rate stay null; explicit zero tariff is not billing",()=>{
  const a=ans("msg_valid","msg_prior");
  const missing=ans("msg_nousage","msg_prior",11000,[],{tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}});
  const u=collectAuraUsage([a,missing],{models:[model],pricing:{mode:"payg"}});
  assert.equal(u.estimatedCost,null);assert.equal(u.modelCallsObserved,2);assert.equal(u.modelCallsWithUsage,1);
  assert.equal(collectAuraUsage([missing]).inputTokens,null);
  assert.equal(collectAuraUsage([a],{models:[{...model,cache_read_toman_per_million:null}],pricing:{mode:"payg"}}).estimatedCost,null);
  const zero=collectAuraUsage([a],{models:[{...model,input_toman_per_million:0,output_toman_per_million:0,cache_read_toman_per_million:0}],pricing:{mode:"payg"}});
  assert.equal(zero.estimatedCost,0);assert.equal(zero.billedCost,null);
});

