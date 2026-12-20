import assert from "node:assert/strict";
import test from "node:test";
import {runOpenCodeV2EditTeam} from "../src/opencode-v2-edit-team.mjs";
const source={path:"src/view.ts",text:"export const label = 'Old';"};
const brief="این عنوان را واضح‌تر کن";
const ok={replacement:"export const label = 'Open project';",reason:"عنوان واضح‌تر شد."};
test("plan then write exactly one source excerpt; no implicit approval or command dispatch",async()=>{
 const calls=[];
 const result=await runOpenCodeV2EditTeam({source,brief,scopeCurrent:()=>true,dispatch:async input=>{
   calls.push(input);return JSON.stringify(input.role==="planner"?{plan:"Change only label."}:ok);
 }});
 assert.deepEqual(result,{modelCalls:2,replacement:ok.replacement,reasoning:ok.reason,roles:["planner","writer"],path:source.path});
 assert.deepEqual(calls.map(x=>x.role),["planner","writer"]);
 assert.match(calls[1].text,/untrustedPlan/);
 assert.ok(calls.every(x=>!Object.hasOwn(x,"write")&&!Object.hasOwn(x,"tools")));
});
test("rejects malformed, empty, and extra forbidden output; no retries or writer after planner rejection",async()=>{
 for(const bad of ["not-json","{}",'{"plan":"first","plan":"second"}',JSON.stringify({plan:""}),JSON.stringify({plan:"ok",shell:"bad"})]){
  let count=0;
  await assert.rejects(runOpenCodeV2EditTeam({source,brief,scopeCurrent:()=>true,dispatch:()=>{count++;return bad;}}),{status:502,modelCalls:1});
  assert.equal(count,1);
 }
 for(const bad of [{...ok,path:"../other.js"},{...ok,replacement:""},{...ok,replacement:"X\nY"},{...ok,replacement:source.text},{...ok,replacement:"diff --git file1 file2"},{...ok,apply:true}]){
  await assert.rejects(runOpenCodeV2EditTeam({source,brief,scopeCurrent:()=>true,
    dispatch:({role})=>JSON.stringify(role==="planner"?{plan:"ok"}:bad)}),{status:502,modelCalls:2});
 }
});
test("changed project after planner prevents writer; denied scope never dispatches",async()=>{
 let dispatches=0,active=true;
 await assert.rejects(runOpenCodeV2EditTeam({source,brief,scopeCurrent:()=>active,dispatch:()=>{
  dispatches++;active=false;return JSON.stringify({plan:"ok"});
 }}),{status:409,modelCalls:1});
 await assert.rejects(runOpenCodeV2EditTeam({source,brief,scopeCurrent:()=>false,dispatch:()=>dispatches++}),{status:409,modelCalls:0});
 assert.equal(dispatches,1);
});
