// Trusted Node host only. No listener, renderer API, or production wiring.
const official='https://console.paasta.cloud';
const key=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
function scope(value){
 return value?.origin===official&&key.test(value?.id||'')&&key.test(value?.tenantId||'')&&
   Number.isSafeInteger(value.revision)&&value.revision>=0?
   {id:value.id,tenantId:value.tenantId,revision:value.revision}:null;
}
const matches=(a,b)=>a&&b&&a.id===b.id&&a.tenantId===b.tenantId&&a.revision===b.revision;
const sameOwner=(a,b)=>a&&b&&a.id===b.id&&a.tenantId===b.tenantId;
const tag=state=>Object.freeze({state,dispatchEnabled:false,walletFallback:false});
/** restore and cloud probe callbacks belong to one explicitly opted-in, read-only isolated preview. */
export function createRestoredPreviewStartup({optIn=false,vault,identify,install,scopeCurrent,clear,clock=Date.now,revoke}={}){
 if(optIn!==true||![vault?.restore,vault?.forget,identify,install,scopeCurrent,clear,clock].every(x=>typeof x==='function'))
   throw new Error('Persistent preview is not enabled.');
 let active=null, generation=0, busy=false, closed=false;
 const invalidate=()=>{
   generation++;
   const prior=active;active=null;
   try{prior?.binding?.close();}finally{clear();}
 };
 const current=(entry,n)=>!closed&&generation===n&&scopeCurrent()===true&&clock()<entry.expiresAt;
 const sample=async entry=>scope(await identify(entry.credentials));
 const accepted=snapshot=>snapshot?.dispatchEnabled===false&&snapshot.walletFallback===false&&snapshot.state==='subscription-preview-ready';
 return Object.freeze({
  async start(){
   if(closed||busy)return tag('unavailable');
   invalidate();const n=generation;busy=true;
   let opened;
   try{
    if(scopeCurrent()!==true)return tag('guest');
    const entry=await vault.restore();
    if(!entry||!Number.isSafeInteger(entry.expiresAt)||!current(entry,n))return tag('guest');
    const first=await sample(entry);
    if(!current(entry,n)||!sameOwner(entry.owner,first))return tag('guest');
    opened=await install({scope:Object.freeze(first),credentials:entry.credentials,readOnly:true,
      current:()=>current(entry,n),verifyScope:async()=>current(entry,n)&&matches(first,await sample(entry))&&current(entry,n)});
    if(opened?.readOnly!==true||typeof opened.readUsage!=='function'||typeof opened.close!=='function'||
      !current(entry,n)||!matches(first,await sample(entry))||!current(entry,n))return tag('guest');
    active={entry,scope:first,binding:opened};opened=null;
    return tag('signed-in-read-only');
   }catch{return tag('guest');}
   finally{opened?.close?.();busy=false;}
  },
  async usage(){
   const a=active,n=generation;
   if(!a)return tag('guest');
   try{
     if(!current(a.entry,n)||!matches(a.scope,await sample(a.entry))||!current(a.entry,n))throw new Error();
     const result=await a.binding.readUsage();
     if(!current(a.entry,n)||!matches(a.scope,await sample(a.entry))||!current(a.entry,n))throw new Error();
     if(!accepted(result))return tag('usage-unavailable');
     const window=q=>{
      if(!q||q.unit!=='credits'||![q.total,q.remaining].every(v=>Number.isFinite(v)&&v>=0)||q.remaining>q.total)return null;
      return Object.freeze({unit:'credits',total:q.total,remaining:q.remaining,used:q.total-q.remaining});
     };
     const seconds=result.quotaMeta?.burstSeconds;
     return Object.freeze({...tag('subscription-preview-ready'),
       modelCount:Number.isSafeInteger(result.modelCount)&&result.modelCount>=0&&result.modelCount<=200?result.modelCount:null,
       quota:Object.freeze({burst:window(result.quota?.burst),week:window(result.quota?.week),period:window(result.quota?.period)}),
       quotaMeta:Object.freeze({burstSeconds:Number.isSafeInteger(seconds)&&seconds>0?seconds:null,
         verifiedFiveHour:seconds===18000&&result.quotaMeta?.verifiedFiveHour===true})});
   }catch{if(generation===n)invalidate();return tag('guest');}
  },
  async forget({confirmed=false,remote=false}={}){
   if(closed||busy||confirmed!==true||remote&&typeof revoke!=='function')return tag('not-authorized');
   const a=active;invalidate();busy=true;
   try{
    await vault.forget({confirmed:true});
    if(!remote)return tag('local-forgotten');
    // Independent deliberate action. Never retry or revoke a stale/wrong account.
    if(!a||!scopeCurrent()||clock()>=a.entry.expiresAt||!matches(a.scope,await sample(a.entry))||!scopeCurrent())return tag('remote-not-attempted');
    return await revoke(a.entry.credentials)===true?tag('remote-revoked'):tag('remote-unverified');
   }catch{return tag('forget-unverified');}finally{busy=false;}
  },
  close(){if(!closed){closed=true;invalidate();}},
 });
}
