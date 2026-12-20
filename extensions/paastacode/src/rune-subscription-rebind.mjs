import {readRuneModelUsage} from "./rune-model-usage-read.mjs";

const official="https://console.paasta.cloud";
const readBindings=new WeakMap();

// Only leases minted by the successful private controller are installable.
// Compare application object and the original guest generation before consumption.
export function claimRuneSubscriptionReadBinding({lease,app,guestRevision}={}){
 const binding=readBindings.get(lease);
 if(!binding||binding.app!==app||binding.guestRevision!==guestRevision||!binding.verifyCurrent())return null;
 readBindings.delete(lease);
 return binding.facade;
}
const readPaths=new Set(["/api/state","/api/account/overview","/api/v2/rune/provider-readiness"]);
const modelPattern=/^[A-Za-z0-9][A-Za-z0-9_./:-]{0,159}$/;
const tuple=s=>s?.connected===true&&typeof s.account?.id==="string"&&s.account.id&&
 typeof s.account?.tenantId==="string"&&s.account.tenantId&&Number.isSafeInteger(s.accountRevision)&&s.accountRevision>=0?
 {accountId:s.account.id,tenantId:s.account.tenantId,revision:s.accountRevision}:null;
const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.tenantId===b.tenantId&&a.revision===b.revision;
const sameOwner=(a,b)=>a&&b&&a.accountId===b.accountId&&a.tenantId===b.tenantId;
const active=s=>!!tuple(s)&&s.billingStatus?.mode==="subscription"&&s.billingStatus.active===true;
const unavailableState=(s,revision)=>!s||s.accountRevision===revision&&s.connected===true&&!s.account&&typeof s.error==="string"&&s.error.length>0;
const usable=s=>active(s)&&s.configured===true&&s.codingGate==null;
const status=(state,extra={})=>Object.freeze({state,dispatchEnabled:false,walletFallback:false,...extra});
const creds=account=>({token:account.credentials?.token,aiKey:account.credentials?.aiKey});
const sameCred=(a,b)=>!!a&&a.token===b.token&&a.aiKey===b.aiKey;
const hasCredential=v=>typeof v==="string"&&v.length>0;
const configuredCred=c=>hasCredential(c.token)&&hasCredential(c.aiKey);
const originOf=app=>{
 const u=new URL(app.url);
 if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.pathname!=="/"||u.username||u.password||u.search||u.hash)
  throw new TypeError("Use the existing staged Paasta app only.");
 return u.origin;
};
async function boundedJSON(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))return null;
 const buf=[];let n=0;
 for await(const part of response.body){n+=part.length;if(n>768*1024)return null;buf.push(part);}
 return JSON.parse(Buffer.concat(buf).toString("utf8"));
}
function verifiedIds(readiness){
 const models=readiness?.models;
 if(readiness?.status!=="subscription-ready"||readiness.funding!=="subscription"||
    readiness.runeConnected!==false||readiness.dispatchEnabled!==false||readiness.walletFallback!==false||
    !Array.isArray(models)||!models.length||models.length>200||
    models.some(m=>typeof m?.id!=="string"||!modelPattern.test(m.id)))return [];
 const ids=models.map(m=>m.id);return new Set(ids).size===ids.length?ids:[];
}
function dto(state,usage,modelCount){
 const q=usage?.view?.quota, meta=usage?.view?.quotaMeta;
 return status(state,{modelCount,
  quota:Object.freeze(Object.fromEntries(["burst","week","period"].map(key=>[key,q?.[key]?Object.freeze({...q[key]}):null]))),
  quotaMeta:Object.freeze({burstSeconds:Number.isFinite(meta?.burstSeconds)?meta.burstSeconds:null,
    verifiedFiveHour:meta?.verifiedFiveHour===true&&meta.burstSeconds===18000})});
}
/**
 * Trusted launcher only. `account` MUST be the same PaastaAccount object given to
 * startServer for app. Renderer/user text/model cannot provide readings or events.
 * scopeCurrent checks that this exact app/window/workspace and account-object
 * binding remain current. All credentials stay here and are used only for equality.
 */
export function createRuneSubscriptionRebind({app,account,scopeCurrent}={}){
 if(app?.runtime?.restricted!==true||app.reused===true||typeof scopeCurrent!=="function"||
    account?.origin!==official||typeof app.capability!=="string"||!/^[A-Za-z0-9_-]{20,128}$/.test(app.capability))
  throw new TypeError("An owned staged Paasta subscription scope is required.");
 const origin=originOf(app),authorization="Bearer "+app.capability,controller=new AbortController();
 let guest=null,linked=null,inProgress=false,closed=false,rebound=false;
 const current=()=>!closed&&account.origin===official&&scopeCurrent()===true;
 function close(){if(closed)return;closed=true;guest=null;linked=null;controller.abort();}
 async function get(path,revision,expectedCred){
  if(!current()||!readPaths.has(path)||expectedCred&&!sameCred(expectedCred,creds(account)))return null;
  const response=await fetch(origin+path,{method:"GET",redirect:"error",cache:"no-store",
   signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8500)]),headers:{Authorization:authorization,
    ...(revision===undefined?{}:{"X-PaastaCode-Account":String(revision)})}});
  if(!response.ok){await response.body?.cancel().catch(()=>{});return null;}
  const value=await boundedJSON(response);
  return current()&&(!expectedCred||sameCred(expectedCred,creds(account)))?value:null;
 }
 async function exclusive(task){
  if(!current()){close();return status("closed");}
  if(inProgress)return status("busy");
  inProgress=true;
  try{return await task();}catch{return status(current()?"unavailable":"closed");}finally{inProgress=false;}
 }
 function changed(){close();return status("account-changed");}
 const lookup=()=>linked&&current()&&sameCred(linked.credential,creds(account));
 async function readUsageSnapshot(){
  if(!lookup()||!configuredCred(linked.credential))return {public:dto("account-changed",null,null)};
  const bound=linked,{scope,credential}=bound;
  const still=()=>lookup()&&bound===linked;
  const check=async()=>get("/api/state",scope.revision,credential);
  const recent=await check();
  if(unavailableState(recent,scope.revision)&&still())return {public:dto("subscription-preview-unavailable",null,null)};
  if(!usable(recent)||!same(tuple(recent),scope))return {public:dto("account-changed",null,null)};
  const usage=await readRuneModelUsage({approved:true,signal:controller.signal,scopeCurrent:observed=>still()&&(!observed||same(observed,scope)),
   readState:async()=>{
    const s=await check();return {scope:tuple(s),value:s};
   },
   // This existing production endpoint verifies actual authorized identity
   // and the declared request revision on its own token-protected read.
   readOverview:async()=>{
    const value=await get("/api/account/overview",scope.revision,credential);
    return {scope:value&&still()?scope:null,value};
   }});
  const readiness=await get("/api/v2/rune/provider-readiness",scope.revision,credential);
  const final=await check();
  if(unavailableState(final,scope.revision)&&still())return {public:dto("subscription-preview-unavailable",null,null)};
  if(!still()||!usable(final)||!same(tuple(final),scope))return {public:dto("account-changed",null,null)};
  const rows=usage.status==="ready"&&usage.view.activeMode==="subscription"?usage.view.groups.subscription:[];
  const allowed=new Set(rows.filter(row=>row.eligibleOnLegacyRoute===true).map(row=>row.id));
  const verified=verifiedIds(readiness),models=verified.filter(id=>allowed.has(id));
  const completeUsage=usage.status==="ready"&&usage.view.activeMode==="subscription"?usage:null;
  return {public:dto(models.length?"subscription-preview-ready":"subscription-preview-unavailable",completeUsage,
     completeUsage&&verified.length?models.length:null),models};
 }
 return Object.freeze({
  close,
  /** Record guest just before the existing trusted user-click broker begins. */
  prepareLogin({confirmed}={}){
   if(confirmed!==true)return Promise.resolve(status("not-authorized"));
   return exclusive(async()=>{
    if(guest||linked)return status("already-prepared");
    const result=await get("/api/state"),c=creds(account);
    if(!result||result.connected!==false||!Number.isSafeInteger(result.accountRevision)||result.accountRevision<0||
       hasCredential(c.token)||hasCredential(c.aiKey))return status("not-guest");
    guest={revision:result.accountRevision};
    return status("guest-bound");
   });
  },
  /** Invoke only on actual completed broker poll following the same visible click. */
  observeLogin(brokerResult){
   return exclusive(async()=>{
    if(!guest||linked||!["signed-in","subscription-enable-required","subscription-configured"].includes(brokerResult?.state))
     return status("not-authenticated");
    const credential=creds(account),fresh=await get("/api/state",guest.revision+1,credential),scope=tuple(fresh);
    if(unavailableState(fresh,guest.revision+1)&&current()&&sameCred(credential,creds(account)))return status("unavailable");
    if(!scope||scope.revision!==guest.revision+1||!hasCredential(credential.token))return changed();
    if(!active(fresh))return changed();
    if(usable(fresh)&&!configuredCred(credential))return changed();
    linked={scope,credential,configured:usable(fresh)};
    return status(linked.configured?"subscription-active":"subscription-enable-required");
   });
  },
  /** Invoke only after the separate existing confirmation to enable subscription. */
  observeEnable(brokerResult){
   return exclusive(async()=>{
    if(!linked||linked.configured||brokerResult?.state!=="subscription-configured")return status("not-authenticated");
    const expected=linked,credential=creds(account);
    if(expected.credential.token!==credential.token||!configuredCred(credential))return changed();
    const fresh=await get("/api/state",expected.scope.revision+1,credential),scope=tuple(fresh);
    if(unavailableState(fresh,expected.scope.revision+1)&&current()&&sameCred(credential,creds(account)))return status("unavailable");
    if(!sameOwner(expected.scope,scope)||scope.revision!==expected.scope.revision+1||!usable(fresh))return changed();
    linked={scope,credential,configured:true};return status("subscription-active");
   });
  },
  async usage(){
   return exclusive(async()=>{
    if(!linked?.configured)return dto("subscription-not-verified",null,null);
    const view=await readUsageSnapshot();
    if(view.public.state==="account-changed")close();
    return view.public;
   });
  },
  /** Atomically replace just the host's read-only bridge binding; do not activate a relay. */
  commitReadBinding({replace}={}){
   if(typeof replace!=="function")return Promise.resolve(status("not-authorized"));
   return exclusive(async()=>{
    if(rebound||!linked?.configured)return status("not-authenticated");
    const expected=linked,{public:view,models}=await readUsageSnapshot();
    if(view.state==="account-changed")return changed();
    if(!models?.length||!lookup()||expected!==linked)return view;
    const ids=Object.freeze(models.slice());
    const verifyCurrent=()=>lookup()&&expected===linked;
    // `replace` is a private synchronous compare-and-swap on the same staged app;
    // it must call verifyCurrent at its commit point. Future reads must re-attest
    // state, and the callback/IDs must never be treated as model dispatch authority.
    const lease=Object.freeze({modelIds:ids,verifyCurrent,dispatchEnabled:false,walletFallback:false});
    const {scope,credential}=expected;
    const verifyRead=async()=>{
      if(!verifyCurrent())return "stale";
      let fresh;try{fresh=await get("/api/state",scope.revision,credential);}catch{return verifyCurrent()?"unavailable":"stale";}
      if(!verifyCurrent())return "stale";
      if(unavailableState(fresh,scope.revision))return "unavailable";
      return usable(fresh)&&same(tuple(fresh),scope)?"current":"stale";
    };
    readBindings.set(lease,{app,guestRevision:guest.revision,verifyCurrent,
      facade:Object.freeze({revision:scope.revision,modelIds:ids,verifyCurrent,verifyRead,
        readUsage:()=>verifyCurrent()?readUsageSnapshot().then(snapshot=>snapshot.public):Promise.resolve(dto("account-changed",null,null))})});
    try{
      if(replace(lease)!==true)return status("replacement-not-accepted");
    }finally{readBindings.delete(lease);}
    if(!verifyCurrent())return changed();
    rebound=true;return status("read-binding-replaced",{usage:view});
   });
  },
 });
}

