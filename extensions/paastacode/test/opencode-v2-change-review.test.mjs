import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createOpenCodeV2ChangeReview} from "../src/opencode-v2-change-review.mjs";

const hash=text=>createHash("sha256").update(text).digest("hex");
const scope={owner:"fixture-owner",parent:"ses_fixture",project:"fixture-project"};
const input={...scope,path:"src/title.ts",proposedText:"export const title = 'New';",roles:["Design"]};
function fixture({unverified=false,outcome,approve}={}){
 let now=0,active=true,text="export const title = 'Old';";
 const calls=[], tickets=new Map();
 const review=createOpenCodeV2ChangeReview({clock:()=>now,scopeCurrent:identity=>active&&Object.keys(scope).every(key=>identity[key]===scope[key]),
   readSource:()=>({text,hash:unverified?"0".repeat(64):hash(text)}),
   checkHumanApproval:async(binding,token)=>{
    if(approve)return approve(binding,token);
    if(tickets.get(token)!==binding.digest)return false;
    tickets.delete(token);return true;
   },
   applyExpected:async data=>{
    calls.push(data);
    if(outcome)return outcome(data);
    if(hash(text)!==data.expectedHash)return {status:"conflict"};
    text=data.text;return {status:"applied",hash:hash(text)};
   }});
 return {review,calls,tickets,switchProject:()=>{active=false;},changeText:value=>{text=value;},expire:()=>{now=300001;}};
}
test("a single exact preview is consumed once and applies only after independent human proof",async()=>{
 const f=fixture(), item=await f.review.stage(input), req={...scope,id:item.id,digest:item.digest};
 assert.equal(item.before,"export const title = 'Old';");
 assert.equal(item.after,input.proposedText);
 await assert.rejects(f.review.approve({...req,approval:true}),{status:403});
 await assert.rejects(f.review.approve({...req,digest:"0".repeat(64)}),{status:409});
 assert.deepEqual(f.calls,[]);
 f.tickets.set("human-proof",item.digest);
 const [first,second]=await Promise.allSettled([f.review.approve({...req,approval:"human-proof"}),f.review.approve({...req,approval:"human-proof"})]);
 assert.deepEqual(first.value,{id:item.id,path:input.path,state:"applied",applied:true,hash:hash(input.proposedText)});
 assert.equal(second.reason.status,409);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].expectedHash,item.expectedHash);
});
test("conflict, changed scope and expired or rejected proposals never report a write",async()=>{
 const f=fixture(), a=await f.review.stage(input);
 f.changeText("Changed since review");
 f.tickets.set("ticket",a.digest);
 assert.deepEqual(await f.review.approve({...scope,id:a.id,digest:a.digest,approval:"ticket"}),
  {id:a.id,path:input.path,state:"conflict",applied:false});
 await assert.rejects(f.review.approve({...scope,id:a.id,digest:a.digest,approval:"ticket"}),{status:409});
 const b=await f.review.stage(input);
 assert.equal(f.review.reject({...scope,id:b.id}).state,"rejected");
 const c=await f.review.stage(input);
 f.switchProject();
 await assert.rejects(f.review.approve({...scope,project:"new-project",id:c.id,digest:c.digest}),{status:404});
 await assert.rejects(f.review.approve({...scope,id:c.id,digest:c.digest}),{status:409});
 f.expire();await assert.rejects(f.review.approve({...scope,id:c.id,digest:c.digest}),{status:404});
 assert.equal(f.calls.length,1);
});
test("unsupported paths, unverified baselines and unverified write results fail closed",async()=>{
 const f=fixture();
 for(const path of ["../secret.js","src/.env","C:/root.js","src/AUX.js","src/config/secrets.py","src/file.js:other","src/file.js\\evil.js","scripts/setup.ps1"]){
  await assert.rejects(f.review.stage({...input,path}),{status:400});
 }
 await assert.rejects(fixture({unverified:true}).review.stage(input),{status:409});
 const g=fixture({outcome:()=>({status:"applied",hash:"0".repeat(64)})}),a=await g.review.stage(input);
 g.tickets.set("ticket",a.digest);
 await assert.rejects(g.review.approve({...scope,id:a.id,digest:a.digest,approval:"ticket"}),{status:502});
 await assert.rejects(g.review.approve({...scope,id:a.id,digest:a.digest,approval:"ticket"}),{status:409});
});
