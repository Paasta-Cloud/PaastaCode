import test from "node:test";
import assert from "node:assert/strict";
import {buildN8nWorkflow} from "../web/n8n-export.js";
const secret="SENSITIVE_token_123",foreignExpression="={{ $env.SENSITIVE }}";
const members=[{kind:"agent",task:foreignExpression,token:secret},{kind:"connector",connector:"telegram",args:{token:secret}},{kind:"agent",role:secret}];
const link=(graph,from)=>graph.connections[from]?.main[0]??[];
for(const mode of ["parallel","sequence","review"])test("manual and secret-free: "+mode,()=>{
 const w=buildN8nWorkflow({name:secret,mode,members,model:secret});
 assert.equal(w.active,false);
 assert.equal(w.nodes.filter(n=>n.type.endsWith(".manualTrigger")).length,1);
 assert.equal(new Set(w.nodes.map(n=>n.id)).size,w.nodes.length);
 for(const [from,{main}] of Object.entries(w.connections)){
   assert(w.nodes.some(n=>n.name===from));
   for(const to of main[0])assert(w.nodes.some(n=>n.name===to.node));
 }
 const ai=w.nodes.filter(n=>n.type.endsWith(".httpRequest"));
 assert.equal(ai.length,2);
 for(const n of ai){
   assert.equal(n.disabled,true);
   assert.equal(n.parameters.url,"https://console.paasta.cloud/api/ai/v1/chat/completions");
   assert.equal(n.parameters.genericAuthType,"httpHeaderAuth");
   assert.equal(n.credentials,undefined);
   assert.equal(JSON.parse(n.parameters.jsonBody).model,"REPLACE_WITH_PAASTA_MODEL");
 }
 const serialized=JSON.stringify(w);assert(!serialized.includes(secret)&&!serialized.includes(foreignExpression)&&!serialized.includes("telegram"));
 assert.deepEqual(JSON.parse(serialized),w);
 assert(w.nodes.some(n=>n.name==="Manual step notice · 2"));
 if(mode==="parallel")assert.equal(link(w,"Manual start").length,3);
 if(mode==="sequence")assert.equal(link(w,"Optional Paasta text · 1")[0].node,"Stage · 2");
 if(mode==="review"){
   assert.equal(link(w,"Stage · 2")[0].index,1);
   assert.equal(link(w,"Wait for branches")[0].node,"Review · 3");
   assert.equal(ai.at(-1).executeOnce,true);
 }
});
test("rejects unknown modes and requires an agent as reviewer",()=>{
 assert.throws(()=>buildN8nWorkflow({mode:"automatic",members}));
 assert.throws(()=>buildN8nWorkflow({mode:"review",members:members.slice(0,2)}));
 const two=buildN8nWorkflow({mode:"review",members:[{kind:"agent"},{kind:"agent"}]});
 assert(!two.nodes.some(n=>n.type.endsWith(".merge")));
});

test("a provider-qualified model ID is exported only as JSON data",()=>{
 const w=buildN8nWorkflow({members,model:"paasta/qwen3.5-9b:free"});
 const body=w.nodes.find(n=>n.type.endsWith(".httpRequest")).parameters.jsonBody;
 assert.equal(JSON.parse(body).model,"paasta/qwen3.5-9b:free");
 assert(!body.startsWith("="));
 const hostile=buildN8nWorkflow({members,model:foreignExpression});
 assert(!JSON.stringify(hostile).includes(foreignExpression));
});

test("six stages use five distinct Merge inputs in review mode",()=>{
 const w=buildN8nWorkflow({mode:"review",members:Array.from({length:6},()=>({kind:"agent"}))});
 assert.equal(w.nodes.find(n=>n.name==="Wait for branches").parameters.numberInputs,5);
 assert.deepEqual(Array.from({length:5},(_,i)=>link(w,"Optional Paasta text · "+(i+1))[0].index),[0,1,2,3,4]);
});

test("daily schedule uses n8n built-in v1.2 schema, stays inactive and omits secrets",()=>{
 const spec={members:[{task:"private-task",token:"private-token"},{kind:"mcp"}],schedule:{hour:23,minute:59,zone:"utc"}};
 const json=buildN8nWorkflow(spec);
 const trigger=json.nodes[0];
 assert.equal(trigger.type,"n8n-nodes-base.scheduleTrigger");
 assert.equal(trigger.typeVersion,1.2);
 assert.deepEqual(trigger.parameters.rule.interval,[{field:"days",daysInterval:1,triggerAtHour:23,triggerAtMinute:59}]);
 assert.equal(json.settings.timezone,"Etc/UTC");
 assert.equal(json.active,false);
 assert(json.nodes.filter(n=>n.type.endsWith(".httpRequest")).every(n=>n.disabled));
 assert(!JSON.stringify(json).includes("private-"));
 assert.throws(()=>buildN8nWorkflow({...spec,schedule:{hour:24,minute:0,zone:"utc"}}));
 assert.throws(()=>buildN8nWorkflow({...spec,schedule:{hour:10,minute:0,zone:"unknown"}}));
});
