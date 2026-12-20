
import {statusMark} from "./components.js";

const active=new Map();
let bundle, cleanup;
function remove(host){
  const mount=active.get(host);
  if(!mount)return;
  active.delete(host);mount.unmount();
}
function watch(){
  if(cleanup)return;
  cleanup=new MutationObserver(()=>{
    for(const host of active.keys())if(!host.isConnected)remove(host);
    if(!active.size){cleanup.disconnect();cleanup=null;}
  });
  cleanup.observe(document.body,{childList:true,subtree:true});
}
export function paintServiceStatus(target,label,state="pending"){
  label=String(label||"");
  if(target.dataset.serviceState===state&&target.dataset.serviceLabel===label)return;
  const previous=target.querySelector(".pc-service-mark");
  if(previous)remove(previous);
  target.classList.add("pc-service-status");target.dataset.serviceState=state;target.dataset.serviceLabel=label;
  const host=document.createElement("span");host.className="pc-service-mark";host.setAttribute("aria-hidden","true");
  const fallback=statusMark(state);host.append(fallback);
  const title=document.createElement("span");title.dir="auto";title.textContent=label;
  target.replaceChildren(host,title);
  // Current upstream StatusMark has no separate pause shape; keep its pending
  // ring while the accessible app label still describes the actual phase.
  const variant=state==="waiting"?"pending":state;
  bundle??=import("./farsify-activity.js").catch(()=>null);
  void bundle.then(api=>{
    if(!api?.mountFarsifyToolMark||!host.isConnected||active.size>=96)return;
    const original=document.createElement("span");original.className="pc-service-mark-upstream";host.append(original);
    try{
      active.set(host,api.mountFarsifyToolMark(original,variant));
      host.dataset.farsify="status-mark";fallback.hidden=true;watch();
    }catch{original.remove();}
  });
}

let pickerBundle;
export function enhanceHostedPicker(select){
  if(!select||select.dataset.servicePicker||select.options.length<2)return;
  select.dataset.servicePicker="loading";
  pickerBundle??=import("./farsify-activity.js").catch(()=>null);
  void pickerBundle.then(module=>{
    if(!module?.mountFarsifyStudioSelect||!select.isConnected){delete select.dataset.servicePicker;return;}
    const host=document.createElement("span");host.className="pc-hosted-choice";host.dataset.farsify="glide-select";
    const restore=document.activeElement===select;
    select.after(host);
    select.setAttribute("aria-label",select.getAttribute("aria-label")||select.labels?.[0]?.firstChild?.textContent?.trim()||"انتخاب");
    try{
      module.mountFarsifyStudioSelect(host,select);
      select.hidden=true;select.dataset.servicePicker="ready";
      if(restore)host.querySelector("[role=combobox]")?.focus({preventScroll:true});
    }catch{host.remove();delete select.dataset.servicePicker;}
  });
}

export function paintServiceNote(status,text,state="pending"){
  if(status.dataset.serviceState!==state||status.dataset.serviceLabel!==text)paintServiceStatus(status,text,state);
  status.hidden=!text;
}
