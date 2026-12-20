// Staged card for the future native engine page; never imported by the production renderer yet.
export function createNativeApprovalCard(item,{api,document=globalThis.document,language="fa",onComplete=()=>{},onError=()=>{}}={}){
  if(typeof api!=="function"||!document||typeof item?.reviewVersion!=="string")throw new TypeError("Invalid native approval card");
  const english=language.startsWith("en");
  const box=document.createElement("section");box.className="permission chat-surface";
  const title=document.createElement("h3");title.textContent=english?"This action needs your approval":"این کار به تأیید تو نیاز دارد";
  const info=document.createElement("pre");info.dir="ltr";info.textContent=[item.permission,...item.patterns].join("\\n");
  const actions=document.createElement("div"),buttons=[];
  let used=false;
  for(const [reply,label] of [["reject",english?"Reject":"رد کردن"],["once",english?"Allow once":"فقط همین بار"]]){
    const button=document.createElement("button");button.type="button";button.textContent=label;
    button.onclick=async()=>{
      if(used)return;
      used=true;for(const choice of buttons)choice.disabled=true;
      try{
        const result=await api("permission","POST",{id:item.id,sessionID:item.sessionID,reply,reviewVersion:item.reviewVersion});
        if(result!==true)throw new Error("Unconfirmed review");
        onComplete();
      }catch{onError(english?"Could not confirm the decision. Refresh before trying again.":"تأیید تصمیم ممکن نبود. پیش از تلاش دوباره تازه‌سازی کن.");}
    };
    buttons.push(button);actions.append(button);
  }
  box.append(title,info,actions);return box;
}
