import {specialtyMark} from "./specialty-controls.js";

const fmt = new Intl.NumberFormat("fa-IR-u-nu-latn", {maximumFractionDigits: 2});
const n = value => Number.isFinite(value) ? fmt.format(value) : "—";
const pct = value => Number.isFinite(value) ? n(value * 100) + "٪" : "—";
const ms = value => Number.isFinite(value) ? n(value) + " میلی‌ثانیه" : "—";
const states = {queued:"در صف", running:"در حال اجرا",completed:"پایان‌یافته",cancelled:"لغوشده",failed:"ناموفق",interrupted:"وقفه‌خورده"};
const decisions = {inconclusive:"شواهد ناکافی",reject:"رد شد",rejected:"رد شد",recommend:"پیشنهاد برای بررسی",eligible:"آمادهٔ بررسی",retest:"نیاز به آزمون مجدد"};
const reviewNames={"context-retrieval":"انتخاب زمینهٔ مرتبط","request-scheduling":"فاصله‌گذاری درخواست‌ها","independent-verification":"بازبینی مستقل"};
const suggestions = {CACHE_MISS:"بررسی کش", TIMEOUT:"بررسی زمان اجرا", TEST_FAILURE:"بررسی تست‌ها", CONTEXT_LOSS:"بررسی زمینه", ModelRouting:"مسیریابی مدل"};
const active = s => s === "queued" || s === "running";
const el = (tag,text,cls) => {const node=document.createElement(tag); if (text!=null) node.textContent=text; if (cls) node.className=cls; return node;};
const hint = text => el("p",text,"pa-context-helper");
const action = (label,run) => {const b=el("button",label,"pa-context-action");b.type="button";b.onclick=run;return b;};
function metrics(title, metrics) {
  const panel=el("section",null,"aura-evo-card"), dl=el("dl",null,"aura-kv");
  for (const [label,value] of [
    ["موفقیت تأییدشده",pct(metrics?.successRate)],
    ["زمان میانه",ms(metrics?.p50Ms)],
    ["زمان صدک 95",ms(metrics?.p95Ms)],
    ["حجم زمینهٔ انتخابی",Number.isFinite(metrics?.outputBytes)?n(metrics.outputBytes)+" بایت":"—"]
  ]) dl.append(el("dt",label),el("dd",value));
  panel.append(el("h3",title),dl);
  return panel;
}
function when(value) {
  if(value==null) return "—";
  const date=new Date(value);
  return Number.isNaN(date.valueOf())?"—":new Intl.DateTimeFormat("fa-IR-u-nu-latn",{dateStyle:"short",timeStyle:"short"}).format(date);
}
export function mountAuraEvolution({api,valid,selection=()=>({})}) {
  const panel=el("details",null,"aura-suggest aura-evo");
  const heading=el("summary","آزمایشگاه AURA Evolution");
  const content=el("div",null,"aura-evo-body");
  const toolbar=el("div",null,"aura-evo-actions");
  const state=el("p",null,"pa-context-helper");state.setAttribute("role","status");
  const view=el("div",null,"aura-evo-body");
  let mark=0, busy=false, timer, confirmation, selectedRun=null;
  const alive=()=>valid()&&panel.open&&panel.isConnected;
  const stop=()=>{clearTimeout(timer);timer=null;};
  const reload=action("به‌روزرسانی",()=>void load());
  const start=action("آزمون محلی",()=>ask());
  start.hidden=true;
  const announce=text=>{state.textContent=text;};
  toolbar.append(start,reload);
  content.append(hint("این آزمون محلی است. مدل فراخوانی نمی‌شود، کردیت مصرف نمی‌کند و سیاست فعال را تغییر نمی‌دهد."), toolbar,state,view);
  panel.append(heading,content);
  function closeConfirm() {confirmation?.remove();confirmation=null;}
  function ask(){
    if(!alive()||busy||confirmation) return;
    confirmation=el("div",null,"aura-evo-confirm");
    const agree=action("تأیید اجرای محلی",()=>{closeConfirm();void change("start",{confirm:true});});
    const dismiss=action("انصراف",()=>{closeConfirm();start.focus();});
    confirmation.append(hint("نتیجهٔ این آزمون، عملکرد مدل واقعی یا آمادگی انتشار را ثابت نمی‌کند."),agree,dismiss);
    toolbar.after(confirmation);agree.focus();
  }
  async function change(kind,body) {
    if(!alive()||busy) return;
    mark++;busy=true;stop();start.disabled=true;reload.disabled=true;
    announce(kind==="start"?"در حال ثبت اجرای آزمایش…":"در حال لغو آزمایش…");
    try {
      const result=await api("aura/evolution/"+kind,"POST",body);
      if(!alive())return;
      selectedRun=result?.id??body.id??selectedRun;
      announce(kind==="start"?"آزمون ثبت شد.":"درخواست لغو ثبت شد.");
    } catch (error) {
      if(alive()&&!error.stale)announce("درخواست انجام نشد. وضعیت آزمایش را بررسی کن.");
    } finally {
      busy=false;reload.disabled=false;
      if(alive())void load(false);
    }
  }
  function modelReview(panel){
    const block=el("div",null,"aura-evo-review"),note=hint("");
    note.setAttribute("role","status");
    const trigger=action("برآورد بازبینی با مدل",async()=>{
      if(!alive()||trigger.disabled)return;
      trigger.disabled=true;note.textContent="";
      block.querySelector(".aura-evo-confirm")?.remove();
      try{
        const quote=await api("aura/evolution/review-quote","POST",{model:selection().model?.id});
        if(!alive()||!block.isConnected)return;
        const unit=quote.unit==="credits"?" کردیت":" تومان",estimate=Number.isFinite(quote.amount)?
          new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:6}).format(quote.amount)+unit:"—";
        const box=el("div",null,"aura-evo-confirm");
        const confirm=action("تأیید و ارسال به مدل",async()=>{
          if(!alive()||confirm.disabled)return;
          confirm.disabled=true;cancel.disabled=true;trigger.disabled=true;
          note.textContent="مدل در حال بازبینی پیشنهادهاست…";
          try{
            const value=await api("aura/evolution/review","POST",{quoteId:quote.id,confirm:true});
            if(!alive()||!block.isConnected)return;
            box.remove();
            const name=reviewNames[value.review?.recommendedId];
            note.textContent=name?"پیشنهاد مدل برای آزمون بعدی: "+name+". هیچ تغییری اعمال نشد.":"مدل پیشنهاد قابل‌استفاده نداد. در صورت ارسال درخواست ممکن است هزینه ثبت شده باشد.";
          }catch(error){if(alive()&&block.isConnected&&!error.stale){box.remove();note.textContent=error.message||"بازبینی انجام نشد.";}}
          finally{trigger.disabled=false;}
        });
        const cancel=action("انصراف",()=>{box.remove();trigger.focus();});
        box.append(hint("برآورد یک فراخوان: "+estimate+". فقط نوع و تعداد رخدادها ارسال می‌شود. هیچ تغییر خودکاری انجام نمی‌شود."),confirm,cancel);
        block.append(box);confirm.focus();
      }catch(error){if(alive()&&block.isConnected&&!error.stale)note.textContent=error.message||"برآورد ممکن نشد.";}
      finally{trigger.disabled=false;}
    });
    block.append(trigger,note);panel.append(block);
  }
  function draw(data) {
    view.replaceChildren();
    if(data?.enabled!==true) {
      start.hidden=true;
      view.append(hint("آزمایشگاه در این محیط فعال نیست."));
      return false;
    }
    const runs=Array.isArray(data.runs)?data.runs:[];
    const current=runs.find(x=>x.id===selectedRun)||runs[0];
    const running=runs.find(x=>active(x.status));
    start.hidden=false;start.disabled=busy||Boolean(running)||!data.dataset;
    const dataset=el("section",null,"aura-evo-card");
    dataset.append(el("h3",data.dataset?.id==="context-relevance-fixtures"?"گزینش زمینهٔ مرتبط":data.dataset?.title||"دادهٔ آزمون"),hint(n(data.dataset?.tasks)+" سناریو · نسخهٔ "+(data.dataset?.version??"—")));
    view.append(dataset);
    if(!current) view.append(hint("هنوز آزمونی اجرا نشده."));
    else {
      const latest=el("section",null,"aura-evo-card");
      const top=el("div",null,"aura-evo-title");
      const title=el("h3","نتیجهٔ مقایسه");
      const badge=el("span",states[current.status]||"نامشخص","aura-evo-badge");
      badge.classList.add("pa-specialty-badge");
      badge.prepend(specialtyMark(current.status==="completed"?"done":current.status==="failed"?"failed":
        current.status==="running"?"running":current.status==="cancelled"?"cancelled":"pending"));
      top.append(title,badge);latest.append(top,hint(when(current.at)));
      if(running) {
        const cancel=action("لغو آزمون",()=>void change("cancel",{id:running.id}));cancel.disabled=busy;latest.append(cancel);
      }
      const result=current.result;
      if(result) {
        latest.append(hint(n(result.pairs)+" جفت آزمون · اوج هم‌زمانی "+n(result.peakWorkers)+" اجرا"));
        const columns=el("div",null,"aura-evo-columns");
        columns.append(metrics("روش مرجع آزمایشگاه",result.baseline),metrics("روش آزمایشی",result.candidate));
        latest.append(columns);
        const decision=decisions[String(result.decision).toLowerCase()];
        if(decision) latest.append(el("strong",decision));
        const reason={"fixture-only-not-production-evidence":"این نتیجه فقط برای داده‌های آزمایشی است و مجوز انتشار نیست.","fixture-regression":"روش آزمایشی دست‌کم یک سناریو را که روش مرجع پاس کرده بود، رد کرد.","lab-timeout":"زمان اجرای آزمون به پایان رسید.","cancelled":"آزمون لغو شد."}[result.reason];
        if(reason) latest.append(hint(reason));
        if(result.ciMs) latest.append(hint("بازهٔ عدم‌قطعیت اختلاف زمان (آزمایشی): "+ms(result.ciMs.low)+" تا "+ms(result.ciMs.high)));
      }
      view.append(latest);
    }
    if(runs.length>1){
      const history=el("details",null,"aura-evo-card aura-evo-secondary");
      history.append(el("summary","تاریخچهٔ اجرا"));
      for(const row of runs.slice(0,8)) {
        const select=action((states[row.status]||"نامشخص")+" · "+when(row.at),()=>{selectedRun=row.id;draw(data);});
        select.setAttribute("aria-pressed",String(row.id===current?.id));history.append(select);
      }
      view.append(history);
    }
    if(data.traces?.length) {
      const traces=el("details",null,"aura-evo-card aura-evo-secondary");
      traces.append(el("summary","ردیابی اجراهای این پروژه"));
      for(const trace of data.traces.slice(0,6)){
        const line=el("div",null,"aura-evo-evidence");
        line.append(hint((states[trace.status]||"ثبت شد")+" · ورودی "+n(trace.inputTokens)+" / خروجی "+n(trace.outputTokens)+" توکن · "+when(trace.at)));
        if(Number.isFinite(trace.cost?.observedBilledToman))line.append(hint("مبلغ رسیدهای دیده‌شده: "+n(trace.cost.observedBilledToman)+" تومان؛ هزینهٔ کل تأیید نشده."));
        if(trace.failure){const kind={MODEL_FAILURE:"پاسخ مدل ناتمام شد",RATE_LIMIT:"محدودیت نرخ درخواست",NETWORK_FAILURE:"اختلال اتصال",TOOL_FAILURE:"خطای ابزار",PERMISSION_FAILURE:"خطای دسترسی",CONTEXT_OR_OUTPUT_LIMIT:"خطای ظرفیت زمینه یا خروجی",BUDGET_EXHAUSTION:"سقف مصرف",EXECUTION_INTERRUPTED:"وقفه در اجرا",VERIFICATION_FAILURE:"راستی‌آزمایی ناموفق",UNKNOWN_FAILURE:"علت نامشخص"}[trace.failure.category];if(kind)line.append(hint(kind));}
        traces.append(line);
      }
      view.append(traces);
    }
    if(data.suggestions?.length||data.policies?.length) {
      const more=el("details",null,"aura-evo-card aura-evo-secondary");
      more.append(el("summary","پیشنهادها و سیاست‌ها"));
      for(const proposal of (data.suggestions||[]).slice(0,6)){
        const explanation={"context-retrieval":"آزمون انتخاب زمینهٔ مرتبط؛ بررسی شود جزئیات لازم برای پاسخ از دست نرود.","request-scheduling":"آزمون فاصله‌گذاری درخواست‌ها؛ بررسی شود انتظار کاربر بیش از حد نشود.","independent-verification":"آزمون بازبینی مستقل؛ بررسی شود خطاهای بیشتری با هزینهٔ قابل‌قبول پیدا شود."}[proposal.id];
        more.append(el("strong",suggestions[proposal.category]||"پیشنهاد آزمون"),hint(explanation||"برای این فرضیه هنوز نتیجه‌ای ثبت نشده است."),hint(n(proposal.evidenceCount)+" رخداد مشابه؛ علت هنوز تأیید نشده."));
      }
      if(data.policies?.length) more.append(hint(n(data.policies.length)+" سیاست ثبت شده؛ انتخاب یا انتشار خودکار انجام نمی‌شود."));
      if(data.review?.recommendedId&&reviewNames[data.review.recommendedId])more.append(hint("آخرین پیشنهاد مدل: "+reviewNames[data.review.recommendedId]+" · "+when(data.review.at)));
      if(data.suggestions?.length&&selection().model?.id)modelReview(more);
      view.append(more);
    }
    return Boolean(running);
  }
  async function load(show=true) {
    if(!alive()||busy)return;
    const request=++mark;stop();reload.disabled=true;
    if(show)announce("در حال دریافت دادهٔ آزمایشگاه…");
    try {
      const data=await api("aura/evolution");
      if(!alive()||request!==mark)return;
      const reschedule=draw(data);
      announce("");
      if(reschedule)timer=setTimeout(()=>void load(false),1500);
    } catch(error) {
      if(alive()&&request===mark&&!error.stale)announce("خواندن وضعیت آزمایشگاه ممکن نشد.");
    } finally {if(request===mark)reload.disabled=false;}
  }
  panel.addEventListener("toggle",()=>{
    if(alive())void load();
    else {mark++;stop();closeConfirm();}
  });
  return panel;
}
