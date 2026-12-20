import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,mkdir,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {analysisQuote,estimateScope} from "../src/project-estimate.mjs";
import {projectIndex} from "../src/workspace-helpers.mjs";
import {forecast,scopeFor} from "../web/project-pricing.js";
import {agentCost,agentUsage,toman} from "../web/model-cost.js";
import {providerConfig} from "../src/runtime.mjs";

const model={id:"test",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300};
test("project map returns counts or matching locations without code or hidden folders",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"paasta-map-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,"secrets"));
  await writeFile(join(dir,"secrets","pay.ts"),"const pay=1");
  await writeFile(join(dir,"pay.ts"),"export function pay(){return 'sensitive'}");
  await writeFile(join(dir,"pay.test.ts"),"pay()");
  const stats=await projectIndex(dir);
  assert.equal(stats.files,2);
  assert.equal(stats.tests,1);
  assert.doesNotMatch(JSON.stringify(stats),/pay|sensitive/);
  const hits=await projectIndex(dir,"pay");
  assert.deepEqual(hits.definitions,[["pay.ts",1,"pay"]]);
  assert.equal(hits.paths.length,2);
  await writeFile(join(dir,"cart.ts"),"export class Cart {}");
  assert.equal((await projectIndex(dir,"cart, pay")).definitions.length,2);
  await assert.rejects(projectIndex(dir,"a,b,c,d,e"));
  assert.doesNotMatch(JSON.stringify(hits),/sensitive|secrets/);
});
test("pricing uses selected execution rates, human units and cheapest eligible analyser",async()=>{
  const text="rename",stats={files:2,tests:1,kib:4};
  const quote=analysisQuote([{...model,id:"small",context_length:3},{...model,id:"large",output_toman_per_million:800},model],text,stats);
  assert.equal(quote.model,"test");
  const plan=scopeFor(text,stats);
  const cost=forecast(model,text,stats,plan);
  assert.equal(cost.low,cost.input/1e6*100+cost.output/1e6*300);
  assert.ok(cost.high>cost.low);
  assert.match(toman(1000),/1,000 تومان.*هزار/);
  assert.equal(toman(1),"1 تومان");
  assert.match(toman(0.01),/کمتر از یک تومان/);
  const request=scope=>estimateScope({origin:"https://console.paasta.cloud",key:"test",quote,fetcher:async(url,init)=>{
    assert.equal(init.headers["x-paasta-task-budget"],undefined);
    assert.deepEqual(JSON.parse(JSON.parse(init.body).messages[1].content),{task:text,inventory:stats});
    return Response.json({choices:[{message:{content:JSON.stringify(scope)}}]});
  }});
  assert.deepEqual(await request(plan),plan);
  await assert.rejects(request({...plan,lines:-1}));
  assert.equal(providerConfig([model],"key","https://console.paasta.cloud").compaction.auto,true);
});
test("local estimate API requires capability and rejects a changed analysis price before billing",async t=>{
  const workspace=await mkdtemp(join(tmpdir(),"paasta-quote-"));
  process.env.PAASTACODE_HOME=join(workspace,".state");
  const {startServer}=await import("../src/server.mjs");
  let billingMode;
  const account={origin:"https://example.invalid",credentials:{token:"fixture",aiKey:"fixture"},async context(){
    return {account:{id:"local",tenantId:"tenant"},features:{taskBudgets:true},coding:{mode:billingMode,active:true},creditWeights:{weights:{[model.id]:1}},models:[{...model,codingSubscription:true}]};
  }};
  const app=await startServer({workspace,account,runtime:{url:null,async stop(){}}});
  t.after(async()=>{await app.close();await rm(workspace,{recursive:true,force:true});});
  const url=app.url+"/api/project/estimate";
  assert.equal((await fetch(url)).status,401);
  const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
  await fetch(app.url+"/api/state",{headers});
  const send=body=>fetch(url,{method:"POST",headers,body:JSON.stringify(body)});
  const quote=await (await send({text:"update"})).json();
  assert.equal(quote.model,"test");
  assert.equal(quote.content,undefined);
  assert.equal((await send({...quote,text:"update",confirmed:true,price:quote.price+3})).status,409);
  billingMode="subscription";
  assert.equal((await send({...quote,text:"update",confirmed:true})).status,409);
  const subscription=await (await send({text:"update"})).json();
  assert.equal(subscription.billingMode,"subscription");
  assert(subscription.price>quote.price);
  assert.equal((await send({...subscription,text:"update",confirmed:true,billingMode:"payg"})).status,409);

});

test("agent prices weight account history, apply model-specific cache only to reusable input, and keep missing rates unknown",()=>{
  const profile={samples:8,inputTokens:30000,outputTokens:700,modelCache:{test:{samples:4,cacheRatio:0.8}}};
  assert.deepEqual(agentUsage(profile),{input:25000,output:600,samples:8});
  const cached={...model,cache_read_toman_per_million:10};
  assert.equal(agentCost(cached,10000,1000,profile,2000),1.12);
  assert.equal(agentCost({...cached,id:"other"},10000,1000,profile),1.3);
  assert.equal(agentCost({...cached,input_toman_per_million:null},10000,1000,profile),null);
  const scope={files:2,steps:4,lines:40,checks:1};
  const price=forecast(cached,"test",{files:2,kib:4},scope,profile);
  assert.ok(price.input>price.calls*price.base&&price.high>price.low);
});
