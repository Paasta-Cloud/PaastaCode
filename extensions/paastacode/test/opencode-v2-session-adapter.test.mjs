import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {createOpenCodeV2SessionAdapter} from "../src/opencode-v2-session-adapter.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";

const workspace=resolve("synthetic-test");
const row={id:"ses_owner",title:"Fixture",location:{directory:workspace},time:{created:1,updated:1}};
function fixture(handler,options={}){
 const calls=[];
 const adapter=createOpenCodeV2SessionAdapter({workspace,ownsSession:id=>id===row.id,recordSession:()=>{},...options,
   request:async(path,options)=>{calls.push([path,options]);return handler(path,options);}});
 return {adapter,calls};
}
test("owner guard is applied before remote object retrieval, even for guessed IDs",async()=>{
 const {adapter,calls}=fixture(()=>assert.fail("should not dispatch"));
 for(const [suffix,method] of [["","GET"],["/message","GET"],["","DELETE"],["/abort","POST"]]){
   await assert.rejects(adapter.call("/session/ses_other"+suffix,{method}),error=>[404,501].includes(error.status));
 }
 assert.deepEqual(calls,[]);
});
test("reject security sensitive legacy fields and all active/replayed prompts",async()=>{
 const {adapter,calls}=fixture(()=>assert.fail("should not dispatch"),{isolatedExclusive:true});
 for(const [path,method,body] of [["/session","POST",{permission:[]}],["/session/ses_owner","PATCH",{title:"a",permission:[]}],
   ["/session/ses_owner/prompt_async","POST",{parts:[{type:"text",text:"test"}]}],
   ["/session/ses_owner/message","POST",{parts:[{type:"file",url:"https://invalid.local"}]}]]){
   await assert.rejects(adapter.call(path,{method,body}),{status:501});
 }
 assert.deepEqual(calls,[]);
});
test("normalizes list, pages correctly, and keeps foreign owners and workspaces out",async()=>{
 const {adapter,calls}=fixture(path=>path.includes("cursor")?
   {status:200,data:{data:[],cursor:{next:null}}}:
   {status:200,data:{data:[row,{...row,id:"ses_other"},{...row,id:"ses_differentws",location:{directory:resolve("other")}}],cursor:{next:"opaque"}}},
   {ownsSession:id=>id!=="ses_other"});
 assert.deepEqual(await adapter.call("/session"),[{id:row.id,title:row.title,directory:workspace,time:row.time}]);
 assert.equal(calls.length,2);
});
test("engine errors are exact and raw output is not exposed",async()=>{
 const {adapter}=fixture(()=>({status:404,data:{_tag:"SessionNotFoundError",message:"private fixture"}}));
 await assert.rejects(adapter.call("/session/ses_owner"),error=>error.status===404&&error.message==="opencode_v2_session_not_found");
 const other=fixture(()=>({status:200,data:{html:"not-json"}}));
 await assert.rejects(other.adapter.call("/session/ses_owner"),{status:502});
});
test("only plain validated user rows form a V1 transcript, unknown rows fail without truncation",async()=>{
 let nativeType="user";
 const {adapter}=fixture(path=>path.includes("/message?")?
   {status:200,data:{data:[{id:"msg_fixture",sessionID:row.id,type:nativeType,time:{created:2},payload:{text:"Hello"}}],cursor:{next:null}}}:
   {status:200,data:{data:row}});
 assert.deepEqual(await adapter.call("/session/ses_owner/message?limit=1"),[{info:{id:"msg_fixture",sessionID:row.id,role:"user",time:{created:2}},parts:[{type:"text",text:"Hello"}]}]);
 nativeType="assistant";
 await assert.rejects(adapter.call("/session/ses_owner/message"),{status:501});
});
test("does not claim to interrupt when native reports nothing running",async()=>{
 const {adapter}=fixture(path=>path.endsWith("/interrupt")?{status:200,data:{interrupted:false}}:{status:200,data:{data:row}});
 assert.equal(await adapter.call("/session/ses_owner/abort",{method:"POST"}),false);
});
test("deletion refuses possible implicit cascade",async()=>{
 const {adapter,calls}=fixture(path=>path.includes("parentID=")?{status:200,data:{data:[{}]}}:{status:200,data:{data:row}},{isolatedExclusive:true});
 await assert.rejects(adapter.call("/session/ses_owner",{method:"DELETE"}),{status:409});
 assert.equal(calls.some(([,opts])=>opts.method==="DELETE"),false);
});

const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("real isolated OpenCode 2.6.6 handles lifecycle and does not dispatch a model",{skip:!binary},async()=>{
 await withOpenCodeV2Lab(binary,async({request,workspace,version})=>{
   assert.equal(version,"2.6.6");
   const owned=new Set();
   const adapter=createOpenCodeV2SessionAdapter({request,workspace,ownsSession:id=>owned.has(id),recordSession:id=>owned.add(id),isolatedExclusive:true});
   const one=await adapter.call("/session",{method:"POST",body:{title:"Owned test"}});
   const outsider=(await request("/api/session",{method:"POST",body:{title:"Outside owner"}})).data.data;
   assert.deepEqual((await adapter.call("/session")).map(row=>row.id),[one.id]);
   await assert.rejects(adapter.call("/session/"+outsider.id),{status:404});
   assert.equal((await adapter.call("/session/"+one.id)).title,"Owned test");
   assert.deepEqual(await adapter.call("/session/"+one.id+"/message"),[]);
   const staged=await adapter.stageFixtureText(one.id,"No-resume fixture");
   assert.equal(staged.queued,true);
   const inbox=await request("/api/session/"+one.id+"/inbox");
   assert.equal(inbox.data.data[0].payload.text,"No-resume fixture");
   assert.deepEqual(await adapter.call("/session/"+one.id+"/message"),[], "staged input is not a completed message");
   assert.deepEqual(await adapter.call("/session/status"),{});
   assert.equal(await adapter.call("/session/"+one.id+"/abort",{method:"POST"}),false);
   assert.equal((await adapter.call("/session/"+one.id,{method:"PATCH",body:{title:"Updated fixture"}})).title,"Updated fixture");
   const child=await adapter.call("/session",{method:"POST",body:{title:"Child fixture",parentID:one.id}});
   assert.deepEqual((await adapter.call("/session/"+one.id+"/children")).map(row=>row.id),[child.id]);
   await assert.rejects(adapter.call("/session/"+one.id,{method:"DELETE"}),{status:409});
   assert.equal(await adapter.call("/session/"+child.id,{method:"DELETE"}),true);
   assert.equal(await adapter.call("/session/"+one.id,{method:"DELETE"}),true);
   await assert.rejects(adapter.call("/session/"+one.id),{status:404});
   assert.equal((await request("/api/session/"+outsider.id)).status,200);
 });
});


test("switching away from a model with a native variant preserves the surrounding conversation",async()=>{
 const id=row.id;
 const user={id:"msg_first",sessionID:id,type:"user",time:{created:1},payload:{text:"test"}};
 const switched={id:"msg_switched",sessionID:id,type:"model-switched",time:{created:2},
   model:{id:"fixture-next",providerID:"paasta"},previous:{id:"fixture-last",providerID:"paasta",variant:"default"}};
 const following={id:"msg_final",sessionID:id,type:"assistant",time:{created:3},content:[]};
 const {adapter}=fixture(path=>path.includes("/message?")?
   {status:200,data:{data:[following,switched,user],cursor:{next:null}}}:{status:200,data:{data:row}},
   {projectMessages:rows=>rows});
 assert.deepEqual(await adapter.call("/session/"+id+"/message?limit=8"),[user,following]);
 switched.previous.variant="bad\nline";
 await assert.rejects(adapter.call("/session/"+id+"/message?limit=8"),{status:502});
});
