import {createHash,randomBytes} from "node:crypto";
import {realpath} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {changeWorkspaceFile,previewWorkspaceReplace,previewWorkspaceReplaceBatch,applyWorkspaceReplaceBatch} from "./workspace-change.mjs";

const sessionPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const reviewPattern=/^edit_[a-f0-9]{32}$/;
const shaPattern=/^[a-f0-9]{64}$/;
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const fail=(code,status=409)=>Object.assign(new Error("Workspace edit review could not be completed."),{code,status});
const missing=()=>fail("v2_workspace_edit_review_not_found",404);
const same=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const hash=x=>createHash("sha256").update(x).digest("hex");
const pendingLimit=8,ttl=5*60*1000,maxPatch=8192;
const secret=/(?:-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|paasta(?:_ai)?_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{18,}|AKIA[A-Z0-9]{16}|\bBearer[ \t]+[A-Za-z0-9._~+/-]{20,}=*)/i;
const blockedControl=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;
const locks=new Map();

function normalize(edit){
  if(!plain(edit)||Object.keys(edit).length!==4||!["path","expected","find","text"].every(k=>Object.hasOwn(edit,k))||
     typeof edit.path!=="string"||!edit.path||edit.path.length>220||!shaPattern.test(edit.expected??"")||
     typeof edit.find!=="string"||typeof edit.text!=="string"||!edit.find.trim()||!edit.text.trim()||
     Buffer.byteLength(edit.find)+Buffer.byteLength(edit.text)>maxPatch||
     Buffer.from(edit.find).toString("utf8")!==edit.find||Buffer.from(edit.text).toString("utf8")!==edit.text||
     secret.test(edit.find)||secret.test(edit.text)||blockedControl.test(edit.find)||blockedControl.test(edit.text)||
     edit.find===edit.text)throw fail("v2_workspace_edit_patch_invalid",400);
  return Object.freeze({action:"replace",path:edit.path,expected:edit.expected,find:edit.find,text:edit.text});
}

async function serial(key,operation){
  const tail=locks.get(key)??Promise.resolve();
  const next=tail.catch(()=>{}).then(operation);
  locks.set(key,next);
  try{return await next;}finally{if(locks.get(key)===next)locks.delete(key);}
}

export function createOpenCodeV2EditBroker({workspace,accountId,ownsSession,consumeApproval}={}){
  if(typeof workspace!=="string"||!isAbsolute(workspace)||typeof accountId!=="string"||!accountId||
     accountId.length>256||blockedControl.test(accountId)||typeof ownsSession!=="function"||typeof consumeApproval!=="function")
    throw fail("v2_workspace_edit_scope_invalid",400);
  const reviews=new Map();
  let closed=false;
  async function check(sessionID){
    if(closed||typeof sessionID!=="string"||!sessionPattern.test(sessionID)||
       await ownsSession({sessionID,workspace,accountId})!==true||
       !same(workspace,await realpath(workspace).catch(()=>"")))throw missing();
  }
  function clean(){for(const [id,item] of reviews)if(item.expires<=Date.now())reviews.delete(id);}
  function present(item){
    if(item.kind==="batch"){
      return {reviewId:item.reviewId,patchHash:item.patchHash,sessionID:item.sessionID,expires:item.expires,
        edits:item.patches.map((patch,i)=>({action:"replace",path:patch.path,expected:patch.expected,
          before:patch.find,after:patch.text,afterSha256:item.previews[i].afterSha256,
          lineChanges:{...item.previews[i].lineChanges}}))};
    }
    return {reviewId:item.reviewId,patchHash:item.patchHash,sessionID:item.sessionID,expires:item.expires,
      edit:{action:"replace",path:item.patch.path,expected:item.patch.expected,
        before:item.patch.find,after:item.patch.text,afterSha256:item.afterSha256,lineChanges:{...item.lineChanges}}};
  }
  const lookup=(sessionID,reviewId)=>{
    if(!reviewPattern.test(reviewId??""))throw missing();
    const item=reviews.get(reviewId);
    if(!item||item.sessionID!==sessionID||item.expires<=Date.now())throw missing();
    return item;
  };

  return Object.freeze({
    async review({sessionID,edit}={}){
      const patch=normalize(edit);
      await check(sessionID);clean();
      if(reviews.size>=pendingLimit)throw fail("v2_workspace_edit_queue_full",429);
      let verified;
      try{verified=await previewWorkspaceReplace(workspace,patch);}
      catch{throw fail("v2_workspace_edit_source_unavailable");}
      await check(sessionID);clean();
      if(reviews.size>=pendingLimit)throw fail("v2_workspace_edit_queue_full",429);
      const reviewId="edit_"+randomBytes(16).toString("hex"),expires=Date.now()+ttl;
      const patchHash=hash(JSON.stringify([reviewId,accountId,workspace,sessionID,patch,verified.afterSha256,expires]));
      const item={reviewId,patchHash,sessionID,patch,expires,afterSha256:verified.afterSha256,lineChanges:verified.lineChanges};
      reviews.set(reviewId,item);
      return present(item);
    },
    async apply({sessionID,reviewId,patchHash,consent}={},beforeReplace){
      await check(sessionID);
      const entry=lookup(sessionID,reviewId);
      if(entry.kind==="batch")throw missing();
      if(typeof patchHash!=="string"||patchHash!==entry.patchHash)throw fail("v2_workspace_edit_patch_changed",400);
      // Claim before async application approval. Once claimed the review can
      // never be retried, even when confirmation or the original SHA fails.
      reviews.delete(reviewId);
      const lease={reviewId,patchHash,sessionID,workspace,accountId,expires:entry.expires};
      if(await consumeApproval({consent,scope:lease,review:present(entry)})!==true)throw fail("v2_workspace_edit_confirmation_required",403);
      const lockKey=workspace;
      return serial(process.platform==="win32"?lockKey.toLowerCase():lockKey,async()=>{
        await check(sessionID);
        if(Date.now()>=entry.expires)throw fail("v2_workspace_edit_review_expired");
        try{
          const source=await previewWorkspaceReplace(workspace,entry.patch);
          if(source.afterSha256!==entry.afterSha256)throw fail("v2_workspace_edit_patch_changed");
          await check(sessionID);
          if(Date.now()>=entry.expires)throw fail("v2_workspace_edit_review_expired");
          const result=await changeWorkspaceFile(workspace,entry.patch,{beforeReplace});
          if(result?.ok!==true||result.unchanged||result.sha256!==entry.afterSha256)throw fail("v2_workspace_edit_outcome_mismatch");
          return {ok:true,reviewId,patchHash,path:entry.patch.path,sha256:result.sha256,lineChanges:result.lineChanges};
        }catch(error){if(error?.code?.startsWith("v2_"))throw error;throw fail(error?.workspaceChange==="permission_changed"?"v2_workspace_edit_permission_changed":"v2_workspace_edit_source_changed");}
      });
    },
    async reviewBatch({sessionID,edits}={}){
      if(!Array.isArray(edits)||edits.length<2||edits.length>4)throw fail("v2_workspace_edit_batch_invalid",400);
      const patches=Object.freeze(edits.map(normalize));
      const paths=patches.map(patch=>process.platform==="win32"?patch.path.toLowerCase():patch.path);
      if(new Set(paths).size!==patches.length)throw fail("v2_workspace_edit_batch_invalid",400);
      await check(sessionID);clean();
      if(reviews.size>=pendingLimit)throw fail("v2_workspace_edit_queue_full",429);
      let previews;
      try{previews=await previewWorkspaceReplaceBatch(workspace,patches);}
      catch{throw fail("v2_workspace_edit_source_unavailable");}
      await check(sessionID);clean();
      if(reviews.size>=pendingLimit)throw fail("v2_workspace_edit_queue_full",429);
      const reviewId="edit_"+randomBytes(16).toString("hex"),expires=Date.now()+ttl;
      const patchHash=hash(JSON.stringify(["batch",reviewId,accountId,workspace,sessionID,patches,previews.map(x=>x.afterSha256),expires]));
      const entry={kind:"batch",reviewId,patchHash,sessionID,patches,previews,expires};
      reviews.set(reviewId,entry);
      return present(entry);
    },
    async applyBatch({sessionID,reviewId,patchHash,consent}={}){
      await check(sessionID);
      const entry=lookup(sessionID,reviewId);
      if(entry.kind!=="batch")throw missing();
      if(typeof patchHash!=="string"||patchHash!==entry.patchHash)throw fail("v2_workspace_edit_patch_changed",400);
      reviews.delete(reviewId);
      const scope={reviewId,patchHash,sessionID,workspace,accountId,expires:entry.expires};
      if(await consumeApproval({consent,scope,review:present(entry)})!==true)
        throw fail("v2_workspace_edit_confirmation_required",403);
      const checkScope=async()=>{
        await check(sessionID);
        if(Date.now()>=entry.expires)throw fail("v2_workspace_edit_review_expired");
      };
      return serial(process.platform==="win32"?workspace.toLowerCase():workspace,async()=>{
        await checkScope();
        try{
          const checked=await applyWorkspaceReplaceBatch(workspace,entry.patches,{
            approvedAfter:entry.previews.map(x=>x.afterSha256),checkScope,
          });
          return {reviewId,patchHash,...checked};
        }catch(error){if(error?.code?.startsWith("v2_"))throw error;throw fail("v2_workspace_edit_source_changed");}
      });
    },    async reject({sessionID,reviewId}={}){
      await check(sessionID);
      lookup(sessionID,reviewId);
      reviews.delete(reviewId);
      return true;
    },
    close(){closed=true;reviews.clear();},
  });
}
