import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,realpath,writeFile,readFile,rm,link} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createOpenCodeV2EditBroker} from "../src/opencode-v2-workspace-edit.mjs";

const sessionID="ses_fixtureEdit",foreign="ses_foreignEdit",accountId="fixture-account";
const source="const before = 1;\nexport {before};\n";
const editText="const before = 2;";
const actual=source.replace("const before = 1;",editText);
const hash=x=>createHash("sha256").update(x).digest("hex");
const edit=(extra={})=>({path:"fixture.js",expected:hash(source),find:"const before = 1;",text:editText,...extra});
const get=(review,consent)=>({sessionID,reviewId:review.reviewId,patchHash:review.patchHash,consent});

test("reviewed replacement binds exact patch and ownership, applies once, and never edits before approval",async()=>{
 const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-edit-test-")));
 const file=join(workspace,"fixture.js");
 let approved,seen=0;
 const broker=createOpenCodeV2EditBroker({workspace,accountId,
   ownsSession:scope=>scope.sessionID===sessionID&&scope.accountId===accountId&&scope.workspace===workspace,
   consumeApproval:({consent,scope,review})=>{
     seen++;
     return consent==="user-approved"&&scope.accountId===accountId&&scope.workspace===workspace&&scope.sessionID===sessionID&&
       scope.patchHash===approved.patchHash&&scope.reviewId===approved.reviewId&&review.edit.before==="const before = 1;"&&
       review.edit.after===editText&&review.edit.expected===hash(source)&&review.edit.afterSha256===hash(actual);
   }});
 try{
   await writeFile(file,source);
   approved=await broker.review({sessionID,edit:edit()});
   assert.equal(await readFile(file,"utf8"),source);
   assert.deepEqual(approved.edit.lineChanges,{added:1,removed:1,exact:true});
   const submit=get(approved,"user-approved");
   await assert.rejects(broker.apply({...submit,sessionID:foreign}),{code:"v2_workspace_edit_review_not_found"});
   await assert.rejects(broker.apply({...submit,patchHash:"0".repeat(64)}),{code:"v2_workspace_edit_patch_changed"});
   assert.equal(seen,0);
   const attempts=await Promise.allSettled([broker.apply(submit),broker.apply(submit)]);
   assert.equal(attempts.filter(x=>x.status==="fulfilled").length,1);
   const result=attempts.find(x=>x.status==="fulfilled").value;
   assert.equal(result.sha256,hash(actual));
   assert.equal(await readFile(file,"utf8"),actual);
   assert.equal(seen,1);
 }finally{broker.close();await rm(workspace,{recursive:true,force:true});}
});

test("rejects foreign scopes, changed sources, ambiguous edits, linked paths and credentials",async()=>{
 const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-edit-fail-")));
 const file=join(workspace,"fixture.js");
 let available=true;
 const broker=createOpenCodeV2EditBroker({workspace,accountId,ownsSession:scope=>available&&scope.sessionID===sessionID,
   consumeApproval:({consent})=>consent==="once"});
 try{
   await writeFile(file,source);
   const first=await broker.review({sessionID,edit:edit()});
   await assert.rejects(broker.apply(get(first,"no")),{code:"v2_workspace_edit_confirmation_required"});
   await assert.rejects(broker.apply(get(first,"once")),{code:"v2_workspace_edit_review_not_found"});
   const second=await broker.review({sessionID,edit:edit()});
   await writeFile(file,"New file content.\n");
   await assert.rejects(broker.apply(get(second,"once")),{code:"v2_workspace_edit_source_changed"});
   assert.equal(await readFile(file,"utf8"),"New file content.\n");
   await writeFile(file,source);
   const rejected=await broker.review({sessionID,edit:edit()});
   assert.equal(await broker.reject({sessionID,reviewId:rejected.reviewId}),true);
   await assert.rejects(broker.apply(get(rejected,"once")),{code:"v2_workspace_edit_review_not_found"});
   await assert.rejects(broker.review({sessionID,edit:edit({text:""})}),{code:"v2_workspace_edit_patch_invalid"});
   await assert.rejects(broker.review({sessionID,edit:edit({action:"remove"})}),{code:"v2_workspace_edit_patch_invalid"});
   await assert.rejects(broker.review({sessionID,edit:edit({text:"paasta_"+"x".repeat(25)})}),{code:"v2_workspace_edit_patch_invalid"});
   await writeFile(join(workspace,".env"),source);
   await assert.rejects(broker.review({sessionID,edit:edit({path:".env"})}),{code:"v2_workspace_edit_source_unavailable"});
   await assert.rejects(broker.review({sessionID,edit:edit({path:"../fixture.js"})}),{code:"v2_workspace_edit_source_unavailable"});
   await writeFile(join(workspace,"double.js"),source+source);
   await assert.rejects(broker.review({sessionID,edit:edit({path:"double.js",expected:hash(source+source)})}),{code:"v2_workspace_edit_source_unavailable"});
   await link(file,join(workspace,"linked.js"));
   await assert.rejects(broker.review({sessionID,edit:edit({path:"linked.js"})}),{code:"v2_workspace_edit_source_unavailable"});
   available=false;
   await assert.rejects(broker.review({sessionID,edit:edit()}),{code:"v2_workspace_edit_review_not_found"});
 }finally{broker.close();await rm(workspace,{recursive:true,force:true});}
});

test("batch review is aggregate, fully preflighted, and applies 2–4 exact replacements once",async()=>{
 const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-edit-batch-")));
 const first=join(workspace,"fixture.js"),second=join(workspace,"second.js");
 const edits=[edit(),edit({path:"second.js"})];
 let proof,alterSecond=false;
 const broker=createOpenCodeV2EditBroker({workspace,accountId,ownsSession:scope=>scope.sessionID===sessionID,
   consumeApproval:async({scope,review,consent})=>{
     if(alterSecond)await writeFile(second,"Changed elsewhere");
     return consent==="once"&&scope.patchHash===proof.patchHash&&JSON.stringify(review)===JSON.stringify(proof);
   }});
 try{
   await writeFile(first,source);await writeFile(second,source);
   for(const bad of [[edits[0]],Array(5).fill(edits[0]),[edits[0],edits[0]]])
     await assert.rejects(broker.reviewBatch({sessionID,edits:bad}),{code:"v2_workspace_edit_batch_invalid"});
   proof=await broker.reviewBatch({sessionID,edits});
   assert.equal(proof.edits.length,2);
   assert.ok(proof.edits.every(patch=>patch.expected===hash(source)&&patch.afterSha256===hash(actual)));
   const req=get(proof,"once");
   await assert.rejects(broker.apply(req),{code:"v2_workspace_edit_review_not_found"});
   await assert.rejects(broker.applyBatch({...req,patchHash:"0".repeat(64)}),{code:"v2_workspace_edit_patch_changed"});
   assert.equal(await readFile(first,"utf8"),source);
   alterSecond=true;
   await assert.rejects(broker.applyBatch(req),{code:"v2_workspace_edit_source_changed"});
   assert.equal(await readFile(first,"utf8"),source);
   await writeFile(second,source);
   alterSecond=false;
   proof=await broker.reviewBatch({sessionID,edits});
   const result=await broker.applyBatch(get(proof,"once"));
   assert.equal(result.status,"applied");
   assert.deepEqual(result.files.map(x=>[x.path,x.state,x.sha256]),[["fixture.js","applied",hash(actual)],["second.js","applied",hash(actual)]]);
   assert.equal(await readFile(first,"utf8"),actual);
   assert.equal(await readFile(second,"utf8"),actual);
   await assert.rejects(broker.applyBatch(get(proof,"once")),{code:"v2_workspace_edit_review_not_found"});
 }finally{broker.close();await rm(workspace,{recursive:true,force:true});}
});

test("batch failure after first write compensates matching bytes and does not overwrite intervening changes",async()=>{
 for(const definition of ["rollback","third-party"]){
   const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-edit-rollback-")));
   const first=join(workspace,"fixture.js"),second=join(workspace,"second.js");
   let applying=false,interrupted=false;
   const broker=createOpenCodeV2EditBroker({workspace,accountId,ownsSession:async scope=>{
     if(applying&&!interrupted&&await readFile(first,"utf8")===actual){
       interrupted=true;
       if(definition==="third-party")await writeFile(first,"Intervening source edit");
       return false;
     }
     return scope.sessionID===sessionID;
   },consumeApproval:()=>true});
   try{
     await writeFile(first,source);await writeFile(second,source);
     const proof=await broker.reviewBatch({sessionID,edits:[edit(),edit({path:"second.js"})]});
     applying=true;
     const result=await broker.applyBatch(get(proof,"once"));
     assert.equal(interrupted,true);
     assert.equal(result.ok,false);
     assert.equal(result.status,definition==="rollback"?"rolled_back":"partial");
     assert.equal(result.files[0].state,definition==="rollback"?"restored":"changed_or_unavailable");
     assert.equal(result.files[1].state,"unchanged");
     assert.equal(await readFile(first,"utf8"),definition==="rollback"?source:"Intervening source edit");
     assert.equal(await readFile(second,"utf8"),source);
   }finally{broker.close();await rm(workspace,{recursive:true,force:true});}
 }
});
