// Read-time integration for a trusted launcher using the existing PaastaCode API.
// Only returned states/counts may cross into the Rune UI; never pass app or fetch to Rune.
const snap=(status,catalogue="unverified",verifiedModelCount=null)=>Object.freeze({
 status,catalogue,verifiedModelCount,runeConnected:false,
});
function exactLocal(app){
 if(typeof app?.capability!=="string"||! /^[A-Za-z0-9_-]{20,128}$/.test(app.capability))return null;
 try{
  const u=new URL(app.url);
  return u.protocol==="http:"&&u.hostname==="127.0.0.1"&&u.port&&u.pathname==="/"&&
   !u.username&&!u.password&&!u.search&&!u.hash?u.origin:null;
 }catch{return null;}
}
async function boundedJSON(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))throw Error("Non-JSON readiness");
 const chunks=[];let size=0;
 for await(const x of response.body){
  size+=x.length;if(size>512*1024)throw Error("Readiness exceeds the limit");
  chunks.push(x);
 }
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
const idOk=s=>typeof s==="string"&&s.length>0&&s.length<=160;
function classify(state){
 if(!state||!Number.isSafeInteger(state.accountRevision))return "service-unavailable";
 if(state.connected!==true||!idOk(state.account?.id)||!idOk(state.account?.tenantId))return "sign-in-required";
 if(state.configured!==true||state.codingGate==="connect")return "setup-required";
 if(state.billingStatus?.mode!=="subscription"||state.billingStatus.active!==true)return "subscription-inactive";
 if(state.codingGate!=null)return "setup-required";
 return "subscription-active";
}
const ownerKey=state=>JSON.stringify([state?.accountRevision,state?.account?.id,state?.account?.tenantId]);
export async function readRuneSubscriptionStatus({app,approved=false,signal}={}){
 if(approved!==true)return snap("not-authorized");
 const origin=exactLocal(app);
 if(!origin)return snap("service-unavailable");
 const deadline=AbortSignal.timeout(9000);
 const cancel=signal?AbortSignal.any([signal,deadline]):deadline;
 const auth="Bearer "+app.capability;
 const read=async(path,revision)=>{
  const response=await fetch(origin+path,{method:"GET",redirect:"error",cache:"no-store",signal:cancel,
    headers:{Authorization:auth,...(revision===undefined?{}:{"X-PaastaCode-Account":String(revision)})}});
  if(!response.ok){await response.body?.cancel().catch(()=>{});return {status:response.status};}
  return {status:response.status,body:await boundedJSON(response)};
 };
 try{
  const {status,body}=await read("/api/state");
  if(status===401||status===403)return snap("not-authorized");
  if(status!==200)return snap("service-unavailable");
  const kind=classify(body);
  if(kind!=="subscription-active")return snap(kind);
  const rc=await read("/api/v2/rune/provider-readiness",body.accountRevision);
  if(rc.status===409||rc.status===401||rc.status===403||rc.body?.status==="stale-context")return snap("account-changed");
  // Compatibility with current legacy runtime: its own authenticated billing status
  // is usable, but its lack of the opt-in endpoint cannot verify a Rune catalogue.
  const final=await read("/api/state",body.accountRevision);
  if(final.status!==200||ownerKey(final.body)!==ownerKey(body))return snap("account-changed");
  const latest=classify(final.body);
  if(latest!=="subscription-active")return snap(latest);
  if(rc.status===200&&rc.body?.status==="subscription-required")return snap("account-changed");
  if(rc.status===200&&rc.body?.status==="subscription-ready"&&rc.body.funding==="subscription"&&
     rc.body.runeConnected===false&&rc.body.dispatchEnabled===false&&rc.body.walletFallback===false&&
     Array.isArray(rc.body.models)&&rc.body.models.length>0&&rc.body.models.length<=200&&
     rc.body.models.every(m=>typeof m?.id==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(m.id))&&
     new Set(rc.body.models.map(m=>m.id)).size===rc.body.models.length){
   return snap("subscription-active","verified",rc.body.models.length);
  }
  return snap("subscription-active");
 }catch{return snap(signal?.aborted?"cancelled":"service-unavailable");}
}

