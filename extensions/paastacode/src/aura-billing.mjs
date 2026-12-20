// Paasta's official receipt contract:
// https://paasta.cloud/docs/ai-api/billing#routing-and-receipts
// https://paasta.cloud/docs/ai-api/openapi.json -> getAiGeneration, GenerationResponse
// Never use balance or quota deltas to attribute a charge.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION=/^ses_[a-z\d]{1,120}$/i;
const MODEL=/^[\p{L}\d._:/-]{1,240}$/u;
const paths=new Set(["/chat/completions","/responses","/messages"]);
const terminal=new Set(["failed","succeeded"]);
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const tokenFields=["prompt_tokens","completion_tokens","total_tokens","reasoning_tokens","cached_tokens","cache_write_tokens"];
const receiptBase="/api/ai/v1";
const MAX_DISPATCHES=128, LOOKUP_CONCURRENCY=4, LOOKUP_COOLDOWN=1_000;
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
function invalid(){return new Error("دامنه یا شناسهٔ دریافت رسید AURA معتبر نیست.");}

export function parseGenerationReceipt(payload,{id,model}={}){
 const row=payload?.data;
 if(!object(row)||!UUID.test(id||"")||!MODEL.test(model||"")||typeof row.id!=="string"||
   row.id.toLowerCase()!==id.toLowerCase()||
   // Paasta returned the exact captured UUID plus the requested GLM ID with
   // the provider's ":tee" alias on live runs. Do not accept unrelated models,
   // fuzzy prefixes, or arbitrary route suffixes.
   !(row.model===model||!model.includes(":")&&row.model===model+":tee"))return null;
 if(row.status==="reserved")return {status:"reserved"};
 if(!terminal.has(row.status)||count(row.charged_toman)===null||!object(row.usage)||
    typeof row.created_at!=="string"||!Number.isFinite(Date.parse(row.created_at)))return null;
 const usage=Object.fromEntries(tokenFields.map(key=>[key,count(row.usage[key])]));
 if(usage.completion_tokens!==null&&usage.reasoning_tokens!==null&&usage.reasoning_tokens>usage.completion_tokens)return null;
 return {status:row.status,chargedToman:row.charged_toman,usage};
}

async function smallJson(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))return null;
 const reader=response.body.getReader(),decoder=new TextDecoder();
 let size=0,text="";
 try{
   for(;;){
     const {value,done}=await reader.read();
     if(done)break;
     size+=value.byteLength;
     if(size>65_536){await reader.cancel();return null;}
     text+=decoder.decode(value,{stream:true});
   }
   return JSON.parse(text+decoder.decode());
 }catch{return null;}
 finally{reader.releaseLock();}
}

/**
 * Private per-run receipt scope. NO renderer or HTTP route may pass a receipt ID
 * to this object. Instantiate server-side for a ledger-owned tenant/session/run
 * and use the exact AI-key snapshot assigned to that trusted relay.
 * beginDispatch must be called only by that relay for upstream calls that are
 * provably part of this run, before sending the upstream request.
 * seal({completeCoverage:true}) requires proof that all chargeable model calls
 * for the run used this scope and no more can start; counts alone are not proof.
 */
export function createAuraReceiptScope({origin,aiKey,runId,sessionId,fetchImpl=fetch,clock=Date.now}={}){
 const base=new URL(origin);
 if(base.username||base.password||base.pathname!=="/"||base.hash||base.search||
   (base.protocol!=="https:"&&!(base.protocol==="http:"&&["127.0.0.1","localhost"].includes(base.hostname)))||
   typeof aiKey!=="string"||!aiKey||/[\s\r\n]/.test(aiKey)||!UUID.test(runId||"")||!SESSION.test(sessionId||""))throw invalid();
 const records=[],seen=new Set(),cancel=new AbortController();
 let sealed=false,coverage=false,inflight=null,overflow=false,nextLookup=0;
 function beginDispatch({runId:run,sessionId:session,path,model}={}){
   if(sealed||cancel.signal.aborted||run!==runId||session!==sessionId||!paths.has(path))return null;
   // An unsupported model identifier cannot safely contribute an attributed receipt.
   if(records.length>=MAX_DISPATCHES){overflow=true;return null;}
   const record={ready:false,id:null,model:typeof model==="string"&&MODEL.test(model)?model:null,receipt:null,rejected:false,next:0};
   records.push(record);
   const target=base.origin+receiptBase+path;
   return {
     // Response.url must be the fixed destination of the server transport.
     complete(response){
       if(record.ready||cancel.signal.aborted)return;
       record.ready=true;
       if(response?.url!==target||!record.model)return;
       const id=response.headers?.get?.("x-paasta-request-id");
       if(typeof id!=="string"||!UUID.test(id))return;
       const key=id.toLowerCase();
       if(seen.has(key))return;
       seen.add(key);record.id=key;
     },
     miss(){record.ready=true;},
   };
 }
 function snapshot(){
   const captured=records.filter(row=>row.id),settled=captured.filter(row=>row.receipt);
   const capturedSum=settled.reduce((sum,row)=>sum+row.receipt.chargedToman,0);
   const exact=sealed&&coverage&&!overflow&&records.length>0&&settled.length===records.length&&Number.isSafeInteger(capturedSum);
   const pending=records.some(row=>!row.ready||row.id&&!row.receipt&&!row.rejected);
   return {
     status:exact?"settled":pending?"pending":"unavailable",
     dispatched:records.length,captured:captured.length,settled:settled.length,
     billedToman:exact?capturedSum:null,
     observedBilledToman:settled.length&&Number.isSafeInteger(capturedSum)?capturedSum:null,
   };
 }
 async function lookup(row){
   const url=new URL(receiptBase+"/generation",base);
   url.searchParams.set("id",row.id);
   try{
     const response=await fetchImpl(url,{method:"GET",headers:{Authorization:"Bearer "+aiKey,Accept:"application/json"},
       redirect:"error",signal:AbortSignal.any([cancel.signal,AbortSignal.timeout(6000)])});
     if(cancel.signal.aborted){await response.body?.cancel().catch(()=>{});return;}
     if(!response.ok){
       if([400,401,403].includes(response.status))row.rejected=true;
       const delay=response.headers.get("Retry-After");
       if(delay&&/^\d+$/.test(delay))row.next=clock()+Math.min(300_000,Number(delay)*1000);
       await response.body?.cancel().catch(()=>{});
       return;
     }
     if(response.url!==url.href){await response.body?.cancel().catch(()=>{});row.rejected=true;return;}
     const receipt=parseGenerationReceipt(await smallJson(response),row);
     if(receipt&&receipt.status!=="reserved"&&!cancel.signal.aborted)row.receipt=receipt;
   }catch{/* Temporary transport error; keep unknown. Never replay a generation. */}
 }
 function reconcile(){
   if(inflight)return inflight;
   const now=clock();
   if(cancel.signal.aborted||now<nextLookup)return Promise.resolve(snapshot());
   const todo=records.filter(row=>row.id&&!row.receipt&&!row.rejected&&row.next<=now).sort((a,b)=>a.next-b.next).slice(0,LOOKUP_CONCURRENCY);
   if(!todo.length)return Promise.resolve(snapshot());
   nextLookup=now+LOOKUP_COOLDOWN;
   for(const row of todo)row.next=now+2_000;
   inflight=Promise.all(todo.map(lookup)).then(snapshot).finally(()=>{inflight=null;});
   return inflight;
 }
 return {
   beginDispatch,
   seal({completeCoverage=false}={}){if(!sealed){sealed=true;coverage=completeCoverage===true;}return snapshot();},
   snapshot,reconcile,
   close(){cancel.abort();},
 };
}
