// Private IPC attached by the launcher to its own native child stdin/stdout pipes only.
// Never accept pipes from a session tool, webview, shell, or existing desktop process.
import {randomBytes,timingSafeEqual} from "node:crypto";

const prefix="PAASTA-RUNE-PANEL/1 ";
const commands=new Set(["login","poll","enable-subscription","activation-status","snapshot","usage","cancel"]);
const statuses=new Set(["account-changed","account-not-ready","already-attempted","already-signed-in","already-started","authorization-url-denied",
 "browser-unavailable","busy","closed","expired","not-pending","signed-in","subscription-configured","subscription-enable-required",
 "subscription-not-verified","subscription-required","unavailable","waiting",
 "subscription-enable-status-unavailable","subscription-enable-unverified","subscription-enable-failed"]);
const safeName=v=>typeof v==="string"&&v.trim().length>0&&[...v].length<=80&&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v)&&!/\b(?:paasta(?:_ai)?_|sk-|gh[pousr]_)[A-Za-z0-9_-]{12,}/i.test(v);
const value=v=>Number.isSafeInteger(v)&&v>=0;
const identity=s=>s?.connected===true&&Number.isSafeInteger(s.accountRevision)&&typeof s.account?.id==="string"&&
 s.account.id.length>0&&typeof s.account?.tenantId==="string"&&s.account.tenantId.length>0?
 JSON.stringify([s.accountRevision,s.account.id,s.account.tenantId]):null;

async function json(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))return null;
 const chunks=[];let n=0;
 for await(const part of response.body){n+=part.length;if(n>512*1024)return null;chunks.push(part);}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function readRuneSidebarAccount({app,isCurrent,signal}={}){
 if(typeof isCurrent!=="function"||isCurrent()!==true||typeof app?.capability!=="string"||
   !/^[A-Za-z0-9_-]{20,128}$/.test(app.capability))return null;
 try{
  const u=new URL(app.url);
  if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.pathname!=="/"||u.username||u.password||u.search||u.hash)return null;
  const auth="Bearer "+app.capability,deadline=AbortSignal.timeout(25000),cancel=signal?AbortSignal.any([signal,deadline]):deadline;
  const get=async(path,revision)=>{
   if(isCurrent()!==true)return null;
   const response=await fetch(u.origin+path,{method:"GET",redirect:"error",cache:"no-store",signal:cancel,headers:{
    Authorization:auth,...(path==="/api/state"?{"X-PaastaCode-Fast-State":"1"}:{}),...(revision===undefined?{}:{"X-PaastaCode-Account":String(revision)})}});
   if(!response.ok){await response.body?.cancel().catch(()=>{});return null;}
   return json(response);
  };
  const state=await get("/api/state"),owner=identity(state);
  if(!owner)return null;
  // This existing production route verifies its result against the current owner/tenant.
  const info=await get("/api/account/overview",state.accountRevision);
  if(!info||!safeName(info.name))return null;
  const latest=await get("/api/state",state.accountRevision);
  if(isCurrent()!==true||identity(latest)!==owner)return null;
  return Object.freeze({name:info.name.trim(),balanceToman:value(info.balanceToman)?info.balanceToman:null});
 }catch(error){console.error("[PaastaCode] readRuneSidebarAccount failed:",error?.name||"Error",error?.message||"");return null;}
}
export async function readRuneSidebarUsage({app,isCurrent,signal}={}){
 if(typeof isCurrent!=="function"||isCurrent()!==true||typeof app?.capability!=="string"||
   !/^[A-Za-z0-9_-]{20,128}$/.test(app.capability))return null;
 try{
  const u=new URL(app.url);
  if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.pathname!=="/"||u.username||u.password||u.search||u.hash)return null;
  const auth="Bearer "+app.capability,deadline=AbortSignal.timeout(25000),cancel=signal?AbortSignal.any([signal,deadline]):deadline;
  const get=async(path,revision)=>{
   if(isCurrent()!==true)return null;
   const response=await fetch(u.origin+path,{method:"GET",redirect:"error",cache:"no-store",signal:cancel,headers:{
    Authorization:auth,...(path==="/api/state"?{"X-PaastaCode-Fast-State":"1"}:{}),...(revision===undefined?{}:{"X-PaastaCode-Account":String(revision)})}});
   if(!response.ok){await response.body?.cancel().catch(()=>{});return null;}
   return json(response);
  };
  const state=await get("/api/state"),owner=identity(state);
  if(!owner)return null;
  const info=await get("/api/account/overview",state.accountRevision);
  if(!info?.credits)return null;
  const latest=await get("/api/state",state.accountRevision);
  if(isCurrent()!==true||identity(latest)!==owner)return null;
  const burstSeconds=Number.isSafeInteger(info.current?.burstSeconds)&&info.current.burstSeconds>=0?info.current.burstSeconds:null;
  const creditOne=x=>x&&typeof x.total==="number"&&Number.isFinite(x.total)&&typeof x.remaining==="number"&&Number.isFinite(x.remaining)?
   {total:x.total,used:typeof x.used==="number"&&Number.isFinite(x.used)?x.used:Math.max(0,x.total-x.remaining),remaining:x.remaining,resetAt:typeof x.resetAt==="string"?x.resetAt:null,unit:"credits"}:null;
  const burst=creditOne(info.credits.burst),week=creditOne(info.credits.week),period=creditOne(info.credits.period);
  if(!burst&&!week&&!period)return null;
  return Object.freeze({
   state:"subscription-preview-ready",
   modelCount:null,
   quota:{burst,week,period},
   quotaMeta:{burstSeconds,verifiedFiveHour:burstSeconds===18000},
   dispatchEnabled:false,walletFallback:false,
  });
 }catch(error){console.error("[PaastaCode] readRuneSidebarUsage failed:",error?.name||"Error",error?.message||"");return null;}
}
function accountDTO(result){
 return safeName(result?.name)?{name:result.name.trim(),balanceToman:value(result.balanceToman)?result.balanceToman:null}:null;
}
function quotaDTO(result){
 if(result?.dispatchEnabled!==false||result.walletFallback!==false||
  !["subscription-preview-ready","subscription-preview-unavailable"].includes(result.state))return null;
 const number=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
 const stamp=x=>typeof x==="string"&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T[^\s]+$/.test(x)&&Number.isFinite(Date.parse(x))?x:null;
 const one=x=>x?.unit==="credits"?{total:number(x.total),used:number(x.used),remaining:number(x.remaining),resetAt:stamp(x.resetAt),unit:"credits"}:null;
 const burstSeconds=Number.isSafeInteger(result.quotaMeta?.burstSeconds)&&result.quotaMeta.burstSeconds>=0?result.quotaMeta.burstSeconds:null;
 return {modelCount:Number.isSafeInteger(result.modelCount)&&result.modelCount>=0?result.modelCount:null,
  quota:{burst:one(result.quota?.burst),week:one(result.quota?.week),period:one(result.quota?.period)},
  quotaMeta:{burstSeconds,verifiedFiveHour:burstSeconds===18000&&result.quotaMeta?.verifiedFiveHour===true},
  dispatchEnabled:false,walletFallback:false};
}
function visible(result){
 const state=statuses.has(result?.state)?result.state:"unavailable",out={state};
 const offer=result?.subscriptionOffer,now=Date.now();
 if(state==="subscription-enable-required"&&offer?.eligible===true&&offer.sameAccountVerified===true&&
    Number.isSafeInteger(offer.expiresAtMs)&&offer.expiresAtMs>now&&offer.expiresAtMs-now<=45000)
   out.subscriptionOffer={eligible:true,sameAccountVerified:true,expiresAtMs:offer.expiresAtMs};
 if(state==="waiting"&&Number.isInteger(result.pollAfterMs)&&result.pollAfterMs>=1&&result.pollAfterMs<=5000)
   out.pollAfterMs=result.pollAfterMs;
 return out;
}
/**
 * Only pass child.stdout and child.stdin from a newly launched,
 * verified native candidate. Child main-process IPC is explicitly opt-in.
 * Do not mirror these streams as logs; private capability material never leaves them.
 */
export function bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent,readAccount,readUsage}={}){
 if(!fromChild||!toChild||!["on","off"].every(k=>typeof fromChild[k]==="function")||
   !["on","off","write"].every(k=>typeof toChild[k]==="function")||
   !["begin","openAuthorization","poll","enableSubscription","close"].every(k=>typeof broker?.[k]==="function")||
   typeof isCurrent!=="function"||typeof readAccount!=="function")throw TypeError("Dedicated child streams and native controller required.");
 const token=randomBytes(32).toString("base64url"),key=Buffer.from(token);
 const controller=new AbortController();
 let alive=true,busy=false,sequence=0,buf=[],count=0,dropping=false;
 const current=()=>alive&&isCurrent()===true;
 function write(packet){
  if(!alive||toChild.destroyed||toChild.writableEnded)return;
  toChild.write(prefix+JSON.stringify(packet)+"\n");
 }
 function close(){
  if(!alive)return;
  alive=false;controller.abort();broker.close();buf=[];count=0;
  fromChild.off("data",feed);fromChild.off("end",close);fromChild.off("close",close);
  toChild.off("close",close);
 }
 async function one(bytes){
  if(!current()){close();return;}
  if(bytes.length<prefix.length||bytes.subarray(0,prefix.length).toString("utf8")!==prefix)return;
  let input;
  try{input=JSON.parse(bytes.subarray(prefix.length).toString("utf8"));}catch{return;}
  if(!input||typeof input!=="object"||Object.keys(input).length!==3||
    !Number.isSafeInteger(input.seq)||input.seq!==sequence+1||!commands.has(input.command)||
    typeof input.token!=="string"||input.token.length!==token.length)return;
  const copy=Buffer.from(input.token);if(copy.length!==key.length||!timingSafeEqual(copy,key))return;
  sequence=input.seq;
  if(input.command==="cancel"){write({seq:input.seq,state:"closed"});close();return;}
  if(busy){write({seq:input.seq,state:"busy"});return;}
  busy=true;
  try{
   let result;
   if(input.command==="login"){
    result=await broker.begin({confirmed:true});
    if(result?.state==="browser-approval-required"){
     if(!current()){close();return;}
     result=await broker.openAuthorization({confirmed:true});
    }
    if(result?.state!=="waiting")console.error("[PaastaCode] login state:",result?.state||"unknown");
   }else if(input.command==="poll")result=await broker.poll();
   else if(input.command==="enable-subscription")result=await broker.enableSubscription({confirmed:true});
   else if(input.command==="activation-status")result=typeof broker.readActivationStatus==="function"?await broker.readActivationStatus():{state:"unavailable"};
   else if(input.command==="usage"){
    const usage=typeof readUsage==="function"?quotaDTO(await readUsage({signal:controller.signal})):null;
    if(!current()){close();return;}
    write({seq:input.seq,state:usage?"usage-ready":"usage-unavailable",usage});return;
   }
   else{
    const account=accountDTO(await readAccount({signal:controller.signal}));
    if(!current()){close();return;}
    write({seq:input.seq,state:account?"account-ready":"account-unavailable",account});return;
   }
   if(!current()){close();return;}
   write({seq:input.seq,...visible(result)});
  }catch{if(current())write({seq:input.seq,state:"unavailable"});else close();}
  finally{busy=false;}
 }
 function feed(chunk){
  for(const byte of chunk){
   if(!alive)return;
   if(byte===10){
    if(!dropping&&count)void one(Buffer.from(buf));
    buf=[];count=0;dropping=false;continue;
   }
   if(dropping)continue;
   if(++count>384){buf=[];dropping=true;continue;}
   buf.push(byte);
  }
 }
 fromChild.on("data",feed);fromChild.on("end",close);fromChild.on("close",close);toChild.on("close",close);
 fromChild.once("error",close);toChild.once("error",close);
 write({hello:1,token});
 return Object.freeze({close});
}

