import {creditAmount,asCredits,modelForPricing} from "./credit-pricing.js";
import {labelDialog,icon} from "./components.js";
import {toman} from "./model-cost.js";
import {forecast,scopeFor} from "./project-pricing.js";
import {modelSelect} from "./model-select.js";

function display(value){
  if(!(value>=1000))return toman(value>=1?Math.round(value):value);
  const rounded=Math.round(value);
  return [1e9,1e6,1000,1].flatMap((scale,index)=>{
    const part=Math.floor(rounded/scale)%1000;
    return part?[count(part)+[" میلیارد"," میلیون"," هزار",""][index]]:[];
  }).join(" و ")+" تومان";
}
const count=n=>n.toLocaleString("fa-IR-u-nu-latn");
const baseline={files:0,tests:0,kib:0};
export async function openProjectEstimate({api,field,profile,models,selected,balance,mode,pricing,valid,projects,canAnalyze=false,mount}){
  if(!mount&&document.getElementById("project-estimate"))return;
  const dialog=document.createElement(mount?"section":"dialog");
  if(mount)dialog.close=()=>dialog.remove();
  const isOpen=()=>mount?dialog.isConnected&&mount.isOpen():dialog.open;
  dialog.id="project-estimate";
  dialog.classList.add("model-related-dialog");
  const trigger=document.activeElement;
  dialog.innerHTML=`
    <header><div><h2>برآورد پروژه</h2></div><button type="button" aria-label="بستن"></button></header>
    <div class="estimate-body">
      
      <label>شرح کار<textarea dir="auto" maxlength="3000" rows="3" placeholder="مثلاً ورود با ایمیل و تست‌های آن را اضافه کن"></textarea></label>
      <div class="pa-estimate-model">مدل برای برآورد<select dir="ltr"></select></div>
      <p class="estimate-prompt" role="status"></p>
      <section hidden><small></small><strong></strong><div></div><p class="estimate-disclaimer">تخمین کار است، نه مبلغ رزرو یا برداشت نهایی.</p></section>
      <details class="estimate-more"><summary>جزئیات برآورد</summary><div class="estimate-source"><bdi>خواندن فهرست پروژه…</bdi><button type="button">تغییر پروژه</button></div><p></p><footer><span role="status"></span><button disabled>تحلیل دقیق‌تر با مدل</button></footer></details>
    </div>`;
  const el=sel=>dialog.querySelector(sel);
  el("header button").append(icon("close"));
  el("header button").onclick=()=>dialog.close();
  el(".estimate-source button").onclick=()=>{dialog.close();projects();};
  const text=el("textarea"),select=el("select"),action=el("footer button"),note=el("footer span");
  text.value=field.value.slice(0,3000);
  for(const m of models){const option=new Option(m.name||m.id,m.id,false,m.id===selected);option.dataset.search=m.provider_name||m.provider?.name||m.provider||"";select.add(option);}
  modelSelect(select,{label:"مدل برای برآورد",search:true});
  if(mount){dialog.querySelector("header").remove();select.dataset.paNativeSelect="true";mount.container.append(dialog);}
  else{
    document.body.append(dialog);labelDialog(dialog);
    dialog.onclose=()=>{dialog.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});};
    dialog.addEventListener("keydown",event=>{if(event.key==="Escape"&&!event.isComposing&&!document.querySelector("dialog.simple-picker[open]")){event.preventDefault();dialog.close();}});
    dialog.showModal();
  }
  let stats,quote,scope,busy=false;
  const hint=el(".estimate-prompt"),result=el(".estimate-body>section");
  action.hidden=!canAnalyze;
  const isCredit=pricing?.mode==="subscription"||mode==="subscription";
  const estimateAmount=(value,credits=isCredit)=>credits?creditAmount(asCredits(value)):display(value);
  function render(){
    const original=models.find(m=>m.id===select.value),model=modelForPricing(original,pricing||{mode});
    const ready=!!(model&&text.value.trim());
    action.disabled=!ready||!stats||busy;
    result.hidden=!ready;
    hint.hidden=ready;
    hint.textContent=!model?"مدل قابل استفاده‌ای در این اتصال پیدا نشد.":"شرح کار رو بنویس تا همین‌جا برآورد رایگان رو ببینی؛ نیازی به ارسال نیست.";
    if(!ready)return;
    const inventory=stats||baseline;
    const plan=scope||scopeFor(text.value,inventory);
    const price=forecast(model,text.value,inventory,plan,profile);
    result.querySelector("small").textContent=(scope?"تحلیل مدل":stats?"تخمین محلی رایگان":"تخمین اولیهٔ رایگان، فقط از شرح کار")+" · "+count(plan.files)+" فایل · "+count(plan.lines)+" خط تغییر · "+count(price.calls)+" فراخوانی";
    result.querySelector("strong").textContent=price.low===null||price.high===null?"تعرفه در دسترس نیست":isCredit?estimateAmount(price.low).replace(/ کردیت$/,"")+" تا "+estimateAmount(price.high):estimateAmount(price.low)+" تا "+estimateAmount(price.high);
    const gap=price.high===null?null:Math.ceil(price.high-balance);
    result.querySelector("div").textContent=isCredit?"از سهمیهٔ اشتراک":mode==="payg"&&Number.isFinite(balance)?"موجودی "+toman(balance)+(gap>0?" · کسری تا بالای بازه "+toman(gap):""):"معادل تعرفهٔ مصرف · برداشت واقعی تابع طرح حساب است";
    el(".estimate-more>p").textContent="سناریوی سبک‌تر: "+count(price.input)+" توکن ورودی و "+count(price.output)+" خروجی در "+count(price.calls)+" فراخوانی. سناریوی سنگین‌تر: "+count(price.highInput)+" ورودی و "+count(price.highOutput)+" خروجی در "+count(price.calls+price.extra)+" فراخوانی، بدون تخفیف کش. توکن استدلال هم جزو خروجی است. تیم، رسانه و تحلیل جداگانه قیمت‌گذاری می‌شوند.";
  }
  text.oninput=()=>{
    quote=scope=null;
    note.textContent="";
    action.hidden=!canAnalyze;
    action.textContent="تحلیل دقیق‌تر با مدل";
    render();
  };
  select.onchange=render;
  action.onclick=async event=>{
    if(event.detail>1||busy)return;
    if(!valid())return dialog.close();
    busy=text.disabled=true;
    render();
    const pending=quote;
    note.textContent=pending?"در حال تحلیل…":"دریافت تعرفه…";
    try{
      const data=await api("project/estimate","POST",{text:text.value,...(pending&&{confirmed:true,model:pending.model,price:pending.price,billingMode:pending.billingMode})});
      if(!valid()||!isOpen())return dialog.close();
      stats=data.stats;
      if(pending){
        scope=data.scope;
        action.hidden=true;
        const actual=Number.isFinite(data.usedCredits)?"مصرف ثبت‌شدهٔ تحلیل "+creditAmount(data.usedCredits):Number.isFinite(data.usedToman)?"مصرف ثبت‌شدهٔ تحلیل "+toman(data.usedToman):"مصرف نهایی را در بخش مصرف پاستا ببین";
        note.textContent=data.model+" · "+actual+" · تغییر مدل اجرا رایگان است.";
      }else{
        quote=data;
        note.textContent=data.model+" · هزینهٔ تحلیل حدود "+estimateAmount(data.price,data.billingMode==="subscription")+". مبلغ تقریبی است و مصرف را پاستا ثبت می‌کند. با تأیید، فقط شرح کار و آمار پروژه ارسال می‌شود.";
        action.textContent="تأیید و تحلیل";
      }
    }catch(error){
      quote=null;
      note.textContent=error.message;
      action.textContent="دریافت دوبارهٔ قیمت";
    }finally{busy=text.disabled=false;render();}
  };
  render();
  try{
    const data=await api("project/estimate");
    if(!isOpen()||!valid())return;
    stats=data.stats;
    el(".estimate-source bdi").textContent=data.workspace+" · "+(stats.partial?"حداقل ":"")+count(stats.files)+" فایل کد";
    if(!models.length)note.textContent="مدل قابل استفاده‌ای در حساب پیدا نشد.";
    render();
  }catch{
    if(isOpen())el(".estimate-source bdi").textContent="آمار پروژه در دسترس نیست؛ تخمین از روی شرح کار";
  }
}
