export const number=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:2});
const date=new Intl.DateTimeFormat("fa-IR-u-nu-latn",{timeZone:"Asia/Tehran",dateStyle:"medium",timeStyle:"short"});
const day=new Intl.DateTimeFormat("fa-IR-u-nu-latn",{timeZone:"Asia/Tehran",dateStyle:"medium"});
const short=new Intl.DateTimeFormat("fa-IR-u-nu-latn",{timeZone:"Asia/Tehran",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
const count=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
export function walletAmount(value){
  if(typeof value==="number")return count(value)?value:null;
  if(typeof value!=="string"||!/^\d+(?:\.\d+)?$/.test(value.trim()))return null;
  const amount=Number(value);return count(amount)?amount:null;
}
export const money=value=>{const amount=walletAmount(value);return amount===null?"در دسترس نیست":number.format(amount)+" تومان";};
export const when=(value,mode="full")=>Number.isFinite(Date.parse(value))?({full:date,date:day,short}[mode]||date).format(Date.parse(value)):"";
export const shortTitle=seconds=>Number.isFinite(seconds)&&seconds>0&&seconds%3600===0?number.format(seconds/3600)+" ساعته":"5 ساعته";
export const modeTitle=mode=>({subscription:"مصرف از اشتراک",payg:"مصرف از کیف پول",paused:"مصرف متوقف است"})[mode]||"";
export function remaining(value){
  if(count(value?.remainingPercent)&&value.remainingPercent<=100)return value.remainingPercent;
  if(count(value?.remainingToman)&&count(value?.limitToman)&&value.limitToman>0&&value.remainingToman<=value.limitToman)
    return 100*value.remainingToman/value.limitToman;
  return null;
}
export function usagePercent(value){
  const n=remaining(value);
  return n===null?"در دسترس نیست":number.format(n)+"٪ باقی‌مانده";
}
export function resetLabel(value,burst=false,compact=false){
  if(!value)return "";
  if(burst&&value.active===false)return "بازه هنوز شروع نشده";
  const reset=when(value.resetAt,compact?"short":"full");
  return reset?"بازنشانی: "+reset:"زمان بازنشانی اعلام نشده";
}
