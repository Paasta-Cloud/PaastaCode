import React,{useEffect,useLayoutEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {MotionConfig} from "motion/react";
import PopMenu from "./vendor/farsify-catalog/pop-menu/pop-menu.tsx";
import SpotlightCard from "./vendor/farsify-catalog/spotlight-card/spotlight-card.tsx";

export function mountHeaderMenu(host,legacy){
 const summary=legacy.querySelector("summary");
 const actions=legacy.querySelector(".project-actions-menu");
 if(!summary||!actions)throw Error("Missing project menu");
 const root=createRoot(host);
 const focusTrigger=()=>host.querySelector("button[aria-expanded]")?.focus({preventScroll:true});
 const legacyFocus=()=>host.isConnected?focusTrigger():summary.focus({preventScroll:true});
 function HeaderMenu(){
  const [open,setOpen]=useState(legacy.open);
  const [rev,refresh]=useState(0);
  const [compact,resize]=useState(innerWidth<=760);
  useEffect(()=>{
   const onToggle=()=>setOpen(legacy.open);
   const onResize=()=>resize(innerWidth<=760);
   const mo=new MutationObserver(()=>refresh(n=>n+1));
   mo.observe(actions,{subtree:true,childList:true,attributes:true,characterData:true});
   legacy.addEventListener("toggle",onToggle);
   window.addEventListener("resize",onResize);
   return()=>{mo.disconnect();legacy.removeEventListener("toggle",onToggle);window.removeEventListener("resize",onResize);};
  },[]);
  const buttons=[...actions.querySelectorAll("button[id]")].filter(button=>!button.hidden&&!button.disabled);
  useLayoutEffect(()=>{
   host.dataset.open=String(open);
   const button=host.querySelector("button[aria-expanded]");
   if(!button||button.querySelector(".pa-header-trigger-icon"))return;
   const ns="http://www.w3.org/2000/svg",glyph=document.createElementNS(ns,"svg");
   glyph.setAttribute("class","pa-header-trigger-icon");glyph.setAttribute("aria-hidden","true");glyph.setAttribute("viewBox","0 0 24 24");
   for(const cx of [5,12,19]){
    const dot=document.createElementNS(ns,"circle");dot.setAttribute("cx",cx);dot.setAttribute("cy",12);dot.setAttribute("r",1.65);glyph.append(dot);
   }
   button.append(glyph);host.dataset.stableTrigger="true";
  },[open,rev]);
  useLayoutEffect(()=>{if(open)host.querySelector("li button")?.focus({preventScroll:true});},[open]);
  const items=buttons.map(button=>{
   const text=button.querySelector("span")?.textContent?.trim()||button.textContent.trim();
   const branch=button.id==="git-open"&&actions.querySelector("#git-branch-label")?.textContent.trim();
   const paths={ "commands-open":"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6","project-switch":"M3 7h7l2 2h9v11H3z M3 7V4h6l2 3","project-home":"M3 11 12 3l9 8v9H3z M9 20v-6h6v6","git-open":"M6 4v16m0-7h4a6 6 0 0 0 6-6V4M3 4h6m4 0h6M3 20h6",save:"M4 3h13l3 3v15H4z M8 3v6h8V3M8 21v-7h8v7"};
   return {id:button.id,label:<span className="pa-header-option">{text}{branch&&<bdi dir="ltr">{branch}</bdi>}</span>,icon:<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[button.id]||"M4 5h16M4 12h16M4 19h16"}/></svg>};
  });
  const change=next=>{
   if(legacy.open===next)return;
   legacy.open=next;
   setOpen(next);
   host.dispatchEvent(new Event("paastacode:project-menu",{bubbles:true}));
  };
  return <MotionConfig reducedMotion="user"><PopMenu open={open} activeId="" items={items} width={compact?200:225} ariaLabel="گزینه‌های پروژه" accent="var(--blue)" onOpenChange={change} onSelect={id=>{
   const target=buttons.find(button=>button.id===id);
   if(!legacy.open||!target||target.disabled||!target.isConnected)return;
   change(false);focusTrigger();target.click();
  }}/></MotionConfig>;
 }
 try{flushSync(()=>root.render(<HeaderMenu/>));if(!host.querySelector("button[aria-expanded]"))throw Error("Menu did not mount");}
 catch(e){root.unmount();throw e;}
 host.dataset.farsify="pop-menu";
 function dismiss(){
  if(!legacy.open)return;
  legacy.open=false;
  host.dispatchEvent(new Event("paastacode:project-menu",{bubbles:true}));
  focusTrigger();
 }
 function outside(event){
  if(!legacy.open||host.contains(event.target))return;
  event.preventDefault();event.stopImmediatePropagation();
  // Keep the native view masked until the click has been consumed.
  if(event.type==="click")dismiss();
 }
 for(const type of ["pointerdown","mousedown","click"])document.addEventListener(type,outside,true);
 host.addEventListener("keydown",event=>{
  if(event.key!=="Escape"||!legacy.open)return;
  event.preventDefault();event.stopPropagation();dismiss();
 });
 host.addEventListener("keydown",event=>{
  if(!legacy.open||!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
  const items=[...host.querySelectorAll("li button")];
  const index=items.indexOf(document.activeElement);
  if(!items.length||index<0)return;
  event.preventDefault();
  const next=event.key==="Home"?0:event.key==="End"?items.length-1:(index+(event.key==="ArrowDown"?1:-1)+items.length)%items.length;
  items[next].focus({preventScroll:true});
 });
 return {focus:legacyFocus};
}

/* Actual context rows use the original PopMenu; the native Popover still
   owns dismissal/viewport and actions still run through the existing handlers. */
export function mountFarsifyContextMenu(host,rows,onSelect,{kind}={}){
 const root=createRoot(host);
 const group="گزینه‌ها";
 const workspace=kind==="workspace";
 const items=rows.flatMap(({id,name,label,glyph,shortcut})=>[...(workspace&&name==="sun"?[{id:"appearance-divider",divider:true}]:[]),{
  id,label:<span className="pa-context-action-label"><span>{label}</span>{shortcut&&<kbd dir="ltr" aria-hidden="true">{shortcut}</kbd>}</span>,
  icon:<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={glyph}/></svg>
 }]);
 try{
  flushSync(()=>root.render(<MotionConfig reducedMotion="user"><PopMenu className="pa-context-original" open activeId="" items={items} width={workspace?252:225}
   ariaLabel={group} accent="var(--blue)" onSelect={id=>{if(rows.find(row=>row.id===id)?.enabled)onSelect(id);}}/></MotionConfig>));
  const buttons=[...host.querySelectorAll("li>button")];
  const trigger=host.querySelector("button[aria-expanded]");
  if(buttons.length!==rows.length||!trigger)throw Error("Farsify context menu unavailable");
  trigger.hidden=true;trigger.tabIndex=-1;
  host.querySelector("ul")?.setAttribute("role","presentation");
  buttons.forEach((button,index)=>{
   const row=rows[index];
   button.parentElement.setAttribute("role","presentation");
   button.setAttribute("role","menuitem");
   button.setAttribute("aria-label",row.label);
   button.dataset.contextId=row.id;button.disabled=!row.enabled;button.tabIndex=-1;
   button.onmousedown=event=>event.preventDefault();
  });
 }catch(error){root.unmount();throw error;}
 return {unmount(){root.unmount();}};
}

/* The native suggestion handlers still own insertion, focus and permissions. */
const starterDetails=["امکان تازه به پروژه اضافه کن","خطا را پیدا و برطرف کن","تغییرات را قبل از ادامه بررسی کن","پروژه را برای انتشار آماده کن"];
export function mountFarsifyChatStarters(native){
 const actions=[...native.querySelectorAll("button")];
 if(actions.length!==starterDetails.length)return false;
 const host=document.createElement("div");
 host.className="pa-starter-host";host.dir="rtl";host.dataset.farsify="spotlight-card";
 host.setAttribute("role","group");host.setAttribute("aria-label","پیشنهادهای شروع گفتگو");
 native.after(host);
 const root=createRoot(host);
 try{
  flushSync(()=>root.render(<SpotlightCard className="pa-starter-card" intensity={0} borderGlow={0} grain={0} flare={false} ambient={false}
    style={{"--spotlight-card-surface":"var(--bg)","--spotlight-card-border":"transparent","--spotlight-card-shadow":"none"}}>
   {actions.map((action,i)=><button type="button" className="pa-starter-action" key={i} onClick={()=>action.click()}>
    <span className="pa-starter-icon"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={action.querySelector("path")?.getAttribute("d")||"M5 12h14"}/></svg></span>
    <span className="pa-starter-label"><strong>{action.textContent}</strong><small>{starterDetails[i]}</small></span>
    <svg aria-hidden="true" className="pa-starter-arrow" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M17 12H7m4-4-4 4 4 4"/></svg>
   </button>)}
  </SpotlightCard>));
  if(host.querySelectorAll("button").length!==actions.length)throw Error("Farsify starter panel unavailable");
  native.classList.add("pa-starter-fallback");native.hidden=true;
  return true;
 }catch{root.unmount();host.remove();return false;}
}
