const windows=["period","week","burst"];
export function exhaustedCredits(usage,now=Date.now()){
  if(usage?.active!==true||usage.mode!=="subscription")return [];
  return windows.flatMap(key=>{
    const credit=usage.credits?.[key],quota=usage.quotas?.[key];
    if(credit?.remaining!==0||!Number.isFinite(credit?.total)||credit.total<=0||quota?.active===false)return [];
    const resetAt=credit.resetAt??quota?.resetAt;
    const time=Date.parse(resetAt);
    return Number.isFinite(time)&&time>now?[{key,resetAt}]:[];
  });
}
export function createWalletOffer(openSettings){
  let shown=null,open=null;
  return function update(owner,usage){
    const exhausted=exhaustedCredits(usage),signature=exhausted.length?JSON.stringify([owner,exhausted]):null;
    if(open&&open.signature!==signature){open.dialog.close();open=null;}
    if(!signature){if(usage)shown=null;return;}
    if(signature===shown||document.visibilityState==="hidden"||document.querySelector("dialog:modal"))return;
    const d=document.createElement("dialog");d.id="wallet-fallback";
    const header=document.createElement("h2");header.id="wallet-fallback-title";header.textContent="سهمیهٔ اشتراک تموم شده";
    d.setAttribute("aria-labelledby",header.id);
    const copy=document.createElement("p");copy.textContent="می‌خوای روش مصرف رو به کیف پول تغییر بدی؟ تغییر روی همهٔ دستگاه‌ها اعمال می‌شه و فقط بعد از تعیین سقف و تأییدت در پاستا انجام می‌شه.";
    const skip=document.createElement("button"),manage=document.createElement("button"),actions=document.createElement("div");
    skip.type=manage.type="button";skip.textContent="فعلاً نه";manage.textContent="بررسی مصرف با کیف پول";
    skip.autofocus=true;skip.onclick=()=>d.close();
    manage.onclick=()=>{d.close();openSettings();};
    actions.append(skip,manage);d.append(header,copy,actions);document.body.append(d);
    d.addEventListener("close",()=>{d.remove();if(open?.dialog===d)open=null;},{once:true});
    d.showModal();shown=signature;open={signature,dialog:d};
  };
}
