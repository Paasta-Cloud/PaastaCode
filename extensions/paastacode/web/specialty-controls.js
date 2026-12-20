
import {statusMark} from "./components.js";

let activity, cleanup;
const marks=new Set();
function component(){
  return activity??=import("./farsify-activity.js").catch(()=>null);
}
function watch(){
  if(cleanup)return;
  cleanup=new MutationObserver(()=>{
    for(const entry of marks)if(!entry.marker.isConnected){entry.mount.unmount();marks.delete(entry);}
    if(!marks.size){cleanup.disconnect();cleanup=null;}
  });
  cleanup.observe(document.body,{subtree:true,childList:true});
}

export function specialtyMark(state="pending"){
  const host=document.createElement("span");
  host.className="pa-specialty-mark";
  host.setAttribute("aria-hidden","true");host.append(statusMark(state));
  void component().then(module=>{
    if(!host.isConnected||!module?.mountFarsifyToolMark)return;
    const marker=document.createElement("span");
    try{
      const mount=module.mountFarsifyToolMark(marker,state);
      host.replaceChildren(marker);host.dataset.farsify="status-mark";
      marks.add({marker,mount});watch();
    }catch{/* The compact native fallback remains visible. */}
  });
  return host;
}

export function setSpecialtyStatus(status,text,state="pending"){
  status.replaceChildren();
  if(text)status.append(specialtyMark(state),document.createTextNode(text));
}

export function specialtySelect(native){
  let mark=0,wrapper,mount,watcher;
  const close=()=>{mark++;watcher?.disconnect();watcher=null;mount?.unmount();mount=null;wrapper?.remove();wrapper=null;native.hidden=false;};
  return {async show(){
    if(mount)return;
    const request=++mark,module=await component();
    if(mark!==request||!native.isConnected||!module?.mountFarsifyModalSelect)return;
    wrapper=document.createElement("span");wrapper.className="pc-studio-select pa-specialty-select";
    wrapper.dataset.farsify="glide-select";native.after(wrapper);
    try{
      mount=module.mountFarsifyModalSelect(wrapper,native);
      if(!wrapper.querySelector("button"))throw Error("Select was not mounted");
      native.hidden=true;
      watcher=new MutationObserver(()=>{if(!native.isConnected)close();});
      watcher.observe(document.body,{subtree:true,childList:true});
    }catch{close();}
  },close};
}
