import test from "node:test";
import assert from "node:assert/strict";
import {runOpenCodeV2BatchTeam as execute} from "../src/opencode-v2-batch-team.mjs";

const sources=[{path:"src/alpha.js",text:"const alpha = 'old-one';"},{path:"src/beta.js",text:"const beta = 'old-two';"}];
const params={sources,brief:"Update headings only",approvedCount:3,scopeCurrent:()=>true};
const plan=JSON.stringify({file1:"first goal",file2:"second goal"});
const output=path=>JSON.stringify({replacement:path.endsWith("alpha.js")?"const alpha = 'new-one';":"const beta = 'new-two';",reason:"Clearer label"});
test("shared planner and separate exact line writers do not receive other sources",async()=>{
 const items=[];
 const result=await execute({...params,dispatch:job=>{items.push(job);return job.role==="planner"?plan:output(job.path);}});
 assert.deepEqual(result,{status:"ready",modelCalls:3,changes:[
  {path:sources[0].path,replacement:"const alpha = 'new-one';",reasoning:"Clearer label"},
  {path:sources[1].path,replacement:"const beta = 'new-two';",reasoning:"Clearer label"},
 ]});
 assert.deepEqual(items.map(x=>x.role),["planner","writer","writer"]);
 assert.ok(!items[0].text.includes("old-one"));
 assert.ok(items[1].text.includes("old-one")&&!items[1].text.includes("old-two")&&!items[1].text.includes("second goal"));
 assert.ok(items[2].text.includes("old-two")&&!items[2].text.includes("old-one")&&!items[2].text.includes("first goal"));
});
test("four selected files require five approved calls, with bounded output",async()=>{
 const files=[...sources,{path:"src/c.js",text:"let c = 1;"},{path:"src/d.js",text:"let d = 2;"}];
 const result=await execute({...params,approvedCount:5,sources:files,dispatch:job=>job.role==="planner"?
  JSON.stringify({file1:"first",file2:"second",file3:"third",file4:"fourth"}):output(job.path)});
 assert.equal(result.status,"ready");assert.equal(result.modelCalls,5);assert.equal(result.changes.length,4);
});
test("wrong consent, duplicates, unsafe paths and multiline excerpts make zero calls",async()=>{
 for(const bad of [{approvedCount:2},{sources:[sources[0],{...sources[1],path:"SRC/ALPHA.js"}]},
  {sources:[{...sources[0],path:"../alpha.js"},sources[1]]},{sources:[{...sources[0],text:"A\nB"},sources[1]]}]){
  const result=await execute({...params,...bad,dispatch:()=>assert.fail("Unexpected model request")});
  assert.equal(result.status,"failed");assert.equal(result.modelCalls,0);assert.deepEqual(result.changes,[]);
 }
});
test("failed later writer discards all proposals and records exact calls without retry",async()=>{
 for(const bad of ['{"replacement":"one","replacement":"two","reason":"duplicate"}',
  '{"replacement":"x","reason":"test","apply":true}',JSON.stringify({replacement:"x\r\ny",reason:"multiline"}),
  JSON.stringify({replacement:sources[1].text,reason:"same"})]){
  const result=await execute({...params,dispatch:job=>job.role==="planner"?plan:job.path===sources[0].path?output(job.path):bad});
  assert.deepEqual(result,{status:"failed",modelCalls:3,changes:[],
   failure:{code:"v2_batch_team_invalid_replacement",phase:"writer",path:sources[1].path}});
 }
});
test("stale scope after a writer suppresses all proposals and prevents further calls",async()=>{
 let active=true;
 const result=await execute({...params,scopeCurrent:()=>active,dispatch:job=>{
  if(job.role==="planner")return plan;
  active=false;return output(job.path);
 }});
 assert.deepEqual(result,{status:"failed",modelCalls:2,changes:[],
  failure:{code:"v2_batch_team_scope_changed",phase:"writer",path:sources[0].path}});
});
