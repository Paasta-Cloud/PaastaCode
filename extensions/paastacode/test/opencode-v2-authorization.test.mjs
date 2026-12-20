import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {createOpenCodeV2PermissionBridge,assertOpenCodeV2BillingScope} from "../src/opencode-v2-authorization.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";

const row={id:"per_test",sessionID:"ses_owner",action:"fixture.inspect",resources:["fixture.txt"],metadata:{private:"do not expose"}};
test("ownership, explicit one-shot consent, and native decision field",async()=>{
 const calls=[];let consume=false;const bridge=createOpenCodeV2PermissionBridge({
   ownsSession:id=>id===row.sessionID,consumeConsent:arg=>consume&&arg.consent==="exact"&&arg.request.action==="fixture.inspect",
   request:async(path,options)=>{calls.push([path,options]);return options.method==="POST"?{status:204}:{status:200,data:{data:row}};},
 });
 await assert.rejects(bridge.reply("ses_other",row.id,{decision:"once",consent:"exact"}),{status:404});
 await assert.rejects(bridge.reply(row.sessionID,row.id,{decision:"always",consent:"exact"}),{status:400});
 assert.equal(calls.length,0);
 await assert.rejects(bridge.reply(row.sessionID,row.id,{decision:"once",consent:"exact"}),{status:403});
 assert.equal(calls.length,1);
 consume=true;
 assert.equal(await bridge.reply(row.sessionID,row.id,{decision:"once",consent:"exact"}),true);
 assert.deepEqual(calls.at(-1),["/api/session/ses_owner/permission/per_test/reply",{method:"POST",body:{decision:"once"}}]);
});
test("rejects a replaced permission after the owner has approved the earlier representation",async()=>{
 let read=0;const bridge=createOpenCodeV2PermissionBridge({
   ownsSession:()=>true,consumeConsent:()=>true,
   request:async(path,options)=>{assert.equal(options.method,"GET");return {status:200,data:{data:++read===1?row:{...row,resources:["different.txt"]}}};},
 });
 await assert.rejects(bridge.reply(row.sessionID,row.id,{decision:"once",consent:"exact"}),{status:409});
});
test("billing scope must be exact and a real pre-dispatch authorization is required",async()=>{
 const model="fixture-model",owner="fixture-owner",path="/chat/completions",dispatchID="fixture-dispatch";
 const seen=[];
 const config={headers:{"x-opencode-session-id":"ses_child","x-opencode-parent-session-id":"ses_parent"},
   owner,providerModel:model,requestPath:path,
   lookup:id=>id==="ses_child"?{sessionID:id,parentID:"ses_parent",owner,model,path,dispatchID}:{sessionID:id,owner,dispatchID},
   authorize:scope=>(seen.push(scope),true),
 };
 assert.equal((await assertOpenCodeV2BillingScope(config)).id,"ses_child");
 for(const bad of [{headers:{"x-session-id":"ses_child"}},
   {headers:{"x-opencode-session-id":["ses_child"],"x-opencode-parent-session-id":"ses_parent"}},
   {headers:{"x-opencode-session-id":"ses_child","x-opencode-parent-session-id":"ses_decoy"}},
   {owner:"other"},{providerModel:"other"},{requestPath:"/responses"},{authorize:()=>false}]){
   await assert.rejects(assertOpenCodeV2BillingScope({...config,...bad}),{status:403});
 }
 assert.equal(seen.length,1);
});

const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("real v2 explicit one-shot approval and rejection stay confined to the synthetic session",{skip:!binary},async()=>{
 await withOpenCodeV2Lab(binary,async({request})=>{
   const sid=(await request("/api/session",{method:"POST",body:{title:"test",permissions:[{action:"fixture.inspect",resource:"fixture.txt",effect:"ask"}]}})).data.data.id;
   const pending=x=>request("/api/session/"+sid+"/permission",{method:"POST",body:{id:x,action:"fixture.inspect",resources:["fixture.txt"]}});
   const bridge=createOpenCodeV2PermissionBridge({request,ownsSession:id=>id===sid,
     consumeConsent:({consent,decision,request})=>consent===request.id+":"+decision});
   for(const [suffix,decision] of [["one","once"],["two","reject"]]){
     const rid="per_fixture_"+suffix;
     const done=pending(rid).then(data=>({data}),error=>({error}));
     let found;
     for(let i=0;i<20&&!found;i++){
       found=(await bridge.list(sid)).find(item=>item.id===rid);
       if(!found)await delay(35);
     }
     if(!found){const result=await done;assert.fail(JSON.stringify(result));}
     assert.deepEqual(found,{id:rid,sessionID:sid,action:"fixture.inspect",resources:["fixture.txt"]});
     assert.equal(await bridge.reply(sid,rid,{decision,consent:rid+":"+decision}),true);
     const result=await done;if(result.error)throw result.error;
     assert.equal(result.data.status,200);
     assert.equal(result.data.data.data.effect,"ask", "create reports the original rule evaluation, not the later operator decision");
     assert.deepEqual(await bridge.list(sid),[]);
   }
 });
});

