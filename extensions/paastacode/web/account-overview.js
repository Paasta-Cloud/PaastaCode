import {creditAmount} from "./credit-pricing.js";
import {money,number,when,shortTitle,modeTitle,remaining,usagePercent,resetLabel} from "./usage-ui.js";
import {labelDialog,icon} from "./components.js";

let dialog;
function node(tag,text,cls){
  const element=document.createElement(tag);if(text!=null)element.textContent=text;if(cls)element.className=cls;return element;
}
function quotaCard(key,title,value,credits){
  const card=node("section",null,"usage-quota"),head=node("div",null,"usage-window-head");
  card.dataset.window=key;
  const display=credits&&Number.isFinite(credits.total)?{
    limitToman:credits.total,usedToman:credits.used,remainingToman:credits.remaining,
    resetAt:credits.resetAt??value?.resetAt,active:value?.active,
  }:value,amount=display!==value?creditAmount:money;
  head.append(node("h4",title),node("small",usagePercent(display)));
  card.append(head);
  const pct=remaining(display);
  if(pct!==null){
    const meter=node("progress");meter.value=pct;meter.max=100;meter.setAttribute("aria-label","درصد ماندهٔ "+title);card.append(meter);
  }
  if(display){
    const data=node("dl");
    for(const [label,quantity] of [["سقف",display.limitToman],["مصرف و رزرو",display.usedToman],["مانده",display.remainingToman]]){
      const metric=node("div");metric.append(node("dt",label),node("dd",amount(quantity)));data.append(metric);
    }
    card.append(data);
    const reset=resetLabel(display,key==="burst");
    if(reset)card.append(node("div",reset,"usage-renewal"));
  }
  return card;
}
function presentation(main,data){
  const lead=node("div",null,"usage-lead"),plan=node("section",null,"usage-headline"),wallet=node("section",null,"usage-headline");
  plan.append(node("h3","اشتراک"),node("b",data.current?.plan||"اشتراک فعال نداری"));
  const planMeta=node("div",null,"usage-plan-meta");
  const mode=modeTitle(data.mode);if(mode)planMeta.append(node("span",mode));
  if(when(data.current?.startsAt,"date"))planMeta.append(node("span","شروع: "+when(data.current.startsAt,"date")));
  if(when(data.current?.endsAt,"date"))planMeta.append(node("span","اعتبار تا: "+when(data.current.endsAt,"date")));
  if(data.upcoming?.plan)planMeta.append(node("span","طرح بعدی: "+data.upcoming.plan+(when(data.upcoming.startsAt,"date")?"، از "+when(data.upcoming.startsAt,"date"):"")));
  plan.append(planMeta);
  wallet.append(node("h3","کیف پول"),node("b",money(data.balanceToman)));
  const walletMeta=node("div",null,"usage-plan-meta");
  if(data.mode==="subscription"&&data.wallet)walletMeta.append(node("span","فعلاً مصرف دستیار از اشتراک است، نه از کیف پول."));
  if(data.switchesAllClients)walletMeta.append(node("span","تغییر روش مصرف روی همهٔ دستگاه‌ها و ابزارهای متصل به این حساب اعمال می‌شود."));
  if(data.name)walletMeta.append(node("span",data.name));
  if(Number.isFinite(data.pendingRequests)&&data.pendingRequests>0)walletMeta.append(node("span",number.format(data.pendingRequests)+" درخواست در انتظار تسویه"));
  if(data.reviewRequired)walletMeta.append(node("span","بعضی درخواست‌ها هنوز نیاز به بررسی دارند."));
  wallet.append(walletMeta);lead.append(plan,wallet);main.append(lead);
  const primary=node("section",null,"usage-pane"),details=node("section",null,"usage-pane");
  primary.id="account-usage-main";details.id="account-usage-details";
  if(data.current){
    const head=node("h3","سهمیه‌های اشتراک","usage-window-title"),frames=node("div",null,"usage-window-grid");
    frames.append(quotaCard("burst",shortTitle(data.current.burstSeconds),data.quotas?.burst,data.credits?.burst),quotaCard("week","هفتگی",data.quotas?.week,data.credits?.week));
    primary.append(head,frames,node("small","زمان بازنشانی به وقت تهران نمایش داده می‌شود.","usage-renewal"));
  }
  const extras=[["period","کل دوره",data.quotas?.period],["professional","مدل‌های حرفه‌ای",data.quotas?.professional],["wallet","سقف مصرف از کیف پول",data.wallet]].filter(([, ,v])=>v);
  if(extras.length){
    const grid=node("div",null,"usage-window-grid"),nav=node("nav",null,"account-usage-tabs");
    const keys=["models","rates"],panels=[primary,details];
    let which=keys[0],mounted,disposed=false;
    nav.setAttribute("aria-label","بخش‌های مصرف");
    const buttons=["سقف‌های اصلی","جزئیات سقف مصرف"].map((label,index)=>{
      const button=node("button",label);button.type="button";button.dataset.settingsSource=keys[index];
      button.setAttribute("aria-controls",panels[index].id);button.onclick=()=>choose(keys[index]);nav.append(button);return button;
    });
    function choose(key){
      if(disposed||!keys.includes(key))return;
      if(which!==key)dialog?.setAttribute("data-usage-tab-motion","");
      which=key;panels.forEach((panel,index)=>{panel.hidden=keys[index]!==which;buttons[index].setAttribute("aria-pressed",String(keys[index]===which));});
      mounted?.update();
    }
    if(!data.current)primary.append(node("p","اشتراک فعالی برای نمایش سقف کوتاه‌مدت یا هفتگی نیست.","usage-blank"));
    for(const [key,title,value] of extras)grid.append(quotaCard(key,title,value,data.credits?.[key]));
    details.append(grid);main.append(nav,primary,details);choose(which);
    void import("./farsify-model-tabs.js").then(({mountSettingsTabs})=>{
      if(!disposed)return mountSettingsTabs(nav,()=>which,choose);
    }).then(adapter=>{if(disposed)adapter?.unmount();else mounted=adapter;}).catch(()=>{});
    return ()=>{disposed=true;mounted?.unmount();};
  }
  main.append(primary);
  return ()=>{};
}
export function openAccountOverview(load,identity,billingUrl,estimate,inside){
  if(dialog?.open)return;
  dialog=document.createElement("dialog");dialog.id="account-overview";
  const heading=node("h2","اشتراک و مصرف");heading.id="account-overview-title";
  const content=node("div"),status=node("p"),retry=node("button","تازه‌سازی"),close=node("button","بازگشت به کارتابل");
  status.setAttribute("role","status");status.hidden=true;
  close.setAttribute("aria-label",close.textContent);close.textContent="بازگشت";
  retry.prepend(icon("update"));close.prepend(icon("close"));retry.type=close.type="button";close.onclick=()=>dialog.close();
  const header=node("header",null,"dialog-heading"),actions=node("div",null,"dialog-actions");
  actions.append(retry,close);header.append(heading,actions);dialog.append(header,status,content);dialog.setAttribute("aria-labelledby",heading.id);
  document.body.append(dialog);labelDialog(dialog);window.paastaSidebarPage?.(dialog,"billing-open");
  const own=dialog,owner=identity();
  let disposePresentation=()=>{};
  async function refresh(){
    if(retry.disabled)return;
    disposePresentation();content.replaceChildren();status.hidden=false;status.textContent="در حال دریافت از پاستا…";retry.disabled=true;
    try{
      const data=await load();
      if(!own.open)return;
      if(owner!==identity()){own.close();return;}
      status.textContent="";status.hidden=true;
      disposePresentation=presentation(content,data);
    }catch(error){if(own.open)status.textContent=error.message||"اطلاعات اشتراک در دسترس نیست.";}
    finally{retry.disabled=false;}
  }
  if(estimate){
    const button=node("button","برآورد هزینهٔ پروژه");button.setAttribute("aria-label",button.textContent);button.textContent="برآورد";button.prepend(icon("wallet"));button.onclick=()=>{own.close();estimate();};actions.prepend(button);
  }
  if(billingUrl&&inside){
    const wallet=node("section",null,"wallet-action"),manage=node("button","تغییر روش مصرف");
    const help=node("small","داخل برنامه باز می‌شود. اگر قبلاً اینجا وارد نشده‌ای، با همان حساب پاستا وارد شو.");
    const feedback=node("small");feedback.setAttribute("role","status");
    manage.type="button";manage.prepend(icon("wallet"));
    manage.onclick=async()=>{
      if(manage.disabled||identity()!==owner)return;
      manage.disabled=true;feedback.textContent="";
      try{await inside(billingUrl);if(own.open&&identity()===owner)await refresh();}
      catch(error){feedback.textContent=error.message||"دسترسی به صفحهٔ پاستا ممکن نشد.";}
      finally{manage.disabled=false;}
    };
    wallet.append(manage,help,feedback);own.append(wallet);
  }else if(billingUrl){
    const wallet=node("section",null,"wallet-action"),link=node("a","تغییر روش مصرف یا شارژ کیف پول در پاستا");
    link.href=billingUrl;link.rel="noopener noreferrer";link.target="_blank";
    wallet.append(link,node("small","تغییر روش مصرف فقط بعد از بررسی و تأیید در کنسول پاستا اعمال می‌شود."));own.append(wallet);
    const focus=()=>{if(own.open&&identity()===owner)refresh();};
    link.onclick=()=>{if(identity()!==owner)return false;window.addEventListener("focus",focus,{once:true});};
    own.addEventListener("close",()=>window.removeEventListener("focus",focus),{once:true});
  }
  retry.onclick=refresh;
  own.addEventListener("close",()=>{disposePresentation();own.remove();},{once:true});
  own.showModal();refresh();
}
