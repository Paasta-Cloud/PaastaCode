// Review state only. The caller must implement an account-bound source reader,
// an independently authenticated human approval store, and a confined atomic
// compare-and-write. This module never shells out, reads a path, or writes.
import {createHash,randomUUID} from "node:crypto";

const MAX=96*1024;
const TTL=5*60*1000;
const sha=text=>createHash("sha256").update(text,"utf8").digest("hex");
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const opaque=(value,n=160)=>typeof value==="string"&&value.length>0&&value.length<=n&&!/[\x00-\x1f\x7f]/.test(value);
const failure=(code,status)=>Object.assign(new Error(code),{code,status});
const sourceText=value=>typeof value==="string"&&!value.includes("\0")&&Buffer.byteLength(value)<=MAX&&
  Buffer.from(value,"utf8").toString("utf8")===value;
const allowedPath=path=>typeof path==="string"&&path.length<=260&&/^[A-Za-z0-9_.\/-]+$/.test(path)&&
  /\.(?:js|jsx|mjs|cjs|ts|tsx|css|scss|html|py|go|rs|java|cs|php|rb|c|h|cpp|vue|svelte)$/i.test(path)&&
  path.split("/").every(p=>/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,119}$/.test(p)&&!p.endsWith(".")&&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p)&&
    !/(?:^|[_.-])(?:secrets?|credentials?|tokens?|passwords?|private[-_]?key)(?:[_.-]|$)/i.test(p));
const checkedScope=({owner,parent,project})=>opaque(owner,512)&&typeof parent==="string"&&/^ses_[A-Za-z0-9]{1,120}$/.test(parent)&&opaque(project);
const same=(a,b)=>a.owner===b.owner&&a.parent===b.parent&&a.project===b.project;

export function createOpenCodeV2ChangeReview({scopeCurrent,readSource,checkHumanApproval,applyExpected,clock=Date.now}={}){
 if([scopeCurrent,readSource,checkHumanApproval,applyExpected,clock].some(fn=>typeof fn!=="function"))
   throw new TypeError("Expected scoped source and approval adapters");
 const staged=new Map();
 function expire(){
  const now=clock();
  for(const [id,entry] of staged)if(entry.expiresAt<=now&&entry.state!=="checking")staged.delete(id);
 }
 const find=(identity,id)=>{
  expire();
  if(!checkedScope(identity)||typeof id!=="string"||!uuid.test(id))throw failure("v2_change_invalid_request",400);
  const review=staged.get(id);
  if(!review||!same(review,identity))throw failure("v2_change_not_found",404);
  return review;
 };
 async function stage({owner,parent,project,path,proposedText,roles=[]}={}){
  const scope={owner,parent,project};
  if(!checkedScope(scope)||!allowedPath(path)||!sourceText(proposedText)||!Array.isArray(roles)||roles.length>3||
     roles.some(role=>!opaque(role,120)))throw failure("v2_change_invalid_request",400);
  expire();
  if(staged.size>=24)throw failure("v2_change_review_capacity",409);
  if(await scopeCurrent(scope)!==true)throw failure("v2_change_scope_denied",404);
  const baseline=await readSource({...scope,path});
  if(await scopeCurrent(scope)!==true)throw failure("v2_change_scope_changed",409);
  // Only edits of an existing source file. Do not infer identity or trust stale
  // model-provided baseline text/hash; verify independently against reader.
  if(!baseline||!sourceText(baseline.text)||typeof baseline.hash!=="string"||
     !hex.test(baseline.hash)||baseline.hash!==sha(baseline.text))throw failure("v2_change_source_unverified",409);
  const nextHash=sha(proposedText);
  if(nextHash===baseline.hash)throw failure("v2_change_unchanged",409);
  if(staged.size>=24)throw failure("v2_change_review_capacity",409);
  const id=randomUUID(),expiresAt=clock()+TTL;
  const digest=sha(JSON.stringify([id,owner,parent,project,path,baseline.hash,nextHash,expiresAt]));
  const before=baseline.text,after=proposedText;
  const review={...scope,id,path,expectedHash:baseline.hash,nextHash,digest,expiresAt,state:"pending",after};
  staged.set(id,review);
  return Object.freeze({id,path,expectedHash:baseline.hash,nextHash,digest,expiresAt,before,after,roles:[...roles],state:"pending"});
 }
 async function approve({owner,parent,project,id,digest,approval}={}){
  const scope={owner,parent,project},review=find(scope,id);
  if(review.state!=="pending")throw failure("v2_change_review_already_handled",409);
  if(typeof digest!=="string"||!hex.test(digest)||review.digest!==digest)throw failure("v2_change_review_mismatch",409);
  // Prevent races while waiting for the independently authenticated approval.
  review.state="checking";
  const {path,expectedHash,nextHash,expiresAt}=review;
  const binding={...scope,id,path,expectedHash,nextHash,digest,expiresAt};
  let authorized=false;
  try {
   if(await scopeCurrent(scope)!==true)throw failure("v2_change_scope_changed",409);
   authorized=await checkHumanApproval(binding,approval)===true;
   if(!authorized)throw failure("v2_change_approval_required",403);
  } finally {review.state=authorized?"consumed":"pending";}
  // Do not release a consumed review if target, scope, or writer fails.
  const text=review.after;delete review.after;
  if(clock()>=expiresAt||await scopeCurrent(scope)!==true)throw failure("v2_change_scope_changed",409);
  let reply;
  try{
   // applyExpected must verify account/project and the expected bytes hash
   // atomically while applying exactly this text; never blindly overwrite.
   reply=await applyExpected({...binding,text});
  }catch{throw failure("v2_change_apply_unverified",502);}
  if(reply?.status==="conflict")return {id,path,state:"conflict",applied:false};
  if(reply?.status!=="applied"||reply.hash!==nextHash)throw failure("v2_change_apply_unverified",502);
  return {id,path,state:"applied",applied:true,hash:nextHash};
 }
 function reject({owner,parent,project,id}={}){
  const review=find({owner,parent,project},id);
  if(review.state!=="pending")throw failure("v2_change_review_already_handled",409);
  review.state="rejected";delete review.after;
  return {id,path:review.path,state:"rejected",applied:false};
 }
 return Object.freeze({stage,approve,reject});
}
