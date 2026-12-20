const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:0});
const stamp=new Intl.DateTimeFormat("fa-IR-u-nu-latn",{dateStyle:"short",timeStyle:"medium"});
const n=x=>Number.isFinite(x)?fmt.format(x):"—";
const time=x=>{const d=new Date(x??NaN);return Number.isFinite(d.valueOf())?stamp.format(d):"—";};
const el=(tag,text,classes)=>{const a=document.createElement(tag);if(text!=null)a.textContent=text;if(classes)a.className=classes;return a;};
const button=text=>{const b=el("button",text,"pa-context-action");b.type="button";return b;};
const rowValue=(value,unit="")=>Number.isFinite(value)?n(value)+unit:"—";
import {specialtyMark} from "./specialty-controls.js";
function pair(list,label,value){
  const valueEl=el("dd"),bdi=el("bdi",String(value??"—"));
  valueEl.append(bdi);list.append(el("dt",label),valueEl);
}
const fault=entry=>entry.httpStatus>=400||entry.outcome==="transport-error"||entry.outcome==="stream-error";
const streamLabel=Object.freeze({
  complete:"پایان پاسخ ثبت شد","done-only":"پایان انتقال؛ نتیجهٔ مدل مشخص نیست","finish-only":"مدل پایان را گزارش کرد؛ نشانگر نهایی نیامد",
  "in-band-error":"سرویس داخل جریان خطا گزارش کرد","socket-closed":"جریان ارتباطی بسته شد",incomplete:"خروجی نیمه‌کاره",
  "invalid-tool-input":"ساختار ورودی ابزار نامعتبر بود","framing-incomplete":"پایان در میانهٔ داده","missing-terminal":"پایان پاسخ گزارش نشد"
});
function comparison(rows){
  const failed=rows.findIndex(fault);
  if(failed<0)return null;
  const entry=rows[failed];
  const prior=rows.slice(failed+1).find(x=>x.model&&x.model===entry.model&&x.transport===entry.transport&&x.httpStatus>=200&&x.httpStatus<300&&!fault(x));
  if(!prior||prior.shape?.parsed!==true||entry.shape?.parsed!==true)return null;
  const fields=[["tool","پیام‌های ابزار"],["toolCalls","فراخوانی ابزار"],["bytes","حجم درخواست (بایت)"],["assistantReasoningContent","پیام‌های دارای reasoning_content"]];
  const changes=fields.filter(([k])=>Number.isFinite(prior.shape[k])&&Number.isFinite(entry.shape[k])&&prior.shape[k]!==entry.shape[k]);
  if(!changes.length)return null;
  const box=el("section",null,"pc-diag-comparison"),list=el("dl",null,"aura-kv");
  box.append(el("strong","تفاوت با درخواست قبلی همین مدل"),el("p","درخواست قبلی با این درخواست فرق داشت. این تفاوت‌ها به‌تنهایی علت خطا را ثابت نمی‌کنند.","pa-context-helper"));
  for(const [key,label] of changes)pair(list,label,n(prior.shape[key])+" → "+n(entry.shape[key]));
  box.append(list);return box;
}
function row(entry,icon,open=false){
  const card=el("details",null,"pc-diag-card");card.open=open;
  const heading=el("summary"),code=el("bdi",Number.isFinite(entry.httpStatus)?"HTTP "+entry.httpStatus:"بدون وضعیت HTTP","pc-diag-code");
  code.dir="ltr";
  const failed=fault(entry),accepted=entry.httpStatus>=200&&entry.httpStatus<300&&!failed;
  heading.append(specialtyMark(failed?"failed":accepted?"done":"pending"),
    el("strong",entry.streamEnd&&failed?"پاسخ جریان کامل نشد":entry.httpStatus>=400?"درخواست رد شد":accepted?"پاسخ سرویس":"نتیجهٔ اتصال نامشخص"),code,
    el("small",entry.phase==="qa-review"?"بازبینی تصویری QA":entry.phase==="plan"?"برنامه‌ریزی":entry.phase==="build"?"اجرا":""),icon("chevron"));
  const body=el("div",null,"pc-diag-details"),data=el("dl",null,"aura-kv");
  pair(data,"زمان",time(entry.at));
  if(Number.isFinite(entry.at))pair(data,"زمان UTC",new Date(entry.at).toISOString());
  if(Number.isFinite(entry.serverAt))pair(data,"زمان سرور UTC",new Date(entry.serverAt).toISOString());
  if(entry.requestId)pair(data,"شناسهٔ رهگیری پاستا",entry.requestId);
  if(entry.diagnosticId)pair(data,"شناسهٔ عیب‌یابی پاستا",entry.diagnosticId);
  if(Number.isFinite(entry.retryAfterSeconds))pair(data,"زمان پیشنهادی انتظار",rowValue(entry.retryAfterSeconds," ثانیه"));
  pair(data,"مدل",entry.model);
  pair(data,"نوع درخواست",entry.transport==="responses"?"Responses":entry.transport==="chat"?"Chat Completions":"—");
  pair(data,"زمان دریافت پاسخ",rowValue(entry.elapsedMs," میلی‌ثانیه"));
  if(Number.isFinite(entry.headersMs))pair(data,"زمان تا دریافت هدر",rowValue(entry.headersMs," میلی‌ثانیه"));
  if(entry.streamEnd&&Object.hasOwn(streamLabel,entry.streamEnd)){
    pair(data,"وضعیت جریان",streamLabel[entry.streamEnd]);
    if(entry.streamFinish==="length")pair(data,"پایان گزارش‌شده توسط مدل","سقف خروجی");
    if(entry.streamUnclosedToolArguments>0)pair(data,"ورودی ابزار با ساختار باز",n(entry.streamUnclosedToolArguments));
    if(entry.streamMalformedToolArguments>0)pair(data,"ورودی نامعتبر ابزار",n(entry.streamMalformedToolArguments));
    if(entry.streamUncheckedToolArguments>0)pair(data,"ورودی بدون بررسی کامل",n(entry.streamUncheckedToolArguments));
    if(entry.streamLargestToolArgumentBytes>0)pair(data,"بزرگ‌ترین ورودی ابزار",rowValue(entry.streamLargestToolArgumentBytes," بایت"));
    if(failed)pair(data,"پرداخت","از وضعیت جریان قابل تشخیص نیست");
  }
  if(Object.hasOwn(entry,"streamVisibleTextSeen"))pair(data,"متن نهایی در پاسخ سرویس",entry.streamVisibleTextSeen?"دریافت شد":"دریافت نشد");
  if(Number.isSafeInteger(entry.streamReasoningBytes))pair(data,"حجم بخش تفکر",String(entry.streamReasoningBytes)+" B");
  if(entry.failureCode)pair(data,"کد ثبت‌شده",entry.failureCode);
  if(entry.httpStatus>=400)pair(data,"پارامتر اعلام‌شده",entry.failureParam||"سرویس مشخص نکرد");
  if(failed)pair(data,"شناسهٔ پیگیری پاستا",entry.receipt?"همراه پاسخ بود":"در پاسخ نبود");
  body.append(data);card.append(heading,body);
  if(entry.shape?.parsed===true||entry.shape?.bytes!=null){
    const more=el("details",null,"aura-suggest"),shape=el("dl",null,"aura-kv");
    more.append(el("summary","ساختار فنی درخواست"));
    for(const [label,value] of [
      ["تعداد پیام‌ها",entry.shape.messages],["تعداد پیام‌های ابزار",entry.shape.tool],
      ["تعداد فراخوانی ابزار در گفتگو",entry.shape.toolCalls],["تعداد ابزارهای معرفی‌شده",entry.shape.tools],
      ["حجم درخواست (بایت)",entry.shape.bytes],["حجم نتایج ابزار (بایت)",entry.shape.toolResultBytes],
      ["پیام‌های دارای reasoning_content",entry.shape.assistantReasoningContent],
      ["بخش‌های ورودی تصویر",entry.shape.imageInputParts],["بخش‌های ورودی فایل",entry.shape.fileInputParts]
    ])pair(shape,label,n(value));
    const counts=[
      ["آخرین گروه فراخوانی ابزار",entry.shape.latestToolBatch],
      ["بزرگ‌ترین خروجی ابزار (بایت)",entry.shape.maxToolResultBytes],
      ["فراخوانی بی‌پاسخ",entry.shape.unmatchedToolCalls],
      ["پاسخ بی‌فراخوانی",entry.shape.orphanToolResults],
      ["شناسهٔ تکراری فراخوانی یا پاسخ",[entry.shape.duplicateToolCallIds,entry.shape.duplicateToolResultIds].every(Number.isFinite)?entry.shape.duplicateToolCallIds+entry.shape.duplicateToolResultIds:undefined],
      ["فراخوانی یا پاسخ بدون شناسه",[entry.shape.missingToolCallIds,entry.shape.missingToolResultIds].every(Number.isFinite)?entry.shape.missingToolCallIds+entry.shape.missingToolResultIds:undefined],
      ["آرگومان غیرقابل‌خواندن",entry.shape.unparseableToolArguments],
    ];
    if(entry.model==="z-ai/glm-5.3-flash")counts.push(
      ["گروه ابزار بدون بلوک تفکر",entry.shape.toolAssistantMissingReasoning],
      ["گروه ابزار با بلوک تفکر خالی",entry.shape.toolAssistantEmptyReasoning]
    );
    for(const [label,value] of counts)if(Number.isFinite(value))pair(shape,label,n(value));
    for(const [label,value] of [
      ["سقف خروجی (توکن)",entry.shape.maxCompletionTokensValue??entry.shape.maxOutputTokensValue??entry.shape.maxTokensValue],
      ["تعریف تکراری ابزار",entry.shape.duplicateToolDefinitions],
      ["نام نامعتبر در تعریف ابزار",entry.shape.invalidToolDefinitionNames],
      ["فراخوانی ابزار بدون تعریف",entry.shape.undeclaredToolCalls],
      ["آرگومان غیرشیء",entry.shape.nonObjectToolArguments],
      ["آخرین متن استدلال (بایت)",entry.shape.latestReasoningBytes]
    ])if(Number.isFinite(value))pair(shape,label,n(value));
    const kinds={missing:"ارسال نشده",null:"null",empty:"رشتهٔ خالی",text:"متن",parts:"چندبخشی",other:"نوع دیگر"};
    if(entry.shape.lastToolAssistantContent)pair(shape,"نوع متن پیام فراخوانی",kinds[entry.shape.lastToolAssistantContent]);
    if(entry.shape.lastToolResultContent)pair(shape,"نوع متن نتیجهٔ ابزار",kinds[entry.shape.lastToolResultContent]);
    if(entry.shape.latestBuiltinTools?.length)pair(shape,"آخرین ابزارهای داخلی",entry.shape.latestBuiltinTools.join(", "));
    if(entry.shape.reasoningEffort)pair(shape,"سطح تفکر",entry.shape.reasoningEffort);
    const guard={"off":"غیرفعال","scope-mismatch":"دامنهٔ مدل تأیید نشد","unchanged":"فعال؛ بدون تغییر","applied":"روی خروجی قدیمی ابزار اعمال شد"}[entry.shape.historyGuard];
    if(guard)pair(shape,"کاهش آزمایشی خروجی‌های قدیمی ابزار",guard);
    if(Number.isFinite(entry.shape.originalBytes)&&entry.shape.trimmedToolResults>0){
      pair(shape,"حجم اولیهٔ درخواست",rowValue(entry.shape.originalBytes," بایت"));
      pair(shape,"خروجی قدیمیِ خلاصه‌شده",n(entry.shape.trimmedToolResults));
    }
    more.append(shape);body.append(more);
  }
  return card;
}
export function mountProviderDiagnostics({api,icon,selection}){
  const dialog=el("dialog",null,"pa-context-dialog aura-dialog pc-provider-report");
  dialog.dir="rtl";dialog.setAttribute("aria-labelledby","provider-diagnostic-title");
  const header=el("header",null,"pa-context-head"),title=el("h2","گزارش درخواست‌های مدل"),close=el("button",null,"pa-context-close");
  title.id="provider-diagnostic-title";close.type="button";close.setAttribute("aria-label","بستن");
  close.append(icon("close"));close.onclick=()=>dialog.close();header.append(title,close);
  const body=el("div",null,"pa-context-body"),records=el("div",null,"pc-diag-records"),status=el("p",null,"pa-context-helper");
  status.setAttribute("role","status");const retry=button("به‌روزرسانی"),all=button("همه"),failed=button("فقط خطاها"),toolbar=el("div",null,"pc-diag-toolbar");const filters=el("nav");filters.setAttribute("aria-label","فیلتر گزارش‌ها");
  all.dataset.settingsSource="all";failed.dataset.settingsSource="failed";
  const support=button("دانلود گزارش پشتیبانی");support.classList.add("pc-diag-support");
  const structure=button("دانلود ساختار درخواست (.txt)");structure.classList.add("pc-diag-support");
  support.disabled=true;structure.disabled=true;
  filters.append(all,failed);toolbar.append(filters,retry,support,structure);
  body.append(el("p","گزارش محلی فقط وضعیت، زمان و ساختار درخواست را نگه می‌دارد. متن چت، محتوای فایل‌ها، خروجی ابزار، کلید و توکن ذخیره نمی‌شوند.","pa-context-helper"),toolbar,status,records);
  dialog.append(header,body);document.body.append(dialog);
  let frame=0,focus=null,rows=[],onlyErrors=false,tabs,loadingTabs,exporting=false;
  const choose=id=>{onlyErrors=id==="failed";render();};
  function enhanceFilters(){
    if(tabs||loadingTabs)return;
    loadingTabs=import("./farsify-model-tabs.js").then(({mountSettingsTabs})=>
      mountSettingsTabs(filters,()=>onlyErrors?"failed":"all",choose))
      .then(instance=>{tabs=instance;tabs?.update();}).catch(()=>{}).finally(()=>{loadingTabs=null;});
  }
  const render=()=>{
    all.setAttribute("aria-pressed",String(!onlyErrors));failed.setAttribute("aria-pressed",String(onlyErrors));
    tabs?.update();
    records.replaceChildren();let visible=onlyErrors?rows.filter(fault):rows;
    if(!visible.length){if(rows.length)records.append(el("p","خطایی در گزارش فعلی نیست.","pa-context-helper"));return;}
    const diff=selection().id?comparison(rows):null;if(diff)records.append(diff);
    records.append(el("h3",onlyErrors?"درخواست‌های دارای خطا":"درخواست‌های اخیر","pc-diag-history-heading"));
    const firstError=visible.findIndex(fault);
    records.append(...visible.slice(0,50).map((record,index)=>row(record,icon,index===firstError)));
  };
  all.onclick=()=>choose("all");failed.onclick=()=>choose("failed");
  dialog.addEventListener("close",()=>{if(dialog.open)return;frame++;records.replaceChildren();focus?.focus({preventScroll:true});});
  async function load(){
    const mark=++frame,selected=selection(),live=()=>dialog.open&&mark===frame&&selection().scope===selected.scope&&selection().id===selected.id;
    retry.disabled=true;support.disabled=true;structure.disabled=true;all.disabled=true;failed.disabled=true;rows=[];tabs?.update();status.textContent="در حال خواندن گزارش محلی…";records.replaceChildren();
    try{
      const data=await api("diagnostics/provider"+(selected.id?"?id="+encodeURIComponent(selected.id):""));
      if(!live())return;
      rows=Array.isArray(data.rows)?data.rows:[];
      status.textContent=rows.length?"آخرین درخواست‌های ثبت‌شده · نگهداری تا "+n(data.retentionHours)+" ساعت":
        "هنوز بعد از فعال‌شدن گزارش، درخواستی برای این گفتگو ثبت نشده. خطاهای قبلی جزئیات فنی قابل بازیابی ندارند.";
      render();
    }catch(error){if(live()&&!error.stale)status.textContent=error.message||"گزارش خوانده نشد.";}
    finally{if(mark===frame){retry.disabled=false;support.disabled=exporting||!rows.length;structure.disabled=exporting||!rows.length;all.disabled=false;failed.disabled=false;tabs?.update();}}
  }
  support.onclick=async()=>{
    if(exporting||!rows.length)return;
    const selected=selection(),mark=frame;
    const live=()=>dialog.open&&mark===frame&&selection().scope===selected.scope&&selection().id===selected.id;
    exporting=true;support.disabled=true;
    try{
      const data=await api("diagnostics/provider?format=support"+(selected.id?"&id="+encodeURIComponent(selected.id):""));
      if(!live())return;
      if(data?.schema!=="paastacode.provider-support.v1"||!data.focus){status.textContent="گزارش هنوز داده‌ای برای دانلود ندارد.";return;}
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+"\n"],{type:"application/json"}));
      const link=el("a");link.href=url;link.download="PaastaCode-support-"+new Date().toISOString().slice(0,10)+".json";
      dialog.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
      status.textContent="گزارش JSON آماده شد. چیزی برای پشتیبانی ارسال نشده است.";
    }catch(error){if(live()&&!error.stale)status.textContent="گزارش دانلود نشد؛ دوباره امتحان کنید.";}
    finally{exporting=false;if(live())support.disabled=!rows.length;else if(dialog.open)support.disabled=retry.disabled||!rows.length;}
  };
  structure.onclick=async()=>{
    if(exporting||!rows.length)return;
    const selected=selection(),mark=frame;
    const live=()=>dialog.open&&mark===frame&&selection().scope===selected.scope&&selection().id===selected.id;
    exporting=true;structure.disabled=true;support.disabled=true;
    try{
      const data=await api("diagnostics/provider?format=structure"+(selected.id?"&id="+encodeURIComponent(selected.id):""));
      if(!live())return;
      if(typeof data?.text!=="string"||!data.text||data.text.length>100000){status.textContent="برای این درخواست قدیمی ساختار ثبت نشده؛ باید با نسخهٔ جدید در پروژهٔ آزمایشی تکرار شود.";return;}
      const url=URL.createObjectURL(new Blob([data.text+"\n"],{type:"text/plain;charset=utf-8"}));
      const link=el("a");link.href=url;link.download="PaastaCode-request-structure.txt";dialog.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
      status.textContent="فایل ساختار آماده شد؛ بدون متن، آرگومان‌، محتوای پیوست یا کلید API."; 
    }catch(error){if(live()&&!error.stale)status.textContent="ساختار درخواست دریافت نشد.";}finally{exporting=false;if(live())support.disabled=structure.disabled=!rows.length;}
  };
  retry.onclick=()=>void load();
  return {open(){
    if(!dialog.open){focus=document.activeElement;dialog.showModal();}
    enhanceFilters();void load();
  }};
}
