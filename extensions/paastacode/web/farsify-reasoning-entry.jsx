import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import GlideSelect from "./vendor/farsify-catalog/glide-select/glide-select.tsx";
import "./farsify-reasoning-skin.css";
let loaded;
export function prepareReasoningPicker(){
 if(!loaded)loaded=new Promise((resolve,reject)=>{
  const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("./farsify-reasoning.css",import.meta.url).href;
  css.onload=resolve;css.onerror=()=>{css.remove();loaded=null;reject(Error("Styles unavailable"));};document.head.append(css);
 });
 return loaded;
}
export async function mountReasoningPicker(dialog,native,entries,value,label){
 await prepareReasoningPicker();
 if(!dialog.isConnected||!dialog.open)return;
 const host=document.createElement("div");host.className="pa-glide-reasoning";native.after(host);
 const root=createRoot(host),focus=native.contains(document.activeElement);
 dialog.addEventListener("close",()=>root.unmount(),{once:true});
 flushSync(()=>root.render(<GlideSelect options={entries.map(({key,text,sample})=>({value:key,label:text,tag:sample}))}
   value={value} ariaLabel={label} align="right" showTags size="md" surfaceColor="var(--soft)" highlightColor="var(--hover)" textColor="var(--ink)" accentColor="var(--blue)"
   onChange={next=>entries.find(e=>e.key===next)?.choose()}/>));
 native.hidden=true;
 if(focus)host.querySelector("button")?.focus({preventScroll:true});
}
