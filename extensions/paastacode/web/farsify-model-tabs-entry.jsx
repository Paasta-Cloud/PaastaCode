import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import DiscreteTabs from "./vendor/farsify-catalog/discrete-tabs/discrete-tabs.tsx";
const svg=path=>({size})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={path}/></svg>;
const icons={edit:svg("M4 20l5-1 11-11-4-4L5 15z M13 7l4 4"),preview:svg("M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6"),skills:svg("M4 5h16v14H4z M8 8h8m-8 4h8"),browser:svg("M3 5h18v14H3z M3 9h18"),network:svg("M12 3v5m0 8v5M3 12h5m8 0h5M8 8h8v8H8z"),files:svg("M5 3h10l4 4v14H5z M14 3v5h5 M8 13h8m-8 4h6"),repository:svg("M6 4v16 M6 13h5a6 6 0 0 0 6-6V4 M3 4h6m5 0h6M3 20h6"),models:svg("M3 5h18v14H3z M9 5v14"),rates:svg("M4 20V4m0 16h16M8 16v-4m5 4V8m5 8v-6"),estimate:svg("M5 3h14v18H5z M8 7h8m-8 5h2m4 0h2m-8 4h2m4 0h2")};
let stylesheet;
function loadStyles(){
  if(!stylesheet)stylesheet=new Promise((resolve,reject)=>{
    const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("./farsify-model-tabs.css",import.meta.url).href;
    css.onload=resolve;css.onerror=()=>{css.remove();stylesheet=null;reject(Error("Tabs styles unavailable"));};document.head.append(css);
  });
  return stylesheet;
}
export async function mountModelTabs(nav,state,change){
  return mountTabs(nav,state,change,"pa-model-original-tabs");
}
export async function mountGitTabs(nav,state,change){
  return mountTabs(nav,state,change,"pa-git-original-tabs");
}
export async function mountSettingsTabs(nav,state,change){
  return mountTabs(nav,state,change,"pa-settings-original-tabs",{preserve:true});
}
async function mountTabs(nav,state,change,className,{preserve=false}={}){
  await loadStyles();
  if(!nav.isConnected)return;
  const buttons=[...nav.querySelectorAll(preserve?"button[data-settings-source]":"button[data-panel]")];
  const tabs=buttons.map(b=>{const id=preserve?b.dataset.settingsSource:b.dataset.panel;return {id,title:b.textContent,icon:icons[id]};});
  const host=document.createElement("div");host.className=className;host.style.setProperty("--pa-tab-count",String(buttons.length));nav.append(host);
  const root=createRoot(host);
  const update=()=>root.render(<DiscreteTabs tabs={tabs} active={state()} onChange={change} accent="var(--ink)" size="sm"/>);
  flushSync(update);
  const matched=[...host.querySelectorAll("button")];
  const mark=()=>{
    if(preserve)host.style.setProperty("--pa-settings-tab-index",String(Math.max(0,tabs.findIndex(tab=>tab.id===state()))));
    matched.forEach((item,index)=>{
    const active=tabs[index].id===state();item.disabled=buttons[index].disabled;item.tabIndex=active&&!item.disabled?0:-1;
    if(active)item.setAttribute("aria-current","page");else item.removeAttribute("aria-current");
    });
  };
  buttons.forEach((button,index)=>{button.hidden=true;if(preserve)matched[index].dataset.settingsPanel=tabs[index].id;else{delete button.dataset.panel;matched[index].dataset.panel=tabs[index].id;}});
  mark();
  host.addEventListener("keydown",event=>{
    const index=matched.indexOf(event.target);if(index<0)return;
    const rtl=getComputedStyle(host).direction==="rtl";
    const dir={ArrowLeft:rtl?1:-1,ArrowRight:rtl?-1:1,ArrowUp:-1,ArrowDown:1}[event.key];
    if(dir===undefined&&!["Home","End"].includes(event.key))return;
    event.preventDefault();
    const allowed=matched.map((b,i)=>b.disabled?-1:i).filter(i=>i>=0);
    if(!allowed.length)return;
    const next=event.key==="Home"?allowed[0]:event.key==="End"?allowed.at(-1):allowed[(allowed.indexOf(index)+dir+allowed.length)%allowed.length];
    change(tabs[next].id,{focus:false});matched[next].focus({preventScroll:true});mark();
  });
  return {update(){update();mark();},focus(id){matched[tabs.findIndex(tab=>tab.id===id)]?.focus({preventScroll:true});},unmount(){root.unmount();host.remove();buttons.forEach((button,index)=>{button.hidden=false;if(!preserve)button.dataset.panel=tabs[index].id;});}};
}
