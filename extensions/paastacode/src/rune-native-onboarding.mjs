// Explicit app-owned account onboarding, separate from the generic Rune startup proxy.
const authorizationOrigin="https://console.paasta.cloud";
const deviceTTL=5*60*1000;
const pollDelay=3500;
const offerTTL=45000;
const activeOrigins=new Set();
const capabilityPattern=/^[A-Za-z0-9_-]{20,128}$/;
const publicCode=/^[A-Z0-9]{3,8}-[A-Z0-9]{3,8}$/;
const status=(state,extra={})=>Object.freeze({state,...extra});
const offer=()=>status("subscription-enable-required",{subscriptionOffer:Object.freeze({eligible:true,sameAccountVerified:true,expiresAtMs:Date.now()+offerTTL})});
const isString=v=>typeof v==="string"&&v.length>0&&v.length<=160;
function target(app){
 if(!capabilityPattern.test(app?.capability??""))throw new TypeError("Paasta onboarding requires the existing local capability.");
 const u=new URL(app.url);
 if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.pathname!=="/"||u.username||u.password||u.search||u.hash)
   throw new TypeError("Paasta onboarding requires the existing local service.");
 return u.origin;
}
function approval(value){
 if(!value||typeof value.url!=="string"||value.url.length>512||!publicCode.test(value.code??""))return null;
 let uri;
 try{uri=new URL(value.url);}catch{return null;}
 if(uri.origin!==authorizationOrigin||uri.protocol!=="https:"||uri.pathname!=="/cli/authorize"||
   uri.username||uri.password||uri.hash||uri.searchParams.size!==1||uri.searchParams.get("code")!==value.code)return null;
 return {code:value.code,url:authorizationOrigin+"/cli/authorize?code="+encodeURIComponent(value.code)};
}
const normalized=state=>{
 const rev=state?.accountRevision;
 if(!Number.isSafeInteger(rev)||rev<0||typeof state.connected!=="boolean")return null;
 const acct=state.account,account=state.connected&&isString(acct?.id)&&isString(acct?.tenantId)?
  JSON.stringify([acct.id,acct.tenantId]):null;
 const subscribed=!!account&&state.billingStatus?.mode==="subscription"&&state.billingStatus.active===true;
 return !account&&state.connected?null:{rev,account,subscribed,configured:state.configured===true};
};
async function boundedJSON(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))throw Error("Non-JSON account state");
 let length=0;const chunks=[];
 for await(const bytes of response.body){
  length+=bytes.length;if(length>512*1024)throw Error("Oversized account state");
  chunks.push(bytes);
 }
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
/**
 * Only trusted native main-process callbacks may invoke this broker. Never expose
 * it as generic renderer IPC, HTTP routes, model tools, or Rust environment data.
 * isCurrent is tied to exactly one window/workspace/run; openAuthorization must
 * open this fixed URI in the system browser (not an embedded modal or webview).
 */
export function createRuneNativeOnboarding({app,isCurrent,openAuthorization,clock=()=>performance.now(),requestTimeoutMs=20000}={}){
 if(typeof isCurrent!=="function"||typeof openAuthorization!=="function"||typeof clock!=="function"||
    !Number.isInteger(requestTimeoutMs)||requestTimeoutMs<25||requestTimeoutMs>25000)throw TypeError("Trusted native hooks required");
 const origin=target(app),authorization="Bearer "+app.capability;
 if(activeOrigins.has(origin)||activeOrigins.size>=32)throw Error("Paasta onboarding already active.");
 activeOrigins.add(origin);
 const abort=new AbortController();
 let closed=false,busy=false,phase="idle",loginAttempted=false,enableAttempted=false,scope=null,activationBase=null,device=null,until=0,next=0;
 const current=()=>!closed&&isCurrent()===true;
 function close(){
  if(closed)return;
  closed=true;device=null;scope=null;activationBase=null;abort.abort();
  // Do not race a finishing request with a newly constructed broker.
  if(!busy)activeOrigins.delete(origin);
 }
 async function request(path,method="GET",rev){
  if(!current())return null;
  const response=await fetch(origin+path,{method,signal:AbortSignal.any([abort.signal,AbortSignal.timeout(requestTimeoutMs)]),
   redirect:"error",cache:"no-store",headers:{Authorization:authorization,
   ...(rev===undefined?{}:{"X-PaastaCode-Account":String(rev)}),
   ...(method==="POST"?{"Content-Type":"application/json"}:{})},...(method==="POST"?{body:"{}"}:{})});
  if(!response.ok){await response.body?.cancel().catch(()=>{});return {http:response.status};}
  const parsed=await boundedJSON(response);
  return current()?{http:response.status,value:parsed}:null;
 }
 const currentStatus=async rev=>normalized((await request("/api/state","GET",rev))?.value);
 async function exclusive(work){
  if(!current()){close();return status("closed");}
  if(busy)return status("busy");
  busy=true;
  try{return await work();}
  catch{
   if(["await-browser","opening","idle","failed","expired"].includes(phase))loginAttempted=false;
   phase="failed";device=null;return status(closed?"closed":"unavailable");
  }
  finally{busy=false;if(closed)activeOrigins.delete(origin);}
 }
 function expired(){if(clock()<until)return false;phase="expired";device=null;loginAttempted=false;return true;}
 function changed(){phase="changed";device=null;return status("account-changed");}
 const equal=(a,b)=>a&&b&&a.rev===b.rev&&a.account===b.account;
 async function activationSnapshot(){
  let latest,checked;
  try{
   latest=await currentStatus(scope?.rev);
   if(latest)checked=await currentStatus(latest.rev);
  }catch{return {state:current()?"subscription-enable-status-unavailable":"closed"};}
  if(!current())return {state:"closed"};
  if(!latest||!checked)return {state:"subscription-enable-status-unavailable"};
  if(!equal(latest,checked)||latest.subscribed!==checked.subscribed||latest.configured!==checked.configured)return {state:"account-changed"};
  if(!checked.account)return {state:scope?"account-changed":"account-not-ready"};
  if(scope&&!equal(scope,checked)){
   const completed=activationBase&&checked.rev===activationBase.rev+1&&checked.account===activationBase.account&&
     checked.subscribed&&checked.configured;
   if(!completed)return {state:"account-changed"};
   scope=checked;phase="configured";
  }
  if(!checked.subscribed)return {state:"subscription-required"};
  if(checked.configured)return {state:"subscription-configured"};
  if(enableAttempted)return {state:"subscription-enable-unverified"};
  return {state:"subscription-enable-required",latest:checked};
 }
 function recognized(result){return result?.http>=200&&result.http<300&&result.value&&typeof result.value==="object"&&!Array.isArray(result.value);}
 return Object.freeze({
  close,
  async begin(input){
   if(input?.confirmed!==true)return status("confirmation-required");
   return exclusive(async()=>{
    if(loginAttempted)return status("already-started");
    const initial=await currentStatus();
    if(!initial)return status("unavailable");
    if(initial.account)return status("already-signed-in");
    loginAttempted=true;
    const r=await request("/api/login","POST",initial.rev);
    if(r?.http===409){loginAttempted=false;return changed();}
    if(!recognized(r)){loginAttempted=false;return status("unavailable");}
    const checked=approval(r.value);
    if(!checked){loginAttempted=false;return status("authorization-url-denied");}
    if(!equal(initial,await currentStatus(initial.rev))){loginAttempted=false;return changed();}
    scope=initial;device=checked;until=clock()+deviceTTL;phase="await-browser";
    return status("browser-approval-required",{userCode:device.code});
   });
  },
  async openAuthorization(input){
   if(input?.confirmed!==true)return status("confirmation-required");
   return exclusive(async()=>{
    if(phase!=="await-browser"||!device)return status("not-pending-browser");
    if(expired())return status("expired");
    if(!equal(scope,await currentStatus(scope.rev)))return changed();
    if(!current())return status("closed");
    if(expired())return status("expired");
    const url=device.url;device=null;phase="opening";
    if(await openAuthorization(url)!==true){phase="failed";loginAttempted=false;return status("browser-unavailable");}
    if(!current())return status("closed");
    phase="polling";next=clock()+pollDelay;
    return status("waiting",{pollAfterMs:pollDelay});
   });
  },
  async poll(){
   return exclusive(async()=>{
    if(phase!=="polling")return status("not-pending");
    if(expired())return status("expired");
    const remaining=next-clock();
    if(remaining>0)return status("waiting",{pollAfterMs:Math.ceil(remaining)});
    if(!equal(scope,await currentStatus(scope.rev)))return changed();
    if(expired())return status("expired");
    next=clock()+pollDelay;
    const r=await request("/api/login/poll","POST",scope.rev);
    if(!current())return status("closed");
    if(r?.http===409)return changed();
    if(!recognized(r)||typeof r.value.pending!=="boolean"){phase="failed";return status("unavailable");}
    if(r.value.pending)return status("waiting",{pollAfterMs:pollDelay});
    const signed=await currentStatus(scope.rev+1);
    // Existing Paasta mutateAccount increments revision only on credential change.
    if(!signed?.account||signed.rev!==scope.rev+1)return changed();
    scope=signed;phase="signed-in";
    if(!signed.subscribed||signed.configured)return status(signed.subscribed?"subscription-configured":"signed-in");
    const inspected=await activationSnapshot();
    if(inspected.state==="account-changed")return changed();
    return inspected.latest?offer():status("signed-in");
   });
  },
  async readActivationStatus(){
   return exclusive(async()=>{
    if(["await-browser","opening","polling","failed","changed","expired"].includes(phase))return status("account-not-ready");
    const checked=await activationSnapshot();
    if(checked.state==="account-changed")return changed();
    if(checked.latest){scope=checked.latest;phase="signed-in";return offer();}
    return status(checked.state);
   });
  },
  async enableSubscription(input){
   if(input?.confirmed!==true)return status("confirmation-required");
   return exclusive(async()=>{
    if(enableAttempted)return status("already-attempted");
    if(["await-browser","opening","polling","failed","changed","expired"].includes(phase))return status("account-not-ready");
    const checked=await activationSnapshot(),latest=checked.latest;
    if(checked.state==="account-changed")return changed();
    if(!latest)return status(checked.state);
    scope=latest;phase="signed-in";activationBase=latest;enableAttempted=true;
    let result;
    try{result=await request("/api/connect","POST",latest.rev);}
    catch{return status(current()?"subscription-enable-unverified":"closed");}
    if(!current())return status("closed");
    if(result?.http===409)return changed();
    if(!recognized(result))return status(result?.http>=400&&result.http<500?"subscription-enable-failed":"subscription-enable-unverified");
    if(!result.value||result.value.error)return status("subscription-enable-unverified");
    const settled=await activationSnapshot();
    if(settled.state==="account-changed")return changed();
    return status(settled.state==="subscription-configured"?settled.state:"subscription-enable-unverified");
   });
  },
 });
}

