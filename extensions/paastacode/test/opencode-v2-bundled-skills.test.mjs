import {defaultAgentWorkflows} from "../src/default-agent-workflows.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {listBundledV2Skills,resolveBundledV2Skills} from "../src/opencode-v2-bundled-skills.mjs";

const rtl="paasta-rtl-ui",tests="paasta-test-planning",perf="paasta-frontend-performance",docs="paasta-project-docs";
const pick=(text,state,cloud)=>resolveBundledV2Skills({text,state,cloud});
test("only explicit current-message bundled mentions attach bounded first-party guidance",()=>{
 const text="برای طراحی RTL از "+["(@skill:"+rtl+")","@skill:"+tests,"@skill:"+docs].join("، ")+" استفاده کن.";
 const result=pick(text,{});
 assert.equal(result.text,text);
 assert.deepEqual(result.selected,[rtl,tests]);assert.deepEqual(result.unavailable,[docs]);
 assert.equal(result.attachment?.type,"text");assert.equal(result.attachment?.synthetic,true);
 assert.match(result.attachment.text,/explicitly selected.*do not authorize/s);
 assert.match(result.attachment.text,/RTL interface review/);
 assert.match(result.attachment.text,/Test planning and regression/);
 assert.doesNotMatch(result.attachment.text,/https?:\/\/|github|project-docs|برای/);
 assert.ok(Buffer.byteLength(result.attachment.text)<=4096);
 assert.deepEqual(pick("Help improve the UI without picking a skill.",{}).selected,[]);
 assert.deepEqual(pick("@skill:"+rtl+" @SKILL:"+rtl+" @mcp:"+docs,{}).selected,[rtl]);
});
test("slash commands require a real brief, unwrap only that brief, and never activate secondary mentions",()=>{
 const out=pick("/skill "+docs+"  Write a short README.\nUse the current layout. ",{});
 assert.equal(out.text,"Write a short README.\nUse the current layout.");
 assert.deepEqual(out.selected,[docs]);
 const nested=pick("/skill "+docs+" Explain @skill:"+rtl,{});
 assert.equal(nested.text,"Explain @skill:"+rtl);assert.deepEqual(nested.selected,[docs]);
 for(const text of ["/skill "+docs,"/skill "+docs+"\t","/skill ./skill-secret.md","/skill not-bundled Use @skill:"+rtl]){
   const refused=pick(text,{});
   assert.equal(refused.text,text);
   assert.equal(refused.attachment,null);
   assert.deepEqual(refused.selected,[]);
 }
});
test("project opt-outs and same-name custom overrides cannot expose arbitrary skill files",()=>{
 const state={defaultSkillOptOut:{[rtl]:true},skills:{
   [tests]:{builtIn:true,enabled:true,instructions:"private-user-skill",files:["C:\\private.txt"]},
   "other-skill":{enabled:true,instructions:"not part of the application"}
 }};
 assert.deepEqual(listBundledV2Skills(state).map(x=>x.id),[perf,docs,...defaultAgentWorkflows.map(row=>row.name)]);
 assert.deepEqual(listBundledV2Skills(state,{cloud:true}),[]);
 const text="@skill:"+rtl+" @skill:"+tests+" @skill:other-skill @skill:"+perf;
 const result=pick(text,state);
 assert.deepEqual(result.selected,[perf]);
 assert.deepEqual(result.unavailable,[rtl,tests,"other-skill"]);
 assert.doesNotMatch(JSON.stringify(result.attachment),/private-user|private.txt|not part of the application/);
 assert.equal(pick("@skill:"+perf,state,true).attachment,null);
 const blocked=pick("/skill "+rtl+" Build.",state);
 assert.equal(blocked.text,"/skill "+rtl+" Build.");assert.equal(blocked.attachment,null);
});
test("quoted or code mentions, emailed markers, URLs, and local paths do not grant selection",()=>{
 const id="@skill:"+rtl;
 const tick=String.fromCharCode(96);
 const samples=[
  "> Please use "+id,
  "    "+id,
  tick.repeat(3)+"txt\n"+id+"\n"+tick.repeat(3),
  "~~~txt\n"+id+"\n~~~",
  "Hello "+tick+id+tick,
  "Nested code "+tick.repeat(2)+" foo "+tick+" "+id+" "+tick+" bar "+tick.repeat(2),
  "<code> "+id+" </code>",
  "[link](https://test.invalid?x="+id+")",
  "[literal "+id+"](https://test.invalid)",
  "test@skill:"+rtl,
  "https://test.invalid/"+id,
  "Quote: '"+id+"'",
  "Path: ./"+id+".md",
  id+".md",
  id+"-"+("x".repeat(90)),
  "a".repeat(160001)+" "+id
 ];
 for(const sample of samples){
   const value=pick(sample,{});
   assert.equal(value.attachment,null,sample.slice(0,100));
 }
 assert.deepEqual(pick("See [source](https://example.test/). "+id+" Thanks.",{}).selected,[rtl]);
});
