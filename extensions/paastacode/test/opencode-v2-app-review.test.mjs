import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {createOpenCodeV2AppReview} from "../src/opencode-v2-app-review.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";

const session="ses_test",id="per_review";
const item={sessionID:session,id,action:"fixture.inspect",resources:["fixture.txt"],metadata:{authorization:"PRIVATE"}};
const reviewable=[{action:item.action,resources:item.resources}];

test("staged app maps only reviewed owned native permissions and configured MCP statuses",async()=>{
 let account="one",native=item,posts=0,time=0;
 const transport={async request(path,{method,body}){
   if(path==="/api/mcp")return {status:200,data:{data:[{name:"fixture",status:{status:"disabled"}},{name:"private",status:{status:"connected"}}]}};
   if(method==="POST"){posts++;assert.deepEqual(body,{decision:"once"});return {status:204};}
   return {status:200,data:{data:path.endsWith("/"+id)?native:[native,{...native,id:"per_unknown",action:"other.use"}]}};
 }};
 const app=createOpenCodeV2AppReview({transport,configuredMcp:["fixture"],activeScope:()=>account,ownsSession:x=>x===session,reviewable,clock:()=>time});
 assert.deepEqual(await app.call("/mcp"),{fixture:{status:"disabled"}});
 await assert.rejects(app.call("/mcp",{method:"POST"}),{status:400});
 await assert.rejects(app.call("/permissions?session=ses_other"),{status:404});
 const path="/permissions?session="+session;
 const rows=await app.call(path);
 assert.equal(rows.length,1);const [row]=rows;
 assert.deepEqual({...row,reviewVersion:undefined},{id,sessionID:session,permission:item.action,patterns:item.resources,reviewVersion:undefined});
 assert.deepEqual(await app.call(path),rows);
 const submit=(reviewVersion,reply="once")=>app.call("/permission",{method:"POST",body:{id,sessionID:session,reply,reviewVersion}});
 assert.equal(posts,0);
 await assert.rejects(submit(row.reviewVersion,"always"),{status:400});
 native={...item,resources:["different.txt"]};
 await assert.rejects(submit(row.reviewVersion),{status:403});
 assert.equal(posts,0);
 native=item;time=120_001;
 await assert.rejects(submit(row.reviewVersion),{status:404});
 const [newRow]=await app.call(path);
 account="two";await assert.rejects(submit(newRow.reviewVersion),{status:404});
 account="one";
 const [accepted]=await app.call(path);
 assert.equal(await submit(accepted.reviewVersion),true);
 await assert.rejects(submit(accepted.reviewVersion),{status:404});
 assert.equal(posts,1);
});
const candidate=process.env.PAASTACODE_V2_LAB_BINARY||process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("isolated native app asks once and accepts explicit exact review, keeping built-in tools denied",{skip:!candidate,timeout:40_000},async()=>{
 await withOpenCodeV2Lab(candidate,async(lab)=>{
   const opened=await lab.request("/api/session",{method:"POST",body:{title:"Synthetic app review",
     permissions:[{action:"*",resource:"*",effect:"deny"},{action:item.action,resource:item.resources[0],effect:"ask"}]}});
   assert.equal(opened.status,200);const sid=opened.data.data.id;
   const pending=lab.request("/api/session/"+sid+"/permission",{method:"POST",body:{id,action:item.action,resources:item.resources}}).catch(error=>({error}));
   const app=createOpenCodeV2AppReview({transport:lab,configuredMcp:[],activeScope:()=>"isolated",ownsSession:x=>x===sid,reviewable});
   let cards=[];
   for(let i=0;i<30&&!cards.length;i++){cards=await app.call("/permissions?session="+sid);if(!cards.length)await delay(35);}
   assert.equal(cards.length,1);
   const p={method:"POST",body:{id,sessionID:sid,reply:"once",reviewVersion:cards[0].reviewVersion}};
   assert.equal(await app.call("/permission",p),true);
   assert.equal((await pending).status,200);
   assert.deepEqual(await app.call("/permissions?session="+sid),[]);
   await assert.rejects(app.call("/permission",p),{status:404});
 });
});
