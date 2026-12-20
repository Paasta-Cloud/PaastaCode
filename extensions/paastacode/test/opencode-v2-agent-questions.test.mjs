import test from "node:test";
import assert from "node:assert/strict";
import {createOpenCodeV2AgentQuestionChannel,isOpenCodeV2AgentQuestionID,openCodeV2AgentQuestionTemplates} from "../src/opencode-v2-agent-questions.mjs";
import {publicAgentQuestion,questionReply} from "../src/agent-questions.mjs";
const owner="ses_owner",other="ses_other",expires=()=>Date.now()+15000;
test("trusted options round trip through V1 validation as enum only, exactly once",async()=>{
 const q=createOpenCodeV2AgentQuestionChannel({ownsSession:id=>id===owner,locale:()=>"fa"});
 const result=q.ask({sessionID:owner,template:"priority",expires:expires(),questions:["untrusted"]});
 const [raw]=q.list(),view=publicAgentQuestion(raw);
 assert.ok(isOpenCodeV2AgentQuestionID(view.id));
 assert.ok(!JSON.stringify(raw).includes("untrusted"));
 assert.equal(view.questions[0].custom,false);
 const answer={id:view.id,reject:false,answers:[[view.questions[0].options[1].label]]};
 assert.deepEqual(questionReply(view,answer).body.answers,answer.answers);
 assert.equal(q.reply({...answer,sessionID:other}),false);
 assert.equal(q.reply({...answer,sessionID:owner,answers:[["arbitrary"]]}),false);
 assert.deepEqual(await q.ask({sessionID:owner,template:"scope",expires:expires()}),{code:"question-busy"});
 assert.equal(q.reply({...answer,sessionID:owner}),true);
 assert.equal(q.reply({...answer,sessionID:owner}),false);
 assert.deepEqual(await result,{code:"question-answered",choice:"logic"});
 assert.deepEqual(q.list(),[]);
});
test("reject, cancel, expiry, logout and no untrusted templates",async()=>{
 let time=1000,owned=true;
 const q=createOpenCodeV2AgentQuestionChannel({ownsSession:id=>owned&&id===owner,now:()=>time});
 assert.deepEqual(openCodeV2AgentQuestionTemplates,["backendPreview","priority","detail","scope","strategy"]);
 for(const template of ["https://bad.invalid","password","__proto__","constructor",{toString(){return "scope";}}]){
   assert.deepEqual(await q.ask({sessionID:owner,template,expires:1100}),{code:"question-invalid"});
 }
 assert.deepEqual(await q.ask({sessionID:other,template:"scope",expires:1100}),{code:"question-unavailable"});
 const a=q.ask({sessionID:owner,template:"scope",expires:1100}),[raw]=q.list();
 assert.equal(q.reply({sessionID:owner,id:raw.id,reject:true,answers:[]}),false);
 assert.equal(q.reply({sessionID:owner,id:raw.id,reject:true}),true);
 assert.deepEqual(await a,{code:"question-rejected"});
 const controller=new AbortController();
 const b=q.ask({sessionID:owner,template:"strategy",expires:1100,signal:controller.signal});
 controller.abort();assert.deepEqual(await b,{code:"question-cancelled"});
 const c=q.ask({sessionID:owner,template:"priority",expires:1100});
 time=1100;assert.deepEqual(q.list(),[]);assert.deepEqual(await c,{code:"question-expired"});
 const d=q.ask({sessionID:owner,template:"scope",expires:1200});
 owned=false;assert.deepEqual(q.list(),[]);assert.deepEqual(await d,{code:"question-cancelled"});
 owned=true;const e=q.ask({sessionID:owner,template:"scope",expires:1200});
 q.close();assert.deepEqual(await e,{code:"question-cancelled"});
 assert.deepEqual(await q.ask({sessionID:owner,template:"scope",expires:1200}),{code:"question-unavailable"});
});
