
import {test} from "node:test";
import assert from "node:assert/strict";
import {publicAgentQuestion,questionReply} from "../src/agent-questions.mjs";
const raw={id:"que_fixture",sessionID:"ses_current",questions:[
 {question:"Pick one",options:[{label:"A",description:"first"},{label:"B"}],custom:false},
 {question:"Pick or add",options:[{label:"C"}],multiple:true}
 ],tool:{callID:"not-public"},secret:"never serialized"};
test("UI receives only a bounded question and valid option or custom replies",()=>{
 const q=publicAgentQuestion(raw);
 assert.deepEqual(Object.keys(q),["id","sessionID","questions"]);
 assert.deepEqual(questionReply(q,{id:q.id,reject:false,answers:[["A"],["C","other","C"]]}),{method:"POST",body:{answers:[["A"],["C","other"]]}});
 assert.deepEqual(questionReply(q,{id:q.id,reject:true}),{method:"POST"});
 for(const answers of [[["outside"],["C"]],[["A","B"],["C"]],[["A"],[]],[["A"],["one","two"]]])assert.throws(()=>questionReply(q,{id:q.id,reject:false,answers}));
 assert.throws(()=>questionReply(q,{id:"que_other",reject:true}));
 assert.throws(()=>questionReply(q,{id:q.id,reject:true,answers:[]}));
 assert.equal(publicAgentQuestion({...raw,id:"que_../../"}),null);
});

test("credential solicitations expose only the refusal and only support reject",()=>{
  for(const candidate of [
    {question:"Paste your GitHub token",options:[]},
    {question:"لطفاً رمز عبور را وارد کنید.",options:[]},
    {question:"کد یک‌بار مصرف را بفرست",options:[]},
    {header:"OTP",question:"What are the six digits?",options:[]},
    {question:"What should I use?",options:[{label:"Manual",description:"Send your bot token"}]},
    {question:"Password?",options:[]}
  ]){
    const q=publicAgentQuestion({...raw,questions:[...raw.questions,candidate]});
    assert.equal(q.questions.length,1);assert.equal(q.questions[0].blocked,true);
    assert.deepEqual(q.questions[0].options,[]);assert.equal(q.questions[0].custom,false);
    assert(!JSON.stringify(q).includes(candidate.question));
    assert.throws(()=>questionReply(q,{id:q.id,reject:false,answers:[["dummy"]]}));
    assert.deepEqual(questionReply(q,{id:q.id,reject:true}),{method:"POST"});
  }
});
test("ordinary clarifications about sign-in configuration are permitted",()=>{
  const questions=[
    {question:"Which secure credential storage strategy should the app use?",options:[{label:"OS keychain"},{label:"Environment variable"}]},
    {question:"نام متغیر محیطی چیست؟",options:[]}
  ];
  const q=publicAgentQuestion({...raw,questions});assert.equal(q.questions[0].blocked,undefined);
  assert.deepEqual(questionReply(q,{id:q.id,reject:false,answers:[["OS keychain"],["APP_SETTING"]]}).body.answers,[["OS keychain"],["APP_SETTING"]]);
});
