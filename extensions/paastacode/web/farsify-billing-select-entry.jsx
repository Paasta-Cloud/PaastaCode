import React,{useEffect,useLayoutEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import GlideSelect from "./vendor/farsify-catalog/glide-select/glide-select.tsx";
import "./farsify-billing-select-skin.css";

function BillingSelect({select,host}){
  const [version,refresh]=useState(0),[epoch,reset]=useState(0);
  useEffect(()=>{
    const sync=()=>refresh(n=>n+1), close=()=>reset(n=>n+1),dialog=select.closest("dialog");
    const observer=new MutationObserver(sync);
    observer.observe(select,{attributes:true,childList:true,subtree:true});
    select.addEventListener("change",sync);
    dialog?.addEventListener("close",close);
    return ()=>{observer.disconnect();select.removeEventListener("change",sync);dialog?.removeEventListener("close",close);select.hidden=false;};
  },[select]);
  useLayoutEffect(()=>{const hidden=Boolean(host.querySelector("button"));if(select.hidden!==hidden)select.hidden=hidden;},[select,host,version,epoch]);
  const options=[...select.options].filter(o=>!o.disabled&&!o.hidden&&!o.parentElement.disabled).map(o=>({value:o.value,label:o.label}));
  if(options.length!==select.options.length||options.length<2||new Set(options.map(o=>o.value)).size!==options.length)return null;
  const label=select.labels?.[0]?.textContent?.trim()||select.getAttribute("aria-label")||"Billing";
  return <GlideSelect key={epoch} options={options} value={select.value} ariaLabel={label} disabled={select.disabled}
    surfaceColor="var(--soft)" highlightColor="var(--hover)" textColor="var(--ink)" accentColor="var(--blue)"
    align="right" placement="top" size="lg" showTags={false} onChange={value=>{
      if(select.disabled||select.value===value||![...select.options].some(o=>o.value===value&&!o.disabled&&!o.hidden&&!o.parentElement.disabled))return;
      select.value=value;
      for(const type of ["input","change"])select.dispatchEvent(new Event(type,{bubbles:true}));
    }}/>;
}

let styleReady;
function loadStyles(){
  if(styleReady)return styleReady;
  const css=document.createElement("link");
  css.rel="stylesheet";css.href=new URL("./farsify-billing-select.css",import.meta.url).href;
  styleReady=new Promise((resolve,reject)=>{
    css.onload=resolve;css.onerror=()=>{css.remove();styleReady=undefined;reject(Error("Glide stylesheet unavailable"));};
  });
  document.head.append(css);
  return styleReady;
}
export async function mountBillingSelect(select){
  if(!select||select.dataset.farsifyBilling)return;
  select.dataset.farsifyBilling="loading";
  try{
    await loadStyles();
    if(!select.isConnected)throw Error("Billing picker disconnected");
    const host=document.createElement("div");host.className="pa-glide-billing";select.after(host);
    createRoot(host).render(<BillingSelect select={select} host={host}/>);
    select.dataset.farsifyBilling="ready";
  }catch{delete select.dataset.farsifyBilling;}
}
