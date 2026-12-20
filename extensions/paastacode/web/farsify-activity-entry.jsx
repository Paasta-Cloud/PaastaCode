import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {useReducedMotion} from "motion/react";
import ThoughtLine from "./vendor/farsify/thought-line.tsx";
import StatusMark from "./vendor/farsify/status-mark.tsx";
import FileTree from "./vendor/farsify/file-tree.tsx";
import GlideSelect from "./vendor/farsify-catalog/glide-select/glide-select.tsx";
import SlingButton from "./vendor/farsify-catalog/sling-button/sling-button.tsx";
import Counter from "./vendor/farsify-catalog/counter/counter.tsx";
import ThemeSelector,{DEFAULT_THEMES} from "./vendor/farsify-catalog/theme-selector/theme-selector.tsx";
export {mountFarsifyTasks} from "./farsify-task-cards-entry.jsx";

import LatticeLoader from "./vendor/farsify/lattice-loader.tsx";

function ActivityView({label,waiting,starting}){
  const reduced=useReducedMotion();
  if(waiting)return <span className="pc-activity-wait" role="status"><StatusMark status="pending" label={label}
    size={16} fontSize={13} strike={false} color="var(--blue)"/></span>;
  if(starting)return <LatticeLoader label={label} pattern="ripple" cellSize={3} gap={2}
    color="var(--blue)" fontSize={13} glow={false} showTimer={false} elapsed={0}/>;
  return <ThoughtLine key={label} label={label} working showTimer={false} collapsible={false} fontSize={13}
    color="var(--ink)" glyphColor="var(--blue)" glyph="sparkle" breathDepth={reduced?0:0.32} shimmer={!reduced}/>;
}
export function mountFarsifyActivity(host,props){
  const root=createRoot(host);
  let live=true;
  const update=value=>{if(live)flushSync(()=>root.render(<ActivityView {...value}/>));};
  update(props);
  return {update,unmount(){if(live){live=false;root.unmount();}}};
}

import SquishSwitch from "./vendor/farsify-catalog/squish-switch/squish-switch.tsx";

const systemPalette={sidebar:"#546478",panel:"#d1dce8",border:"#8098b3",strong:"#4c6a93",muted:"#839ab5",tile:"#afc1d6"};
const nativePalette={sidebar:"#353842",panel:"#6f7485",border:"#858da8",strong:"#bac0d2",muted:"#525d80",tile:"#939cb4"};
export function mountFarsifyTheme(host,value,choices,onChange){
  const root=createRoot(host);
  const themes=choices.map(([value,label])=>({value,label,colors:DEFAULT_THEMES.find(t=>t.value===value)?.colors??(value==="system"?systemPalette:nativePalette)}));
  const update=value=>flushSync(()=>root.render(<ThemeSelector themes={themes} value={value}
    aria-labelledby="appearance-label-theme" onChange={onChange}/>));
  update(value);return {update,unmount(){root.unmount();}};
}

export function mountFarsifyMotion(host,enabled,onChange){
  const root=createRoot(host);
  let current;
  const update=value=>{
    if(current===value)return;current=value;
    flushSync(()=>root.render(<span className="pc-motion-toggle" onPointerDownCapture={e=>e.stopPropagation()}>
      <SquishSwitch checked={value} onChange={onChange} width={46} height={24} stretch={0}
        hoverScale={1} colorDuration={145} ariaLabel="حرکت رابط"
        trackColor="var(--line-strong,var(--muted))" trackOnColor="var(--action-fill,var(--blue))"
        thumbColor="var(--ink)" thumbOnColor="var(--action-ink,#fff)"/>
      <span className="pc-motion-state" aria-hidden="true">{value?"روشن":"خاموش"}</span>
    </span>));
    host.querySelector('[role=switch]')?.setAttribute('aria-describedby','appearance-motion-hint');
  };
  update(enabled);return {update,unmount(){root.unmount();}};
}

export function mountFarsifyToastMark(host,tone){
  const root=createRoot(host),warning=tone==="warning";
  flushSync(()=>root.render(<StatusMark status={warning?"failed":"pending"} size={15}
    color="var(--blue)" errorColor="var(--pc-toast-warning,#d48826)" strike={false}/>));
  return {unmount(){root.unmount();}};
}

export function mountFarsifyAttachmentCount(host,count){
  const root=createRoot(host);
  const update=value=>flushSync(()=>root.render(<Counter value={value}
    locale="fa-IR-u-nu-latn" className="pc-file-count-original" duration={document.documentElement.dataset.prefMotion==="reduce"?0:.18}
    intro={false} bounce={0} fade={0} motionBlur={false} fontSize={10} fontWeight={650}/>));
  update(count);return {update,unmount(){root.unmount();}};
}

export function mountFarsifySend(host,native){
  const root=createRoot(host),tap=()=>{if(!native.disabled&&native.isConnected)native.click();};
  let previous="";
  const update=()=>{
    const action=native.dataset.composerAction||"send",disabled=native.disabled,label=native.getAttribute("aria-label")||"ارسال";
    const next=JSON.stringify([action,disabled,label]);
    if(previous===next)return;
    previous=next;host.dataset.composerAction=action;
    const intercept=event=>event.stopPropagation();
    flushSync(()=>root.render(<span className="pc-sling-tap" onPointerDownCapture={intercept}>
      <SlingButton className="pc-farsify-sling" size={34} strokeWidth={0} tapSends autoPreview={false}
        padColor="var(--action-fill)" iconColor="var(--action-ink)" particles={0}
        ariaLabel={label} disabled={disabled} onSend={tap}>
        {action==="stop"?<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>:
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19 V5 M6 11 L12 5 L18 11"/></svg>}
      </SlingButton></span>));
    host.querySelector("button").disabled=disabled;
  };
  const observer=new MutationObserver(update);
  update();observer.observe(native,{attributes:true,attributeFilter:["aria-label","disabled","data-composer-action"]});
  return {unmount(){observer.disconnect();root.unmount();}};
}

// Render the original Farsify list in the browser's top layer. The composer
// intentionally clips its frame, so ordinary z-index cannot expose the list.
function composerAccessOverlay(host){
  let shown=false,frame=0;
  const update=()=>{
    if(!host.isConnected)return;
    const menu=host.querySelector(".glide-select__menu"),trigger=host.querySelector("[role=combobox]");
    if(menu&&trigger&&typeof menu.showPopover==="function"){
      if(!menu.hasAttribute("popover")){
        menu.setAttribute("popover","manual");
        Object.assign(menu.style,{position:"fixed",inset:"auto",margin:"0",minWidth:"0",boxSizing:"border-box"});
      }
      if(!menu.matches(":popover-open"))try{menu.showPopover();}catch{}
      if(menu.matches(":popover-open")){
        const viewport=window.visualViewport;
        const x=viewport?.offsetLeft||0,y=viewport?.offsetTop||0;
        const right=x+(viewport?.width||innerWidth),bottom=y+(viewport?.height||innerHeight);
        const box=trigger.getBoundingClientRect(),width=Math.min(right-x-16,Math.max(box.width,166));
        const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
        menu.style.width=Math.max(0,width)+"px";
        const height=menu.offsetHeight;
        const placeAbove=box.top-y>=height+14||bottom-box.bottom<height+14;
        menu.style.left=clamp(box.right-width,x+8,right-width-8)+"px";
        menu.style.top=clamp(placeAbove?box.top-height-8:box.bottom+8,y+8,bottom-height-8)+"px";
        menu.style.transformOrigin=placeAbove?"bottom right":"top right";
      }
    }
    const now=Boolean(menu?.matches(":popover-open"));
    if(now!==shown){shown=now;document.dispatchEvent(new Event("paastacode:composer-menu"));}
  };
  const queue=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;update();});};
  const observer=new MutationObserver(update);
  observer.observe(host,{childList:true,subtree:true});
  addEventListener("resize",queue,{passive:true});
  addEventListener("scroll",queue,{passive:true,capture:true});
  window.visualViewport?.addEventListener("resize",queue);
  window.visualViewport?.addEventListener("scroll",queue);
  return ()=>{
    observer.disconnect();cancelAnimationFrame(frame);
    removeEventListener("resize",queue);removeEventListener("scroll",queue,true);
    window.visualViewport?.removeEventListener("resize",queue);
    window.visualViewport?.removeEventListener("scroll",queue);
    if(shown)document.dispatchEvent(new Event("paastacode:composer-menu"));
  };
}
export function mountFarsifyAccess(host,native){
  const root=createRoot(host),options=Array.from(native.options,option=>({value:option.value,label:option.textContent}));
  const choose=value=>{
    if(native.disabled||value===native.value||!options.some(option=>option.value===value))return;
    native.value=value;native.dispatchEvent(new Event("change",{bubbles:true}));
  };
  let before="",pendingFocus=false;
  const focus=()=>{
    if(!host.isConnected)return;
    const trigger=host.querySelector("[role=combobox]");
    if(!trigger||trigger.disabled){pendingFocus=true;return;}
    pendingFocus=false;trigger.focus({preventScroll:true});
  };
  const update=()=>{
    const value=native.value,disabled=native.disabled;
    const reduced=document.documentElement.dataset.prefMotion==="reduce"||motionPreference.matches;
    const key=JSON.stringify([value,disabled,reduced]);
    if(key===before)return;before=key;
    flushSync(()=>root.render(<GlideSelect options={options} value={value} onChange={choose} disabled={disabled}
      size="sm" radius={8} placement="top" align="right" menuWidth={155} popDuration={reduced?0:140} glideDuration={reduced?0:140}
      rememberPosition={false} ariaLabel={native.getAttribute("aria-label")||"دسترسی پروژه"}
      accentColor="var(--blue)" surfaceColor="var(--panel,var(--bg))" highlightColor="var(--hover)" textColor="var(--ink)"/>));
    const trigger=host.querySelector("[role=combobox]");
    trigger?.setAttribute("aria-describedby",native.getAttribute("aria-describedby")||"access-description");
    if(pendingFocus&&!disabled){
      pendingFocus=false;
      const active=document.activeElement;
      if(active===document.body||active===document.documentElement||host.contains(active)||active?.closest("#access-toast[hidden]"))focus();
    }
  };
  const motionPreference=matchMedia("(prefers-reduced-motion: reduce)"),observer=new MutationObserver(update);
  update();observer.observe(native,{attributes:true,attributeFilter:["disabled","data-mode"]});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-pref-motion"]});
  motionPreference.addEventListener("change",update);
  const closeOverlay=composerAccessOverlay(host);
  return {focus,unmount(){pendingFocus=false;observer.disconnect();motionPreference.removeEventListener("change",update);root.unmount();closeOverlay();}};
}

export function mountFarsifyModalSelect(host,native){
  const root=createRoot(host),form=native.form;
  if(native.multiple||native.required||native.size>1||native.options.length<2||native.options.length>6||
    Array.from(native.options).some(option=>option.disabled||!option.value))throw Error("Unsupported modal select");
  const options=Array.from(native.options,option=>({value:option.value,label:option.textContent}));
  const label=native.getAttribute("aria-label")||native.labels?.[0]?.textContent?.trim()||"انتخاب";
  function update(){
    const reduced=document.documentElement.dataset.prefMotion==="reduce"||matchMedia("(prefers-reduced-motion: reduce)").matches;
    flushSync(()=>root.render(<GlideSelect options={options} value={native.value} size="md" radius={8} placement="top"
      disabled={native.matches(":disabled")} ariaLabel={label} rememberPosition={false} menuWidth={180}
      popDuration={reduced?0:140} glideDuration={reduced?0:140}
      accentColor="var(--blue)" surfaceColor="var(--panel,var(--bg))" highlightColor="var(--bg)" textColor="var(--ink)"
      onChange={value=>{
        if(native.matches(":disabled")||value===native.value||!options.some(option=>option.value===value))return;
        native.value=value;
        native.dispatchEvent(new Event("input",{bubbles:true}));
        native.dispatchEvent(new Event("change",{bubbles:true}));
      }}/>));
    const trigger=host.querySelector("[role=combobox]");
    for(const attr of ["aria-describedby","aria-invalid"]){
      const value=native.getAttribute(attr);if(value)trigger.setAttribute(attr,value);else trigger.removeAttribute(attr);
    }
  }
  const reset=()=>queueMicrotask(()=>{if(host.isConnected)update();});
  const observer=new MutationObserver(update);
  update();observer.observe(native,{attributes:true,attributeFilter:["disabled","aria-describedby","aria-invalid"]});
  const fieldset=native.closest("fieldset");if(fieldset)observer.observe(fieldset,{attributes:true,attributeFilter:["disabled"]});
  native.addEventListener("change",update);form?.addEventListener("reset",reset);
  return {unmount(){observer.disconnect();native.removeEventListener("change",update);form?.removeEventListener("reset",reset);root.unmount();}};
}

export function mountFarsifyDirectory(host,entries){
  const root=createRoot(host);
  const update=rows=>{
    const elements=rows.map((entry,index)=>({id:"row-"+index,name:entry,type:entry.endsWith("/")?"folder":"file"}));
    flushSync(()=>root.render(<FileTree elements={elements} size="sm" rowPadding={2} corner={0}
      surfaceColor="transparent" textColor="var(--ink)" showGuides={false} autoPreview={false}
      selectedId="" className="pc-directory-file-tree"/>));
    // The read tool returns a snapshot, not an interactive filesystem. No invented
    // folder children, commands or false tab stops. The native list remains available to AT.
    host.querySelectorAll("button").forEach((button,index)=>{
      button.disabled=true;button.tabIndex=-1;button.parentElement.title=rows[index];
    });
  };
  if(!entries.length){root.unmount();throw Error("Empty directory");}
  update(entries);return {update,unmount(){root.unmount();}};
}

export function mountFarsifyToolMark(host,status){
  const root=createRoot(host);
  flushSync(()=>root.render(<StatusMark status={status} size={14} color="var(--blue)" errorColor="var(--danger)" strike={false}/>));
  return {unmount(){root.unmount();}};
}

import SpringCheck from "./vendor/farsify-catalog/spring-check/spring-check.tsx";
export function mountFarsifyFormChoice(host,kind,checked){
 const root=createRoot(host);
 const update=value=>flushSync(()=>root.render(kind==="switch"?
  <SquishSwitch checked={value} width={34} height={19} stretch={0} hoverScale={1}
    colorDuration={120} trackColor="var(--line-strong,var(--muted))" trackOnColor="var(--blue)"
    thumbColor="var(--ink)" thumbOnColor="var(--bg)"/>:
  <SpringCheck checked={value} boxSize={17} boxRadius={5} label={null} strike="none"
    color="var(--ink)" fillColor="var(--blue)" checkColor="var(--bg)"/>));
 update(checked);return {update,unmount(){root.unmount();}};
}

import JellyRadio from "./vendor/farsify-catalog/jelly-radio/jelly-radio.tsx";
export function mountFarsifyQuestionRadios(host,{label,labels,value,onChange}){
 const root=createRoot(host);
 const items=[{value:"0",label:""},...labels.map(row=>({value:row.id,label:<span title={row.description}><bdi>{row.label}</bdi>{row.description&&<small>{row.description}</small>}</span>}))];
 let last=null;
 const update=next=>{if(last===next)return;last=next;flushSync(()=>root.render(
  <JellyRadio ariaLabel={label} items={items} value={next} onChange={onChange} size="sm" gap={5} radius={9}
    chipColor="var(--soft)" activeColor="var(--selected)" textColor="var(--ink)" activeTextColor="var(--ink)" className="pc-question-choices"/>
 ));
  // JellyRadio requires a selected item. Keep its empty state internal and
  // give the first real option keyboard entry until a choice is made.
  const [empty,first]=host.querySelectorAll('button[role="radio"]');
  if(empty){empty.hidden=true;empty.tabIndex=-1;empty.setAttribute("aria-hidden","true");}
  if(next==="0"&&first)first.tabIndex=0;
 };
 update(value);return {update,unmount(){root.unmount();}};
}

export function mountFarsifyDialogDismiss(host,native,label){
 const root=createRoot(host);
 const update=()=>{
  flushSync(()=>root.render(<span className="pa-modal-tap" onPointerDownCapture={e=>e.stopPropagation()}>
   <SlingButton className="pa-modal-sling" size={34} strokeWidth={0} particles={0} tapSends autoPreview={false}
    padColor="transparent" iconColor="var(--ink)" disabled={native.disabled} ariaLabel={label}
    onSend={()=>{if(!native.disabled&&native.isConnected)native.click();}}>
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>
   </SlingButton></span>));
  const button=host.querySelector('button');
  if(!button)throw Error('Missing Farsify dismiss button');
  const hint=button.getAttribute('aria-describedby');
  if(hint)host.querySelector('#'+CSS.escape(hint))?.setAttribute('hidden','');
  button.removeAttribute('aria-describedby');button.disabled=native.disabled;
 };
 const observer=new MutationObserver(update);
 try{update();}catch(e){root.unmount();throw e;}
 observer.observe(native,{attributes:true,attributeFilter:['disabled']});
 return {unmount(){observer.disconnect();root.unmount();}};
}

/* Studio options are rebuilt from verified catalog metadata and project state;
 * no separate provider, billing or generation logic in this adapter. */
export function mountFarsifyStudioSelect(host,native){
  const root=createRoot(host),label=native.getAttribute("aria-label")||"انتخاب";
  let prior="",live=true;
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  function update(){
    if(!live||!host.isConnected)return;
    const reduced=motion.matches||document.documentElement.dataset.prefMotion==="reduce";
    const options=Array.from(native.options,option=>({value:option.value,label:option.textContent.trim()}));
    const disabled=native.matches(":disabled")||!options.length;
    const signature=JSON.stringify([native.value,options,disabled,reduced]);
    if(signature===prior)return;prior=signature;
    flushSync(()=>root.render(<GlideSelect options={options} value={native.value} size="md" radius={8}
      disabled={disabled} ariaLabel={label} rememberPosition={false} menuWidth={180} placement="bottom" align="right"
      popDuration={reduced?0:145} glideDuration={reduced?0:145}
      accentColor="var(--blue)" surfaceColor="var(--panel,var(--bg))" highlightColor="var(--hover)" textColor="var(--ink)"
      onChange={value=>{
        if(native.matches(":disabled")||value===native.value||!Array.from(native.options).some(option=>option.value===value&&!option.disabled))return;
        native.value=value;native.dispatchEvent(new Event("input",{bubbles:true}));native.dispatchEvent(new Event("change",{bubbles:true}));update();
      }}/>));
  }
  let pending=false;
  const schedule=()=>{if(!pending){pending=true;queueMicrotask(()=>{pending=false;update();});}};
  const observer=new MutationObserver(schedule);
  try{update();}catch(error){root.unmount();throw error;}
  observer.observe(native,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["label","disabled","selected","value"]});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-pref-motion"]});
  native.addEventListener("change",schedule);motion.addEventListener("change",schedule);
  const interceptEscape=event=>{if(event.key==="Escape"&&event.defaultPrevented)event.stopPropagation();};
  host.addEventListener("keydown",interceptEscape);

  return {update:schedule,unmount(){
    live=false;observer.disconnect();native.removeEventListener("change",schedule);motion.removeEventListener("change",schedule);host.removeEventListener("keydown",interceptEscape);root.unmount();
  }};
}
