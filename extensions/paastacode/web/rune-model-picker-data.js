import {creditWeight,referenceCredits} from './credit-pricing.js';
import {modelPickerTraits} from './model-policy.js';
const modes=new Set(['subscription','payg','paused']);
const caps=['image','file','tools','webSearch'];
const clean=value=>typeof value==='string'?value.trim().slice(0,255):'';
const norm=value=>(typeof value==='string'?value.slice(0,1024).trim():'').normalize('NFKC').toLowerCase().replace(/\u064A/g,'\u06CC').replace(/\u0643/g,'\u06A9').replace(/[\u200c\u200d]/g,' ').replace(/[\u06f0-\u06f9\u0660-\u0669]/g,x=>String(x.charCodeAt(0)%16));
const validNumber=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const inList=(scope,key,id)=>Array.isArray(scope?.[key])&&scope[key].includes(id);
const safeMode=value=>modes.has(value)?value:null;
function quotaWindow(credit){
  if(!credit||typeof credit!=='object')return null;
  const total=validNumber(credit.total),used=validNumber(credit.used),remaining=validNumber(credit.remaining);
  const resetAt=typeof credit.resetAt==='string'&&/^\d{4}-\d{2}-\d{2}T[^\s]{5,35}$/.test(credit.resetAt)&&Number.isFinite(Date.parse(credit.resetAt))?credit.resetAt:null;
  return total===null&&used===null&&remaining===null&&resetAt===null?null:{total,used,remaining,resetAt,unit:'credits'};
}
function rowFor(model,group,{state,activeMode,liveSubscription,walletReady,pricing}){
  const id=clean(model.id),name=clean(model.name)||id,traits=modelPickerTraits(model),provider=clean(traits.provider)||null;
  const funding=group==='subscription'?liveSubscription:walletReady;
  const isExactSubscription=group==='subscription'&&liveSubscription&&model.input_modalities_source==='paasta-subscription';
  const approvedFiles=group==='subscription'&&liveSubscription&&inList(state,'directPdfModels',id);
  const input=traits.input,output=traits.output;
  const rank=group==='subscription'?(liveSubscription?referenceCredits(model,pricing):null):
    input===null||output===null?null:validNumber(.9*input+.1*output);
  const flags={image:isExactSubscription&&traits.vision&&inList(state,'directImageModels',id),file:approvedFiles||isExactSubscription&&traits.files,tools:funding&&traits.tools,
    // The old state has no route-verified web search model badge. Local agent search is not a provider capability.
    webSearch:false};
  const badges=caps.filter(x=>flags[x]);
  return {id,name,provider,group,selectable:funding,previewOnly:!funding,capabilities:flags,badges,
    categories:[...(traits.tools?['coding']:[]),...(rank!==null?['priced']:[]),...(traits.recommended?['recommended']:[])],
    price:rank===null?null:{value:rank,unit:group==='subscription'?'credits':'toman',tokens:1000000,inputShare:.9,outputShare:.1,cacheShare:0,estimate:true},
    rates:group==='wallet'?{input,output,cacheRead:traits.cacheRead,unit:'toman-per-million'}:null,
    weight:group==='subscription'&&liveSubscription?creditWeight(pricing,id):null};
}
/** Project the existing /api/state and /api/account/overview data. No request, key, or funding mutation. */
export function modelPickerData(state={},overview=null){
  state=state??{};
  const activeMode=safeMode(state.billingStatus?.mode);
  const sameMode=overview?.mode==null||activeMode===safeMode(overview.mode);
  const liveSubscription=sameMode&&activeMode==='subscription'&&state.billingStatus?.active===true;
  const walletReady=sameMode&&activeMode==='payg'&&state.billingStatus?.active===true;
  const pricing=state.billingPricing?.mode==='subscription'&&state.billingPricing.active===true?state.billingPricing:null;
  const groups={subscription:[],wallet:[]},seen=new Set();
  for(const m of (Array.isArray(state.models)?state.models.slice(0,10000):[])){
    const id=typeof m?.id==='string'&&m.id===m.id.trim()&&m.id.length<=255&&m.id&&!/[\x00-\x1f\x7f]/.test(m.id)?m.id:null;
    if(!id||seen.has(id))continue;
    seen.add(id);
    if(m.codingSubscription===true)groups.subscription.push(rowFor(m,'subscription',{state,activeMode,liveSubscription,walletReady,pricing}));
    const traits=modelPickerTraits(m);
    // In a subscription, API rates are display-only; never assume wallet eligibility for a model.
    if(traits.input!==null||traits.output!==null||walletReady)groups.wallet.push(rowFor(m,'wallet',{state,activeMode,liveSubscription,walletReady,pricing}));
  }
  const showQuota=liveSubscription&&overview?.mode==='subscription';
  const quota=Object.fromEntries(['burst','week','period'].map(key=>[key,showQuota?quotaWindow(overview?.credits?.[key]):null]));
  const burstSeconds=showQuota?validNumber(overview?.current?.burstSeconds):null;
  return {activeMode,groups,quota,quotaMeta:{burstSeconds,verifiedFiveHour:burstSeconds===18000}};
}
export function queryPickerGroup(group,{query='',category='all',sort='original'}={}){
  const terms=norm(query).split(/\s+/).filter(Boolean).slice(0,16);
  const rows=(Array.isArray(group)?group:[]).filter(row=>terms.every(t=>norm([row.name,row.id,row.provider,...row.badges].join(' ')).includes(t))&&
    (category==='all'||category==='economic'&&row.price!==null||row.categories.includes(category)||row.badges.includes(category)));
  const units=new Set(rows.flatMap(r=>r.price?.unit?[r.price.unit]:[]));
  // When accidentally handed mixed funding rows, do not compare a toman with a credit.
  if(units.size<=1&&(sort==='price-low'||sort==='price-high'||category==='economic')){
    const direction=sort==='price-high'?-1:1;
    rows.sort((a,b)=>a.price===null?b.price===null?0:1:b.price===null?-1:direction*(a.price.value-b.price.value));
  }
  return rows;
}
