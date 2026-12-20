// Paasta's published reference mix: 90% input, 10% output, no cache.
// Published weights are display-rounded; matching catalogue tariffs retain their precision.
// The catalogue weights already include any model-specific subscription surcharge.
export const tomanPerCredit=1000,creditsPerReferenceMillion=200;
const empty=Object.freeze({});
export function pricingFromContext(context){
  const mode=context?.coding?.mode;
  if(mode!=="subscription")return {mode:["payg","paused"].includes(mode)?mode:null,weights:empty};
  if(context.coding.active!==true)return {mode,weights:empty,active:false};
  const source=context.creditWeights?.weights;
  const models=Array.isArray(context.models)?context.models:[];
  const weights=Object.fromEntries(models.flatMap(model=>{
    if(!model||typeof model.id!=="string"||!model.codingSubscription||!source||!Object.hasOwn(source,model.id))return [];
    const w=source[model.id];
    return typeof w==="number"&&Number.isFinite(w)&&w>0?[[model.id,w]]:[];
  }));
  return {mode,weights,active:true};
}
export function creditWeight(pricing,id){
  const weights=pricing?.weights;
  return pricing?.mode==="subscription"&&weights&&Object.hasOwn(weights,id)&&Number.isFinite(weights[id])&&weights[id]>0?weights[id]:null;
}
const rate=value=>{
  if(typeof value!=="number"&&!(typeof value==="string"&&value.trim()))return null;
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
};
export function modelForPricing(model,pricing){
  if(!model||pricing?.mode!=="subscription")return model;
  const input=rate(model.input_toman_per_million),output=rate(model.output_toman_per_million),cache=rate(model.cache_read_toman_per_million);
  const weight=creditWeight(pricing,model.id);
  const blended=input!==null&&output!==null?0.9*input+0.1*output:0;
  const anchor=creditsPerReferenceMillion*tomanPerCredit;
  const exact=blended/anchor;
  // Do not assume prices from another billing mode. Only use the full-precision
  // tariff when it reproduces the published two-decimal weight. Otherwise keep
  // the existing reference-weight approximation; it is not the final debit.
  const matches=weight!==null&&Math.abs(exact-weight)<=0.005+1e-12;
  const factor=weight!==null&&blended>0?(matches?1:weight*anchor/blended):null;
  return {...model,
    input_toman_per_million:factor===null?null:String(input*factor),
    output_toman_per_million:factor===null?null:String(output*factor),
    cache_read_toman_per_million:factor===null||cache===null?null:String(cache*factor)};
}
export function referenceCredits(model,pricing){
  const rates=modelForPricing(model,pricing);
  if(creditWeight(pricing,model?.id)==null)return null;
  const input=rate(rates?.input_toman_per_million),output=rate(rates?.output_toman_per_million);
  return input!==null&&output!==null&&(input>0||output>0)?(0.9*input+0.1*output)/tomanPerCredit:null;
}
export function referenceTokens(credits,creditsPerMillion){
  if(!Number.isFinite(credits)||credits<0||!Number.isFinite(creditsPerMillion)||creditsPerMillion<=0)return null;
  const tokens=credits/creditsPerMillion*1e6;
  return Number.isFinite(tokens)?tokens:null;
}
const display=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:4});
export function creditAmount(value){
  if(!Number.isFinite(value)||value<0)return "نامشخص";
  if(value>0&&value<0.0001)return "کمتر از 0.0001 کردیت";
  return display.format(value)+" کردیت";
}
export const asCredits=toman=>Number.isFinite(toman)?toman/tomanPerCredit:null;
export const weightLabel=weight=>Number.isFinite(weight)?display.format(weight)+"×":"وزن نامشخص";
