import test from "node:test";
import assert from "node:assert/strict";
import {createOpenCodeV2PlanTeam} from "../src/opencode-v2-plan-team.mjs";
const scope={owner:"fixture-owner",parent:"ses_fixture",model:"fixture-model",
 brief:"متن یک فرم را واضح‌تر کن",intent:"plan",confirmed:true,approvedCount:3};
test("an explicit authorized text team runs three bounded roles and reports only facts",async()=>{
 const starts=[],auth=[];
 const manager=createOpenCodeV2PlanTeam({scopeCurrent:()=>true,
  authorize:info=>{auth.push(info);return true;},dispatch:async job=>{starts.push(job);return job.role==="design"?null:"طرح آزمایشی";}});
 const output=await manager.run(scope);
 assert.equal(auth[0].count,3);
 assert.deepEqual(starts.map(job=>job.role),["specification","design","verification"]);
 assert.ok(starts.every(job=>job.model===scope.model&&!Object.hasOwn(job,"tools")&&job.text.includes(JSON.stringify(scope.brief))));
 assert.equal(output.capability,"text-plan");
 assert.deepEqual(output.leader.facts,{total:3,complete:2,failed:1,cancelled:0,active:0,changes:0});
});
test("rejects unconfirmed, wrongly counted, unscoped, denied or unknown jobs without dispatch",async()=>{
 let called=0;
 const manager=createOpenCodeV2PlanTeam({dispatch:()=>called++,scopeCurrent:({owner})=>owner===scope.owner,authorize:()=>false});
 await assert.rejects(manager.run({...scope,confirmed:false}),{status:400});
 await assert.rejects(manager.run({...scope,approvedCount:2}),{status:400});
 await assert.rejects(manager.run({...scope,intent:"execute"}),{status:400});
 await assert.rejects(manager.run({...scope,owner:"other"}),{status:404});
 await assert.rejects(manager.run(scope),{status:403});
 assert.equal(called,0);
});
test("cancel aborts owner-bound worker callbacks and does not start further workers",async()=>{
 const signaled=[];
 const manager=createOpenCodeV2PlanTeam({scopeCurrent:()=>true,authorize:()=>true,
  dispatch:({signal})=>{signaled.push(signal);return new Promise(()=>{});}});
 const running=manager.run({...scope,intent:"test-plan",approvedCount:2});
 while(signaled.length<1)await new Promise(resolve=>setImmediate(resolve));
 await assert.rejects(manager.run(scope),{status:409});
 assert.equal(manager.stop("other",scope.parent),false);
 assert.equal(manager.stop(scope.owner,scope.parent),true);
 assert.equal((await running).phase,"cancelled");
 assert.equal(signaled.length,1);assert.equal(signaled[0].aborted,true);
});
