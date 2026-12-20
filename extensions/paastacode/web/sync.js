import {icon} from "./components.js";

export function syncUI({api,run,notice,getView,getState}){
  const $=id=>document.getElementById(id),root=$("sync-controls");let latest=null,latestView=null;
  const open=$("sync-open"), menu=$("project-actions");
  const review=$("sync-review-dialog"),reviewHeader=document.createElement("header"),
    reviewIdentity=document.createElement("div"),reviewHeading=review.querySelector("h2"),reviewClose=$("sync-review-close");
  reviewHeader.className="dialog-heading";reviewIdentity.className="sync-surface-title";
  reviewHeading.id="sync-review-heading";review.setAttribute("aria-labelledby",reviewHeading.id);
  reviewClose.setAttribute("aria-label","بستن");reviewClose.replaceChildren(icon("close"));
  const oldActions=reviewClose.parentElement;
  reviewIdentity.append(icon("cloud"),reviewHeading);reviewHeader.append(reviewIdentity,reviewClose);review.prepend(reviewHeader);oldActions.remove();
  review.querySelector("p").classList.add("sync-readonly-intro");
  const reviewMessages=$("sync-review-messages"),reviewMeta=document.createElement("div"),messageCount=document.createElement("span");
  reviewMeta.className="sync-review-meta";reviewMeta.append($("sync-review-title"),messageCount);reviewMessages.before(reviewMeta);
  reviewMessages.tabIndex=0;
  reviewMessages.setAttribute("aria-label","متن پیام‌های نسخهٔ ابری");
  const destination=menu?.querySelector(".project-actions-menu");
  if(destination)destination.insertBefore(open,$("save")?.parentElement===destination?$("save"):null);
  const toast=document.createElement("aside"), toastText=document.createElement("span"), toastClose=document.createElement("button");
  toast.className="sync-toast";toast.hidden=true;toast.setAttribute("aria-label","اعلان ذخیرهٔ خودکار");
  toastText.setAttribute("role","status");toastText.setAttribute("aria-live","polite");toastText.setAttribute("aria-atomic","true");
  toastClose.type="button";toastClose.textContent="×";toastClose.setAttribute("aria-label","بستن اعلان");
  toast.append(toastText,toastClose);document.body.append(toast);
  let timer=0;
  function dismissToast(){clearTimeout(timer);toast.hidden=true;toastText.textContent="";}
  function confirmToast(text){clearTimeout(timer);toast.hidden=false;toastText.textContent=text;timer=setTimeout(dismissToast,4800);}
  toastClose.onclick=dismissToast;
  open.hidden=true;
  const current=view=>getView().id===view.id&&getView().generation===view.generation;
  async function refresh(){
    const view=getView();
    if(!view.id||view.mode!=="local"||getState().features?.backgroundSync!==true){hide();return;}
    if(!latestView||!current(latestView)){latest=null;root.hidden=true;open.hidden=true;dismissToast();}
    const result=await api("sync?id="+encodeURIComponent(view.id));if(!current(view))return;latest=result;latestView=view;open.hidden=false;
    const alert=!!result.reason||!!(result.enabled&&result.paused);
    root.hidden=destination?!alert:false;
    root.dataset.syncAlert=String(alert);
    open.dataset.syncState=result.enabled?(result.paused?"paused":"on"):"off";
    $("sync-open").textContent=result.enabled?(result.paused?"ذخیرهٔ خودکار: متوقف":"ذخیرهٔ خودکار: روشن"):"ذخیرهٔ خودکار: خاموش";
    const labels={conflict:"نسخهٔ حساب تغییر کرده؛ ذخیره متوقف است. متن محلی حفظ شده.",authorization:"دسترسی حساب قطع شده؛ دوباره وارد شوید.",content:"سرویس حساب این متن را نپذیرفت؛ ذخیره متوقف و متن محلی حفظ شده.",runtime:"خواندن متن گفتگو ممکن نشد؛ نسخهٔ حساب حفظ شده و دوباره تلاش می‌کنیم.",network:"اتصال برقرار نشد؛ متن محلی حفظ شده و دوباره تلاش می‌کنیم."};
    const detail=labels[result.reason]||(alert?"ذخیرهٔ خودکار موقتاً متوقف است.":result.lastSavedAt?"آخرین ذخیره: "+new Intl.DateTimeFormat("fa-IR-u-nu-latn",{timeStyle:"short"}).format(new Date(result.lastSavedAt)):"هنوز نسخه‌ای از این گفت‌وگو ذخیره نشده.");
    $("sync-detail").textContent=detail;
    open.title=detail;
    $("sync-review").hidden=result.reason!=="conflict"||!result.cloudId||!result.revision;
    $("sync-copy").hidden=result.reason!=="conflict";
  }
  async function consent(dialog){dialog.returnValue="cancel";return new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue==="apply"),{once:true});dialog.showModal();});}
  $("sync-open").onclick=()=>run($("sync-open"),async()=>{
    const view=getView();if(!latest||!view.id||view.mode!=="local"||!current(latestView))return;$("sync-enabled").checked=latest.enabled;
    if(menu)menu.open=false;
    if(!await consent($("sync-dialog"))||!current(view))return;
    await api("sync","POST",{id:view.id,enabled:$("sync-enabled").checked});await refresh();
    if(current(view))confirmToast($("sync-enabled").checked?"ذخیرهٔ خودکار این گفت‌وگو روشن شد.":"ذخیرهٔ خودکار خاموش شد. نسخهٔ قبلی باقی است.");
  });
  $("sync-review").onclick=()=>run($("sync-review"),async()=>{
    const view=getView(),cloudId=latest?.cloudId;if(!cloudId)return;
    const saved=await api("cloud/session?id="+encodeURIComponent(cloudId));if(!current(view))return;
    $("sync-review-title").textContent=saved.title;reviewMessages.replaceChildren();
    messageCount.textContent=saved.snapshot.messages.length.toLocaleString("fa-IR-u-nu-latn")+" پیام";
    for(const message of saved.snapshot.messages){
      const item=document.createElement("article"),label=document.createElement("strong"),text=document.createElement("p");
      item.dataset.actor=message.role==="user"?"user":"assistant";
      label.textContent=message.role==="user"?"شما":"دستیار";
      text.dir="auto";text.textContent=message.text;item.append(label,text);reviewMessages.append(item);
    }
    reviewMessages.scrollTop=0;
    $("sync-review-dialog").showModal();
  });
  $("sync-copy").onclick=()=>run($("sync-copy"),async()=>{
    const view=getView();if(!view.id)return;
    if(!await consent($("sync-copy-dialog"))||!current(view))return;
    await api("save","POST",{id:view.id,copy:true});await refresh();notice("نسخهٔ مستقلی از متن محلی در حساب ذخیره شد. نسخهٔ قبلی تغییری نکرد.");
  });
  $("sync-review-close").onclick=()=>$("sync-review-dialog").close("cancel");
  function hide(){root.hidden=true;open.hidden=true;latest=null;latestView=null;dismissToast();}
  return {refresh,hide};
}
