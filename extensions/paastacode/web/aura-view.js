
import {creditAmount} from "./credit-pricing.js";
import {money} from "./usage-ui.js";
import {mountAuraMemoryPanel} from "./aura-memory-view.js";
import {specialtyMark} from "./specialty-controls.js";

const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:2});
const n=v=>typeof v==="number"&&Number.isFinite(v)?fmt.format(v):"—";
const labels={FAST:"سریع",STANDARD:"معمولی",DEEP:"عمیق",CRITICAL:"حساس"};
const statuses={reserved:"ثبت اولیه",submitted:"ارسال شد",running:"در حال اجرا",completed:"پاسخ کامل شد",failed:"ناموفق",cancelled:"متوقف شد",interrupted:"ناتمام",uncertain:"نتیجهٔ ارسال نامشخص"};
const el=(tag,value,cls)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(value)a.textContent=value;return a;};
const button=(text,cls="pa-context-action")=>{const b=el("button",text,cls);b.type="button";return b;};
const hint=text=>el("p",text,"pa-context-helper");
function line(parent,label,value){parent.append(el("dt",label),el("dd",value));}
function detail(run){
  const row=el("section",null,"aura-run");
  const heading=el("div",null,"pa-context-stat-head");
  const stage=run.status==="completed"?"done":run.status==="failed"?"failed":run.status==="running"||run.status==="submitted"?"running":run.status==="cancelled"?"cancelled":"pending";
  const label=el("span",null,"pa-specialty-heading-label");
  label.append(specialtyMark(stage),el("strong",statuses[run.status]||"گزارش اجرا"));
  heading.append(label,el("span",labels[run.route]||""));
  row.append(heading);
  const model=el("bdi",run.model);model.dir="ltr";row.append(model);
  const u=run.usage,kv=el("dl",null,"aura-kv");
  if(u){
    line(kv,"توکن ورودی",n(u.inputTokens));
    line(kv,"توکن خروجی",n(u.outputTokens));
    if(u.cachedInputTokens!=null)line(kv,"بازیابی از کش",n(u.cachedInputTokens));
    if(u.reasoningTokens>0)line(kv,"توکن تفکر (جزء خروجی)",n(u.reasoningTokens));
    if(u.toolCalls>0)line(kv,"فراخوانی ابزار",n(u.toolCalls));
    if(u.compactions>0)line(kv,"خلاصه‌سازی",n(u.compactions));
    const estimate=u.estimatedCost==null?"نامشخص":u.currency==="credits"?creditAmount(u.estimatedCost):u.currency==="toman"?money(u.estimatedCost):"نامشخص";
    line(kv,"برآورد هزینه",estimate);
  }
  if(run.durationMs!=null)line(kv,"مدت اجرا",run.durationMs>0&&run.durationMs<10?"کمتر از 0.01 ثانیه":n(run.durationMs/1000)+" ثانیه");
  if(kv.children.length)row.append(kv);
  if(u&&u.billedCost==null)row.append(hint("مبلغ قطعی صورتحساب گزارش نشده."));
  if(["interrupted","uncertain","reserved"].includes(run.status))row.append(hint("پاستاکد این درخواست را خودکار تکرار نمی‌کند."));
  return row;
}
const outcomes={"verified":"نتیجه شواهد معتبر دارد","unverified-complete":"پاسخ کامل شد؛ نتیجه هنوز آزموده نشده",
  "verification-failed":"آزمون ناموفق بود","incomplete-tools":"اجرای ابزار کامل نشده","stale-response":"پاسخ به این اجرا تعلق ندارد",
  "active":"در حال اجرا","blocked":"منتظر اجازه","failed":"اجرا ناموفق بود","interrupted":"اجرا ناتمام ماند",
  "uncertain":"نتیجهٔ اجرا قطعی نیست","cancelled":"اجرا متوقف شد"};
const recoveryHelp={"inspect-usage":"سهمیه و روش مصرف را بررسی کن.","inspect-context":"فضای زمینه را با /context بررسی کن.",
  "review-model":"گزینه‌های مدل را دوباره بررسی کن.","review-access":"دسترسی مدل یا ابزار را بررسی کن.",
  "check-provider-status":"به‌دلیل محدودیت سرویس، کمی بعد وضعیت را بررسی کن.","check-connection":"اتصال به پاستا را بررسی کن.",
  "inspect-tool-result":"قبل از ادامه، خروجی ابزار و تغییر فایل‌ها را ببین.","inspect-workspace":"وضعیت فعلی فایل‌ها را پیش از ادامه بررسی کن.",
  "inspect-run-history":"قبل از ارسال دوباره، پیام‌ها و وضعیت اجرا را بررسی کن.","refresh-run-status":"گزارش را تازه کن.",
  "review-pending-approval":"درخواست اجازه در همان گفتگو منتظر پاسخ توست."};
export function mountAuraView({api,icon,selection,apply,useMemory,prepareTeam}){
  const dialog=el("dialog",null,"pa-context-dialog aura-dialog"),head=el("header",null,"pa-context-head");
  const title=el("h2","گزارش اجرا"),close=button("","pa-context-close"),body=el("div",null,"pa-context-body");
  title.id="aura-view-title";dialog.setAttribute("aria-labelledby",title.id);
  close.setAttribute("aria-label","بستن");close.append(icon("close"));close.onclick=()=>dialog.close();
  head.append(title,close);dialog.append(head,body);document.body.append(dialog);
  let frame=0,focus=null;
  dialog.addEventListener("close",()=>{if(dialog.open)return;frame++;focus?.focus({preventScroll:true});});
  function checkpointPanel(valid){
    const panel=el("details",null,"aura-suggest aura-files");
    panel.append(el("summary","نسخهٔ فایل‌ها"),hint("فقط فایل‌هایی که انتخاب می‌کنی ذخیره می‌شن. بازگردانی هر بار برای یک فایله؛ نسخهٔ فعلی هم قبلش ذخیره می‌شه."));
    const capture=el("form"),paths=el("textarea"),save=button("ساخت نقطه"),list=el("div",null,"aura-report"),status=hint("");
    status.setAttribute("role","status");paths.rows=2;paths.maxLength=6000;paths.placeholder="مسیر نسبی هر فایل در یک خط، مثل src/app.js";
    paths.dir="auto";paths.setAttribute("aria-label","مسیر فایل‌ها");save.type="submit";capture.append(paths,save);panel.append(capture,status,list);
    let at=0,busy=false;
    const say=message=>{status.textContent=message;};
    function alive(mark){return valid()&&mark===at;}
    async function read(){
      const mark=++at;list.replaceChildren(hint("در حال خواندن نسخه‌ها…"));
      try{
        const data=await api("aura/files");if(!alive(mark))return;
        list.replaceChildren();
        if(!data.items?.length){list.append(hint("هنوز نسخه‌ای از فایل‌ها ثبت نشده."));return;}
        for(const entry of data.items.slice(0,12)){
          const item=el("div",null,"aura-file-entry"),names=Array.isArray(entry.files)?entry.files.map(f=>f.path):[],namesNode=el("bdi",names.join("، "));
          const when=new Date(entry.createdAt),date=Number.isFinite(when.valueOf())?new Intl.DateTimeFormat("fa-IR-u-nu-latn",{dateStyle:"short",timeStyle:"short"}).format(when):"";
          const preview=button("بررسی نسخه"),identity=el("div");identity.append(el("small",date),namesNode);namesNode.dir="ltr";
          item.append(identity,preview);list.append(item);
          preview.onclick=async()=>{
            if(busy)return;
            busy=true;preview.disabled=true;say("در حال مقایسه با فایل‌های فعلی…");
            try{
              const check=await api("aura/files?id="+encodeURIComponent(entry.id));
              if(!alive(mark))return;
              const stack=el("div",null,"aura-report");
              const back=button("همهٔ نسخه‌ها");back.onclick=()=>void read();stack.append(back);
              for(const file of check.files||[]){
                const row=el("div",null,"aura-file-entry"),path=el("bdi",file.path);
                path.dir="ltr";
                row.append(path);
                if(file.canRestore&&file.previewDigest){
                  const restore=button("بازگردانی این فایل");
                  restore.onclick=async()=>{
                    if(busy)return;
                    if(!restore.dataset.armed){
                      for(const other of stack.querySelectorAll("button[data-armed]")){delete other.dataset.armed;other.textContent="بازگردانی این فایل";}
                      restore.dataset.armed="true";restore.textContent="تأیید بازگردانی";
                      say("فقط همین فایل عوض می‌شه؛ نسخهٔ فعلی قبل از بازگردانی ذخیره می‌شه.");return;
                    }
                    busy=true;restore.disabled=true;
                    try{
                      await api("aura/files/restore","POST",{id:entry.id,path:file.path,previewDigest:file.previewDigest,confirm:true});
                      if(!alive(mark))return;
                      say("فایل بازگردانده شد و نسخهٔ قبلی‌اش محفوظ است.");await read();
                    }catch(error){if(alive(mark)&&!error.stale){delete restore.dataset.armed;restore.textContent="بازگردانی این فایل";say(error.message);}}
                    finally{busy=false;restore.disabled=false;}
                  };
                  row.append(restore);
                }else{row.append(hint(["unchanged","same"].includes(file.status)?"بدون تغییر":"بازگردانی ایمن در دسترس نیست"));}
                stack.append(row);
              }
              say("");list.replaceChildren(stack);
            }catch(error){if(alive(mark)&&!error.stale)say(error.message);}
            finally{busy=false;preview.disabled=false;}
          };
        }
      }catch(error){if(alive(mark)&&!error.stale)list.replaceChildren(hint(error.message));}
    }
    capture.onsubmit=async event=>{
      event.preventDefault();if(busy)return;
      const files=[...new Set(paths.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];if(!files.length)return;
      busy=true;save.disabled=true;say("در حال ذخیرهٔ نسخهٔ فایل‌ها…");
      try{
        await api("aura/files/capture","POST",{files});if(!valid())return;
        say("نقطهٔ بازگشت ذخیره شد.");paths.value="";await read();
      }catch(error){if(valid()&&!error.stale)say(error.message);}
      finally{busy=false;save.disabled=false;}
    };
    panel.addEventListener("toggle",()=>{if(panel.open)void read();});
    return panel;
  }
  function open(task=""){
    const selected=selection(),mark=++frame;
    const valid=()=>dialog.open&&mark===frame&&selection().scope===selected.scope;
    if(!dialog.open){focus=document.activeElement;dialog.showModal();}
    const report=el("section",null,"aura-report");
    const preview=el("details",null,"aura-suggest"),legend=el("summary","پیشنهاد مدل و سطح تفکر");
    const form=el("form"),input=el("textarea"),ask=button("بررسی"),output=el("div",null,"aura-proposal");
    input.rows=2;input.maxLength=4000;input.setAttribute("aria-label","برای چه کاری؟");input.placeholder="مثلاً برای رفع باگ ارسال فرم…";input.value=task;
    ask.type="submit";form.append(input,ask);preview.append(legend,form,output);
    preview.open=!!task;
    form.onsubmit=async event=>{
      event.preventDefault();const text=input.value.trim();if(!text||!selected.model?.id)return;
      ask.disabled=true;output.replaceChildren(hint("در حال بررسی…"));
      try{
        const route=await api("aura/route","POST",{text,model:selected.model.id});
        if(!valid())return;
        const model=selection().models?.find(row=>row.id===route.modelId);
        output.replaceChildren(el("strong",(model?.name||model?.id||"پیشنهاد در دسترس نیست")+" · "+(labels[route.route]||"")));
        if(route.reasons?.includes("insufficient_comparable_evidence")||route.reasons?.includes("kept_cache_and_quality_baseline"))output.append(hint("دادهٔ کافی برای پیشنهاد مدل جایگزین نداریم؛ مدل فعلی حفظ شد."));
        if(route.samples>0)output.append(hint(n(route.samples)+" نمونهٔ هم‌نوع با شواهد آزمون"));
        if(route.estimate?.amount!=null)output.append(hint("برآورد یک فراخوان: "+(route.estimate.unit==="credits"?creditAmount(route.estimate.amount):money(route.estimate.amount))));
        if(route.needsApproval)output.append(hint("کار حساس است. پیشنهاد مدل جایگزین مجوز اجرا یا انتشار نیست."));
        if(route.teamCandidate&&typeof prepareTeam==="function"&&text.length<=1600){
          const team=button("مرور و ساخت تیم موازی");
          team.onclick=()=>{if(valid()){dialog.close();prepareTeam(text);}};
          output.append(hint("چند کار مستقل تشخیص داده شد. تیم بدون تأیید تو اجرا نمی‌شود."),team);
        }

        if(model&&route.runnable&&(route.modelId!==selected.model.id||route.reasoningSuggestion)){
          const use=button(route.modelId!==selected.model.id?"انتخاب این مدل":"اعمال سطح تفکر");
          use.onclick=()=>{if(valid()){apply({modelId:route.modelId,effort:route.reasoningSuggestion});dialog.close();}};
          output.append(use);
        }
      }catch(error){if(valid()&&!error.stale){const row=hint(error.message);row.setAttribute("role","alert");output.replaceChildren(row);}}
      finally{ask.disabled=false;}
    };
    report.append(hint(selected.id?"در حال خواندن گزارش…":"هنوز گفتگویی باز نیست."));
    body.replaceChildren(report,preview,mountAuraMemoryPanel({api,valid,use:useMemory}),checkpointPanel(valid));
    if(selected.evolution===true)void import("./aura-evolution-view.js").then(({mountAuraEvolution})=>{
      if(valid())body.insertBefore(mountAuraEvolution({api,valid,selection}),preview);
    }).catch(()=>{});
    if(selected.id)void api("aura?id="+encodeURIComponent(selected.id)).then(({runs,evidence,outcome,receipt})=>{
      if(!valid())return;
      report.replaceChildren();
      if(!runs?.length){report.append(hint("برای این گفتگو هنوز اجرای ثبت‌شده‌ای نیست."));return;}
      report.append(detail(runs[0]));
      if(receipt?.observedBilledToman!=null){
        const row=el("div",null,"aura-evidence");
        row.append(el("strong","مبلغ رسیدهای ثبت‌شده: "+money(receipt.observedBilledToman)),
          hint(n(receipt.settled)+" رسید · این مبلغ لزوماً هزینهٔ کل اجرا یا کردیت کسرشده نیست."));
        report.append(row);
      }
      if(outcome&&outcomes[outcome.status]&&!["verified","unverified-complete","active"].includes(outcome.status)){
        const row=el("div",null,"aura-evidence");row.append(el("strong",outcomes[outcome.status]));
        if(recoveryHelp[outcome.recovery?.action])row.append(hint(recoveryHelp[outcome.recovery.action]));
        report.append(row);
      }
      if(evidence){const labels={PASSED:"شواهد آزمون ثبت شد",FAILED:"آزمون ناموفق",NOT_VERIFIED:"نتیجه هنوز راستی‌آزمایی نشده"};
        const row=el("div",null,"aura-evidence");
        row.append(el("strong",labels[evidence.status]||labels.NOT_VERIFIED),hint(n(evidence.counts?.passed)+" پاس · "+n(evidence.counts?.failed)+" ناموفق"));
        report.append(row);}
      if(runs.length>1){
        const previous=el("details",null,"aura-suggest");previous.append(el("summary","اجراهای قبلی"));
        for(const row of runs.slice(1,6))previous.append(detail(row));
        report.append(previous);
      }
    }).catch(error=>{if(valid()&&!error.stale)report.replaceChildren(hint(error.message));});
  }
  return {open};
}

