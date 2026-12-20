import {asCredits,creditAmount} from "./credit-pricing.js";
const shortMoney=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:2});
const fine=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:6});
export function toman(value){
  if(!Number.isFinite(value)||value<0)return "نامشخص";
  if(value===0)return "0 تومان";
  if(value<1)return "کمتر از یک تومان ("+ (value<0.000001?"زیر 0.000001":fine.format(value))+")";
  const label=value>=1e9?"میلیارد":value>=1e6?"میلیون":value>=1000?"هزار":"";
  const unit=value>=1e9?1e9:value>=1e6?1e6:1000;
  if(!label)return fine.format(value)+" تومان";
  const compact=value/unit;
  return fine.format(value)+" تومان ("+(Number.isInteger(compact)?"":"حدود ")+shortMoney.format(compact)+" "+label+" تومان)";
}
const MAX_TOKENS=1_000_000_000, MAX_RUNS=10_000;
const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:6});
export function costRate(raw){
  if(typeof raw!=="string"||!/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw.trim()))return null;
  const n=Number(raw);
  return Number.isFinite(n)&&n>=0?n:null;
}
export function costCount(raw,max){
  if(typeof raw!=="string"||!/^\d+$/.test(raw))return null;
  const n=Number(raw);
  return Number.isSafeInteger(n)&&n<=max?n:null;
}
export function estimateModelCost(rates,{input,output,runs,cached=0}){
  const valid=Number.isSafeInteger(runs)&&runs>=1&&runs<=MAX_RUNS;
  const part=(rate,tokens)=>{
    if(!valid||!Number.isSafeInteger(tokens)||tokens<0||tokens>MAX_TOKENS)return null;
    if(tokens===0)return 0;
    if(!Number.isFinite(rate)||rate<0)return null;
    const value=(tokens*runs/1_000_000)*rate;
    return Number.isFinite(value)?value:null;
  };
  const cacheValid=Number.isSafeInteger(input)&&Number.isSafeInteger(cached)&&cached>=0&&cached<=input;
  const regular=cacheValid?part(rates.input,input-cached):null, cacheCost=cacheValid?part(rates.cache,cached):null;
  const inCost=regular===null||cacheCost===null?null:regular+cacheCost,outCost=part(rates.output,output);
  const sum=inCost===null||outCost===null?null:inCost+outCost;
  return {input:inCost,output:outCost,total:Number.isFinite(sum)?sum:null};
}
// A rough sizing heuristic, not a provider tokenizer. Script runs receive
// different character weights; code punctuation and emoji are counted separately.
export function estimateTextTokens(text){
  if(typeof text!=="string"||!text.trim())return 0;
  let amount=0;
  const parts=text.match(/\p{Script_Extensions=Arabic}+(?:\u200c\p{Script_Extensions=Arabic}+)*|[A-Za-z0-9]+|[^\s]/gu)||[];
  for(const part of parts){
    const length=[...part].length;
    if(/^\p{Script_Extensions=Arabic}/u.test(part))amount+=Math.max(1,length/2.1);
    else if(/^[A-Za-z0-9]/.test(part))amount+=Math.max(1,length/4);
    else amount+=/\p{Extended_Pictographic}/u.test(part)?2:1;
  }
  return Math.max(1,Math.ceil(amount));
}
const presets={short:180,medium:500,long:1200};
const node=(tag,text,className)=>{
  const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;
};
const amount=(value,unknown="نامشخص")=>value===null?unknown:
  value>0&&value<.000001?"کمتر از "+fmt.format(.000001)+" تومان":fmt.format(value)+" تومان";
export function modelCost({initialText="",initialOutput="medium",onCompare,credit=false,pricingModel,compact=false}={}){
  const fmtAmount=(value,fallback="نامشخص")=>value===null?fallback:credit?creditAmount(asCredits(value)):amount(value,fallback);
  const element=node("section","","pa-model-cost");element.dir="rtl";
  const total=node("strong");total.dataset.costValue="total";
  const model=node("bdi","","pa-model-cost-name");model.dir="auto";
  const estimateCard=node("div","","pa-model-cost-primary"),example=node("p","","pa-model-cost-example");
  estimateCard.setAttribute("role","status");estimateCard.setAttribute("aria-live","polite");estimateCard.setAttribute("aria-atomic","true");
  const totalLabel=node("span","هزینهٔ تقریبی یک درخواست");estimateCard.append(totalLabel,total);
  element.append(model);
  const beginner=node("div","","pa-model-cost-beginner");
  const inputLabel=node("label"),text=node("textarea");
  text.rows=3;text.maxLength=16000;text.value=initialText.slice(0,16000);text.placeholder="مثال: برای معرفی این محصول یک کپشن کوتاه بنویس.";
  inputLabel.append(node("span","متن درخواست (اختیاری)"),text);text.setAttribute("aria-label","متن درخواست");
  const outputLabel=node("label"),replySize=node("select");
  for(const [key,label] of [["short","کوتاه، چند جمله"],["medium","متوسط، چند بند"],["long","بلند، یک توضیح کامل"]])replySize.add(new Option(label,key));
  replySize.value=Object.hasOwn(presets,initialOutput)?initialOutput:"medium";
  outputLabel.append(node("span","اندازهٔ پاسخ (تقریبی)"),replySize);
  beginner.append(inputLabel,outputLabel);element.append(beginner);
  const rateList=node("dl","","pa-model-cost-rates"),rateNodes={};
  for(const [key,label] of [["input","نرخ ورودی"],["cache","نرخ ورودی کش‌شده"],["output","نرخ خروجی"]]){
    const cell=node("div");const value=node("dd");rateNodes[key]=value;
    cell.append(node("dt",label),value);rateList.append(cell);
  }

  const fields=node("div","","pa-model-cost-fields"),controls={};
  for(const [key,label,value,max,min] of [["input","کل توکن ورودی در هر اجرا","0",MAX_TOKENS,0],["cached","از ورودی: توکن کش‌شده","0",MAX_TOKENS,0],["output","توکن خروجی، شامل استدلال","500",MAX_TOKENS,0],["runs","تعداد اجرا","1",MAX_RUNS,1]]){
    const field=node("label"),control=node("input");control.type="number";control.step="1";control.min=String(min);control.max=String(max);
    control.inputMode="numeric";control.value=value;control.dir="ltr";control.dataset.costCount=key;controls[key]=control;
    field.append(node("span",label),control);fields.append(field);
  }
  const advance=node("details","","pa-model-cost-manual");
  const estimateLine=node("p","","pa-model-cost-estimate");
  const results=node("div","","pa-model-cost-result");
  const list=node("dl"),values={};
  for(const [key,label] of [["input","هزینهٔ ورودی"],["output","هزینهٔ خروجی"]]){
    const row=node("div"),value=node("dd");value.dataset.costValue=key;values[key]=value;row.append(node("dt",label),value);list.append(row);
  }
  const formula=node("div","","pa-model-cost-formula"),note=node("p","","pa-model-cost-note");
  results.append(list,formula);
  advance.append(node("summary",compact?"جزئیات محاسبه":"نرخ‌ها و تعداد توکن"),rateList,
    node("p","توکن کش‌شده بخشی از ورودی است، نه مقدار اضافه. اگر از کش مطمئن نیستی، روی 0 بگذار."),fields,estimateLine,results);
  if(onCompare){
    const compare=node("button","استفاده از این اندازه در فهرست","pa-model-cost-compare");compare.type="button";
    compare.onclick=()=>{const scenario=getScenario();if(scenario)onCompare(scenario);};
    compare.dataset.costCompare="true";advance.append(compare);
  }
  if(compact){
    const disclaimer=node("p","برآورد محلی است؛ چیزی ارسال یا کم نمی‌شود.","pa-model-cost-quiet");
    advance.append(example,note);
    element.append(estimateCard,disclaimer,advance);
  }else element.append(estimateCard,example,note,advance);
  let rates={input:null,output:null,cache:null},available=false,manualTouched=false;
  function counts(){
    if(advance.open)return {input:costCount(controls.input.value,MAX_TOKENS),output:costCount(controls.output.value,MAX_TOKENS),runs:costCount(controls.runs.value,MAX_RUNS),cached:costCount(controls.cached.value,MAX_TOKENS)};
    return {input:estimateTextTokens(text.value),output:presets[replySize.value],runs:1};
  }
  function render(){
    if(!advance.open&&!manualTouched){
      controls.input.value=String(estimateTextTokens(text.value));
      controls.output.value=String(presets[replySize.value]);
    }
    const c=counts(), requested=advance.open||!!text.value.trim();
    const invalid=c.input===null||c.output===null||c.runs===null||c.runs<1||c.cached===null||(c.cached??0)>c.input;
    const costs=available&&requested?estimateModelCost(rates,c):{input:null,output:null,total:null};
    Object.entries(controls).forEach(([key,control])=>control.setAttribute("aria-invalid",String(advance.open&&(c[key]===null||key==="runs"&&c.runs<1||key==="cached"&&(c.cached??0)>c.input))));
    for(const key of Object.keys(values))values[key].textContent=fmtAmount(costs[key],invalid||!requested?"-":"نامشخص");
    estimateLine.textContent=requested&&!invalid?("تخمین اندازه: ")+fmt.format(c.input)+" توکن ورودی و "+fmt.format(c.output)+" توکن پاسخ":"متنی وارد نشده؛ هنوز هزینه‌ای برآورد نمی‌شود.";
    totalLabel.textContent=(credit?"کردیت تخمینی · ":"هزینهٔ تخمینی · ")+(c.runs>1?fmt.format(c.runs)+" درخواست":"یک درخواست");
    total.textContent=invalid?"تعدادها را بررسی کن":!requested?"متنت را بنویس":credit?fmtAmount(costs.total):toman(costs.total);
    const exampleText="برای این محصول یک کپشن بنویس.";
    const exampleTotal=available?estimateModelCost(rates,{input:estimateTextTokens(exampleText),output:presets.short,runs:1}).total:null;
    example.textContent=exampleTotal===null?"نمونه: «برای این محصول یک کپشن بنویس» با پاسخ چند جمله‌ای. تعرفهٔ کامل این مدل در دسترس نیست.":
      "نمونه: «برای این محصول یک کپشن بنویس» با پاسخ چند جمله‌ای ≈ "+fmtAmount(exampleTotal);
    const compareControl=advance.querySelector("[data-cost-compare]");
    if(compareControl)compareControl.disabled=!getScenario();
    formula.replaceChildren();
    if(available&&requested&&!invalid){
      const cached=c.cached??0;
      for(const [key,label,n] of [["input","ورودی عادی",c.input-cached],["cache","ورودی کش‌شده",cached],["output","خروجی",c.output]]){
        const rate=rates[key];
        if(rate===null||key==="cache"&&n===0)continue;
        formula.append(node("p",label+": "+(credit?fmtAmount(rate):fmt.format(rate)+" تومان")+" × ("+fmt.format(n)+" توکن ÷ 1,000,000)"+(c.runs===1?"":" × "+fmt.format(c.runs)+" اجرا")+" = "+fmtAmount(n*c.runs/1_000_000*rate)));
      }
    }
    note.textContent=invalid?"تعدادها را بررسی کن؛ کش نمی‌تواند از کل ورودی بیشتر باشد.":
      !available?"برای دیدن تعرفه، یک مدل انتخاب کن.":
      !requested?"با نوشتن متن، برآورد همین‌جا نمایش داده می‌شود. هیچ متنی ارسال نمی‌شود.":
      costs.total===null?"نرخ بخشی از مصرف منتشر نشده، پس جمع قابل محاسبه نیست.":
      (credit?"محاسبه با وزن اعلام‌شدهٔ اشتراک است. ":"")+"برآورد محلی است، نه سقف رزرو یا برداشت. فایل‌ها و تاریخچه اضافه نمی‌شوند؛ خروجی استدلالی هم جزو خروجی حساب می‌شود.";
  }
  function rerender(){render();element.dispatchEvent(new Event("change"));}
  fields.addEventListener("input",()=>{manualTouched=true;render();});
  beginner.addEventListener("input",render);
  beginner.addEventListener("change",render);
  advance.addEventListener("toggle",rerender);
  function update(option){
    available=!!option?.value&&!option.disabled;
    rates=available?(credit?{input:costRate(String(pricingModel?.input_toman_per_million)),output:costRate(String(pricingModel?.output_toman_per_million))}:{input:costRate(option.dataset.input),output:costRate(option.dataset.output)}):{input:null,output:null};
    rates.cache=available?costRate(String(pricingModel?.cache_read_toman_per_million??option.dataset.cache)):null;
    model.textContent=available?option.textContent.trim():"مدل انتخاب نشده";
    for(const key of Object.keys(rateNodes))rateNodes[key].textContent=rates[key]===null?"نرخ منتشر نشده":fmtAmount(rates[key])+" برای هر یک میلیون توکن";
    render();
  }
  function getScenario(){
    if(!advance.open&&!text.value.trim())return null;
    const {input,output,runs,cached=0}=counts();
    return input===null||output===null||runs===null||runs<1||cached===null||cached>input?null:{inputTokens:input,outputTokens:output,runs,...(cached?{cachedTokens:cached}:{})};
  }
  function setText(value){text.value=typeof value==="string"?value.slice(0,16000):"";render();}
  update(null);return {element,update,getScenario,setText};
}

// A clean build session with the bundled tools measured ~24.6k by our text
// heuristic. Keep the prior explicit so tiny non-agent requests cannot erase it.
export function agentUsage(profile,text=""){
  const samples=Number(profile?.samples)||0;
  const weight=samples>=3&&profile.inputTokens>0&&profile.outputTokens>0?Math.min(.8,samples/(samples+8)):0;
  const input=Math.round(20000*(1-weight)+(weight?Math.max(12000,profile.inputTokens)*weight:0));
  const output=Math.round(500*(1-weight)+(weight?profile.outputTokens*weight:0));
  return {input:input+estimateTextTokens(text),output,samples:weight?samples:0};
}
export function agentCost(model,input,output,profile,eligible=input){
  const rates=[model.input_toman_per_million,model.output_toman_per_million];
  if(rates.some(v=>!["string","number"].includes(typeof v)||!String(v).trim()))return null;
  const [normal,answer]=rates.map(Number);
  const price=estimateModelCost({input:normal,output:answer},{input,output,runs:1}).total;
  const cache=profile?.modelCache?.[model.id];
  const rate=costRate(String(model.cache_read_toman_per_million));
  if(price===null||rate===null||!(cache?.samples>=3)||!Number.isFinite(Number(cache.cacheRatio)))return price;
  const cached=Math.min(eligible,input*Math.max(0,Math.min(1,Number(cache.cacheRatio))));
  return ((input-cached)*normal+cached*rate+output*answer)/1e6;
}
