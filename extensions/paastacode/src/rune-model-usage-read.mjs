import {modelPickerData} from '../web/rune-model-picker-data.js';

const schemaVersion=1;
const guard={readOnly:true,dispatchEnabled:false,walletFallback:false};
const result=(status,view=null)=>({schemaVersion,status,...guard,view});
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(s);
const modelId=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(s);
const revision=n=>Number.isSafeInteger(n)&&n>=0;
const name=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,160):'';
const modes=new Set(['subscription','payg','paused']);
const scopeFrom=x=>plain(x)&&id(x.accountId)&&id(x.tenantId)&&revision(x.revision)?
  {accountId:x.accountId,tenantId:x.tenantId,revision:x.revision}:null;
const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.tenantId===b.tenantId&&a.revision===b.revision;
const scopeFromState=x=>scopeFrom({accountId:x?.account?.id,tenantId:x?.account?.tenantId,revision:x?.accountRevision});
const hasState=x=>plain(x)&&x.connected===true&&x.configured===true&&x.codingGate==null&&modes.has(x.billingStatus?.mode);
const noModels=[];
function boundedState(x){
  const rows=Array.isArray(x.models)&&x.models.length<=10000?x.models:noModels;
  const counts=new Map();
  for(const row of rows)if(modelId(row?.id))counts.set(row.id,(counts.get(row.id)||0)+1);
  return {...x,models:rows.filter(row=>counts.get(row?.id)===1).slice(0,200).map(row=>({...row,
    name:name(row.name)||row.id,provider_name:name(row.provider_name??row.provider?.name??row.provider),provider:null}))};
}
function nativeView(state,overview){
  const source=modelPickerData(boundedState(state),overview);
  // Price/capability rows describe the attested legacy route, not a feature grant to Rune.
  const fundingRoutes=Object.fromEntries(['subscription','wallet'].map(group=>[group,source.groups[group].map(row=>{
    const {selectable,previewOnly,...rest}=row;
    return {...rest,eligibleOnLegacyRoute:selectable,selectable:false,previewOnly:true};
  })]));
  return {activeMode:source.activeMode,groups:fundingRoutes,quota:source.quota,quotaMeta:source.quotaMeta};
}

/**
 * Trusted in-process launcher only. Each read callback attests the account scope
 * under which its value was authenticated; the overview body doesn't contain IDs.
 * `scopeCurrent` is the authoritative guard (identity plus credential generation).
 * Never expose the callbacks, IDs, origin or credentials to a Rune window.
 */
export async function readRuneModelUsage({approved=false,readState,readOverview,scopeCurrent,signal}={}){
  if(approved!==true)return result('not-authorized');
  if(signal?.aborted)return result('cancelled');
  if(typeof readState!=='function'||typeof readOverview!=='function'||typeof scopeCurrent!=='function')return result('unavailable');
  let scope=null;
  const current=()=>!signal?.aborted&&scopeCurrent(scope?{...scope}:null)===true;
  const interrupted=()=>result(signal?.aborted?'cancelled':'stale-context');
  try{
    if(!current())return interrupted();
    const before=await readState({scope:null,signal});
    scope=scopeFrom(before?.scope);
    if(signal?.aborted)return interrupted();
    if(!hasState(before?.value))return result('setup-required');
    if(!same(scope,scopeFromState(before?.value))||!current())return interrupted();
    const overview=await readOverview({scope:{...scope},signal});
    if(!current()||!same(scope,scopeFrom(overview?.scope))||overview?.value?.mode!==before.value.billingStatus.mode)return interrupted();
    const after=await readState({scope:{...scope},signal});
    if(!current()||!same(scope,scopeFrom(after?.scope))||!same(scope,scopeFromState(after?.value))||!hasState(after?.value)||
       after.value.billingStatus.mode!==overview.value.mode||after.value.billingStatus.active!==before.value.billingStatus.active)return interrupted();
    const view=nativeView(after.value,overview.value);
    return current()?result('ready',view):interrupted();
  }catch{
    if(signal?.aborted)return result('cancelled');
    return result('unavailable');
  }
}
