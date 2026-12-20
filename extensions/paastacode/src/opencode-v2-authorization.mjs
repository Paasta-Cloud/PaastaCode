// Experimental authorization boundaries; not connected to production runtime.
const session=/^ses_[A-Za-z0-9]{1,120}$/;
const permission=/^per_[A-Za-z0-9_-]{1,128}$/;
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const err=(status,code)=>Object.assign(new Error(code),{status,code});
const unscoped=()=>err(404,"opencode_v2_permission_not_found");
const bad=()=>err(502,"opencode_v2_permission_contract");
const exact=(a,b)=>a===b&&typeof a==="string";

export function createOpenCodeV2PermissionBridge({request,ownsSession,consumeConsent}={}){
 if([request,ownsSession,consumeConsent].some(fn=>typeof fn!=="function"))throw new TypeError("Permission bridge requires an owned session and explicit consent");
 const url=(id,rid)=>"/api/session/"+id+"/permission"+(rid?"/"+rid:"");
 const owned=async id=>{if(typeof id!=="string"||!session.test(id)||await ownsSession(id)!==true)throw unscoped();};
 const validRow=(r,id)=>{
   if(!object(r)||!exact(r.sessionID,id)||typeof r.id!=="string"||!permission.test(r.id)||
     typeof r.action!=="string"||!r.action.trim()||r.action.length>160||!Array.isArray(r.resources)||
     r.resources.length>64||r.resources.some(item=>typeof item!=="string"||item.length>4096))throw bad();
   return Object.freeze({id:r.id,sessionID:id,action:r.action,resources:Object.freeze([...r.resources])});
 };
 const get=async (id,rid)=>{
   await owned(id);if(typeof rid!=="string"||!permission.test(rid))throw unscoped();
   const res=await request(url(id,rid),{method:"GET"});
   if(res?.status===404)throw unscoped();
   if(res?.status!==200)throw bad();
   const item=validRow(res.data?.data,id);
   if(item.id!==rid)throw bad();
   await owned(id);return item;
 };
 const inFlight=new Set();
 return Object.freeze({
   async list(id){
     await owned(id);
     const res=await request(url(id),{method:"GET"});
     if(res?.status!==200||!Array.isArray(res.data?.data)||res.data.data.length>500)throw bad();
     const docs=res.data.data.map(r=>validRow(r,id));
     await owned(id);return docs;
   },
   async reply(id,rid,{decision,consent}={}){
     // Never forward V2 "always": its saved grants are distinct from the user reviewing one request.
     if(decision!=="once"&&decision!=="reject")throw err(400,"opencode_v2_permission_decision_invalid");
     const item=await get(id,rid), key=id+":"+rid;
     if(inFlight.has(key))throw err(409,"opencode_v2_permission_reply_in_flight");
     inFlight.add(key);
     try{
       if(await consumeConsent({consent,decision,request:item})!==true)throw err(403,"opencode_v2_permission_consent_required");
       const latest=await get(id,rid);
       if(item.action!==latest.action||JSON.stringify(item.resources)!==JSON.stringify(latest.resources))
         throw err(409,"opencode_v2_permission_request_changed");
       const res=await request(url(id,rid)+"/reply",{method:"POST",body:{decision}});
       if(res?.status===404)throw unscoped();
       if(res?.status!==204)throw bad();
       return true;
     }finally{inFlight.delete(key);}
   },
 });
}

// Validate the binding before invoking the existing Paasta upstream receipt/budget relay.
// V2 emits child and parent IDs separately; an affinity header is never a substitute.
export async function assertOpenCodeV2BillingScope({headers,requestPath,providerModel,owner,lookup,authorize}={}){
 const fail=()=>err(403,"opencode_v2_billing_scope_unverified");
 if(!object(headers)||!["/chat/completions","/responses"].includes(requestPath)||typeof providerModel!=="string"||
   !providerModel||typeof owner!=="string"||!owner||typeof lookup!=="function"||typeof authorize!=="function")throw fail();
 const id=headers["x-opencode-session-id"],parent=headers["x-opencode-parent-session-id"];
 if(typeof id!=="string"||!session.test(id)||(parent!==undefined&&(typeof parent!=="string"||!session.test(parent)||parent===id)))throw fail();
 const binding=await lookup(id);
 if(!object(binding)||binding.sessionID!==id||binding.parentID!==parent||binding.owner!==owner||
   binding.model!==providerModel||binding.path!==requestPath||!exact(binding.dispatchID,binding.dispatchID)||!binding.dispatchID)throw fail();
 if(parent!==undefined){
   const parentBinding=await lookup(parent);
   if(!object(parentBinding)||parentBinding.sessionID!==parent||parentBinding.owner!==owner||
     parentBinding.dispatchID!==binding.dispatchID)throw fail();
 }
 const scope=Object.freeze({id,parent,owner,model:providerModel,path:requestPath,dispatchID:binding.dispatchID});
 if(await authorize(scope)!==true)throw fail();
 return scope;
}

