// Trusted in-process launcher admission. Never publish this controller or lease to a renderer, plugin, or unauthenticated route.
const session=/^ses_[A-Za-z0-9]{1,120}$/u;
const message=/^msg_[A-Za-z0-9_-]{1,120}$/u;
const model=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/u;
const identity=/^[A-Za-z0-9_.:-]{1,160}$/u;
const control=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;
const capability=/\b(?:paasta(?:_ai)?_|sk-(?:proj-)?|github_pat_|gh[pousr]_)[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----|\bBearer\s+\S{16,}/i;
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const fields=(v,allowed)=>plain(v)&&Object.keys(v).every(k=>allowed.includes(k));
const matches=(pattern,v)=>typeof v==="string"&&pattern.test(v);
const problem=(status,code)=>Object.freeze({status,body:Object.freeze({_tag:code})});
const result=id=>Object.freeze({status:200,body:Object.freeze({data:Object.freeze({id})})});

export function parseRuneSubscriptionPrompt({method,url,input}={}){
 if(method!=="POST"||!(url instanceof URL)||url.protocol!=="http:"||url.hostname!=="127.0.0.1"||
    !url.port||url.username||url.password||url.search||url.hash)return null;
 const path=/^\/api\/session\/(ses_[A-Za-z0-9]{1,120})\/prompt$/u.exec(url.pathname);
 if(!path||!fields(input,["id","text","metadata","delivery"])||!matches(message,input.id)||
    (input.delivery!==undefined&&input.delivery!=="steer")||typeof input.text!=="string"||
    !input.text.trim()||Buffer.byteLength(input.text)>8000||control.test(input.text)||capability.test(input.text)||
    /^\s*\/\w|@(?:skill|mcp|tool):/iu.test(input.text)||
    !fields(input.metadata,["agent","model"])||
    (input.metadata.agent!==undefined&&input.metadata.agent!=="build")||
    !fields(input.metadata.model,["providerID","modelID"])||
    input.metadata.model.providerID!=="paasta"||!matches(model,input.metadata.model.modelID))
   return null;
 return Object.freeze({sessionID:path[1],messageID:input.id,modelID:input.metadata.model.modelID,text:input.text});
}
function verifiedLease(value){
 if(!plain(value)||!matches(identity,value.accountId)||!matches(identity,value.tenantId)||
    !Number.isSafeInteger(value.revision)||value.revision<0||
    value.funding!=="subscription"||value.active!==true||value.walletFallback!==false||
    !matches(session,value.sessionID)||!matches(model,value.modelID)||typeof value.current!=="function")return null;
 return value;
}

/**
 * readLease resolves exactly the launcher-owned workspace/session, identity revision, and selected
 * subscription-catalog model. submitText must use the existing gated *plain chat* relay exclusively
 * and must enforce current() for its internal final gate. settle must resolve only after the backend
 * settles without any resend; an uncertain state quarantines the candidate until explicitly closed.
 * Neither callbacks nor account or model credentials are returned as transport data.
 */
export function createRuneSubscriptionChat({approved=false,readLease,submitText,waitForSettlement,shutdownSignal}={}){
 if(approved!==true||![readLease,submitText,waitForSettlement].every(v=>typeof v==="function"))
    throw TypeError("An expressly approved private Rune chat binding is necessary.");
 const controller=new AbortController(),signal=shutdownSignal?AbortSignal.any([controller.signal,shutdownSignal]):controller.signal;
 const seen=new Set();
 let inFlight=false,uncertain=false;
 const close=()=>controller.abort();
 const current=lease=>!signal.aborted&&lease.current()===true;
 async function send({method,url,input,userSend=false}={}){
  if(userSend!==true)return problem(403,"RuneChatExplicitSendRequired");
  const parsed=parseRuneSubscriptionPrompt({method,url,input});
  if(!parsed)return problem(400,"RuneChatTextOnly");
  if(signal.aborted||uncertain)return problem(409,"RuneChatUnavailable");
  if(seen.has(parsed.messageID))return problem(409,"RuneChatNoReplay");
  if(inFlight)return problem(409,"RuneChatBusy");
  if(seen.size>=256)return problem(409,"RuneChatTurnLimit");
  inFlight=true;
  let keep=false;
  try{
   const lease=verifiedLease(await readLease({sessionID:parsed.sessionID,modelID:parsed.modelID,signal}));
   if(!lease||lease.sessionID!==parsed.sessionID||lease.modelID!==parsed.modelID||!current(lease))
      return problem(403,"RuneChatSubscriptionUnavailable");
   seen.add(parsed.messageID);
   // Build all arguments internally; there are no options for tools, generic transport, replay,
   // budget changes, hidden messages or alternate models in this dispatch contract.
   const request=Object.freeze({
    sessionID:parsed.sessionID,messageID:parsed.messageID,modelID:parsed.modelID,text:parsed.text,
    accountId:lease.accountId,tenantId:lease.tenantId,revision:lease.revision,
    funding:"subscription",mode:"text-only",walletFallback:false,signal,current:()=>current(lease),
   });
   let submission;
   try{submission=await submitText(request);}catch{uncertain=true;return problem(503,"RuneChatAcceptanceUnverified");}
   if(submission?.status==="not-dispatched")return problem(409,"RuneChatNotDispatched");
   if(submission?.status!=="accepted"){uncertain=true;return problem(503,"RuneChatAcceptanceUnverified");}
   keep=true;
   // Continue tracking a real acknowledged turn, even if its initiating window loses scope.
   // Never reopen the semaphore unless that exact turn is known to have settled.
   void Promise.resolve().then(()=>waitForSettlement(Object.freeze({
     sessionID:parsed.sessionID,messageID:parsed.messageID,revision:lease.revision,signal,current:()=>current(lease),
   }))).then(final=>{if(final?.settled!==true)uncertain=true;},
      ()=>{uncertain=true;}).finally(()=>{inFlight=false;});
   return current(lease)?result(parsed.messageID):problem(409,"RuneChatScopeChanged");
  }catch{return problem(503,"RuneChatUnavailable");}
  finally{if(!keep)inFlight=false;}
 }
 return Object.freeze({send,close});
}
