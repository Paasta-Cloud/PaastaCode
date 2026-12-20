import {icon,labelDialog} from "./components.js";
import {asCredits,creditAmount,modelForPricing} from "./credit-pricing.js";
import {estimateModelCost} from "./model-cost.js";

const effortLabels=Object.freeze({
  none:"خاموش",minimal:"حداقلی",low:"کم",medium:"متوسط",high:"زیاد",xhigh:"خیلی زیاد",max:"حداکثر"
});
const modelDefault="پیش‌فرض مدل";
const normalized=model=>Array.isArray(model?.reasoningEfforts)?
  [...new Set(model.reasoningEfforts.filter(value=>Object.hasOwn(effortLabels,value)))] : [];
const unitFormat=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:6});
export function reasoningCost(model,pricing,tokens){
  const raw=modelForPricing(model,pricing)?.output_toman_per_million;
  const output=typeof raw==="number"||typeof raw==="string"&&raw.trim()?Number(raw):null;
  if(!Number.isFinite(output)||output<0||!Number.isSafeInteger(tokens)||tokens<0)return null;
  const value=estimateModelCost({output},{input:0,output:tokens,runs:1}).output;
  return pricing?.mode==="subscription"?asCredits(value):value;
}
export function reasoningSamples(messages){
  const last=new Map();
  for(const {info,parts} of messages||[]){
    if(info?.role!=="assistant"||info.error||!info.time?.completed||info.summary||
       !["paasta","paasta-responses"].includes(info.providerID)||typeof info.modelID!=="string")continue;
    const variant=info.variant??"";
    if(variant&&!variant.startsWith("paasta-effort-"))continue;
    const effort=variant.slice("paasta-effort-".length);
    if(effort&&!Object.hasOwn(effortLabels,effort))continue;
    // A step-finish is one model call. Do not mix tool-loop steps or count
    // earlier messages on another model/level as this effort's measurement.
    const recent=(parts||[]).findLast(part=>part.type==="step-finish");
    const count=(recent?.tokens??info.tokens)?.reasoning;
    // Some streaming providers normalize absent reasoning usage to zero.
    if(Number.isSafeInteger(count)&&count>0)last.set(JSON.stringify([info.modelID,effort]),count);
  }
  return last;
}
function button(label,glyph){
  const element=document.createElement("button");element.type="button";element.setAttribute("aria-label",label);element.title=label;
  if(glyph)element.append(icon(glyph));return element;
}
export function mountReasoningControl(modelLabel){
  const trigger=button("سطح تفکر مدل","spark");
  trigger.id="composer-reasoning-effort";trigger.className="composer-reasoning-chip";
  trigger.hidden=true;trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-expanded","false");
  const level=document.createElement("span");level.className="composer-effort-level";trigger.append(level);modelLabel.after(trigger);
  const preference=new Map();
  const picker=import("./farsify-reasoning.js").then(ui=>{void ui.prepareReasoningPicker().catch(()=>{});return ui;}).catch(()=>null);
  let selected="",choices=[],busy=false,popup=null,model,pricing,scope,usageScope;
  let observed=new Map();
  const money=value=>pricing?.mode==="subscription"?creditAmount(value):value>0&&value<.000001?"کمتر از 0.000001 تومان":unitFormat.format(value)+" تومان";
  function paint(){
    const current=preference.get(selected),text=choices.includes(current)?effortLabels[current]:modelDefault;
    level.textContent=choices.includes(current)?text:"تفکر";
    trigger.dataset.effortCustom=String(choices.includes(current));
    trigger.title="سطح تفکر: "+text;
    trigger.setAttribute("aria-label",trigger.title);
    trigger.disabled=busy;
  }
  trigger.onclick=()=>{
    if(trigger.hidden||busy||popup?.open)return;
    const owner=selected;
    const dialog=document.createElement("dialog");dialog.className="composer-effort-dialog";popup=dialog;
    const header=document.createElement("header"),title=document.createElement("h2"),exit=button("بستن سطح تفکر","close");
    title.textContent="سطح تفکر";exit.onclick=()=>dialog.close();header.append(title,exit);dialog.append(header);
    const modelName=document.createElement("bdi");modelName.className="composer-effort-model";
    modelName.textContent=model?.name||owner;
    dialog.append(modelName);
    const options=document.createElement("div");options.className="composer-effort-options";
    const entries=[];
    const chosen=choices.includes(preference.get(owner))?preference.get(owner):"";
    for(const value of ["",...choices]){
      const text=effortLabels[value]||modelDefault,option=button(text);
      option.textContent=text;
      option.dataset.effortValue=value;option.setAttribute("aria-pressed",String(value===chosen));
      const meta=document.createElement("span");meta.className="composer-effort-option-meta";
      const tokens=scope===usageScope?observed.get(JSON.stringify([owner,value])):undefined;
      if(tokens){
        const spent=reasoningCost(model,pricing,tokens),count=document.createElement("bdi");
        count.className="composer-effort-observed";count.textContent=spent===null?unitFormat.format(tokens)+" توکن":money(spent);
        count.title="آخرین فراخوان ثبت‌شده: "+unitFormat.format(tokens)+" توکن تفکر؛ برآورد با تعرفه فعلی.";
        option.setAttribute("aria-description",count.title+" "+count.textContent);
        meta.append(count);
      }
      if(value===chosen){meta.append(icon("check"));option.autofocus=true;}
      option.append(meta);
      option.onclick=()=>{
        if(selected===owner&&!busy&&(value===""||choices.includes(value))){
          preference.set(owner,value);paint();
        }
        dialog.close();
      };
      options.append(option);
      entries.push({key:value,text,sample:meta.querySelector(".composer-effort-observed")?.textContent,choose:()=>option.click()});
    }
    options.addEventListener("keydown",event=>{
      if(!["ArrowUp","ArrowDown","Home","End"].includes(event.key))return;
      event.preventDefault();
      const all=[...options.children],i=all.indexOf(document.activeElement);
      all[event.key==="Home"?0:event.key==="End"?all.length-1:(i+(event.key==="ArrowUp"?-1:1)+all.length)%all.length]?.focus();
    });
    dialog.append(options);
    const cost=document.createElement("p");cost.className="composer-effort-cost";cost.dataset.effortCost="";
    const rate=reasoningCost(model,pricing,1_000);
    const secondary=document.createElement("span");
    if(rate===null)cost.append("تعرفهٔ تفکر برای این مدل در دسترس نیست.");
    else {
      const rateText=document.createElement("bdi");rateText.textContent=money(rate);
      cost.append("هر 1,000 توکن تفکر بیشتر ≈ ",rateText);
    }
    const recorded=Boolean(options.querySelector(".composer-effort-observed"));
    secondary.textContent=(recorded?"کنار هر سطح: برآورد آخرین فراخوان آن سطح. ":"")+
      "تعداد توکن‌های تفکر به سطح و خودِ کار بستگی داره.";
    cost.append(secondary);
    dialog.append(cost);
    dialog.addEventListener("close",()=>{if(popup===dialog)popup=null;dialog.remove();trigger.setAttribute("aria-expanded","false");if(!trigger.hidden&&!trigger.disabled)trigger.focus({preventScroll:true});},{once:true});
    const place=()=>{
      const anchor=trigger.getBoundingClientRect(),box=dialog.getBoundingClientRect(),gap=8;
      const vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;
      const x=Math.max(gap,Math.min(vw-box.width-gap,anchor.left+(anchor.width-box.width)/2));
      const y=anchor.top>=box.height+2*gap?anchor.top-box.height-gap:anchor.bottom+gap;
      dialog.style.left=x+"px";
      dialog.style.top=Math.max(gap,Math.min(vh-box.height-gap,y))+"px";
    };
    dialog.addEventListener("click",event=>{
      if(event.target!==dialog)return;
      const {left,right,top,bottom}=dialog.getBoundingClientRect();
      if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)dialog.close();
    });
    dialog.addEventListener("close",()=>window.removeEventListener("resize",place),{once:true});
    document.body.append(dialog);labelDialog(dialog);dialog.showModal();place();window.addEventListener("resize",place);
    const observer=new ResizeObserver(place);observer.observe(dialog);
    dialog.addEventListener("close",()=>observer.disconnect(),{once:true});
    void picker.then(ui=>ui?.mountReasoningPicker(dialog,options,entries,chosen,title.textContent)).catch(()=>{});
    trigger.setAttribute("aria-expanded","true");
  };
  function observe(messages,messageScope){observed=reasoningSamples(messages);usageScope=messageScope;}
  function render(active,settings){
    const previous=JSON.stringify([selected,choices,busy,scope,pricing?.mode]);
    model=active;pricing=settings.pricing;scope=settings.scope;
    selected=model?.id||"";busy=settings.busy;
    choices=settings.enabled?normalized(model):[];
    if(popup?.open&&previous!==JSON.stringify([selected,choices,busy,scope,pricing?.mode]))popup.close();
    trigger.hidden=!selected||choices.length===0;paint();
  }
  function payload(model,{enabled,includeExecution=false}){
    const value=preference.get(model?.id);
    if(!enabled||!normalized(model).includes(value))return {};
    return {reasoningEffort:value,...(includeExecution?{executionReasoningEffort:value}:{})};
  }
  function choose(candidate,effort){if(!busy&&candidate?.id===selected&&choices.includes(effort)){preference.set(selected,effort);paint();}}
  return {render,payload,observe,choose,reset(){popup?.close();observed.clear();usageScope=undefined;preference.clear();selected="";choices=[];trigger.hidden=true;paint();}};
}
