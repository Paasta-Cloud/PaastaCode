import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {MotionConfig} from "motion/react";
import DiscreteTabs from "./vendor/farsify-catalog/discrete-tabs/discrete-tabs.tsx";
import SpotlightCard from "./vendor/farsify-catalog/spotlight-card/spotlight-card.tsx";
const svg=path=>({size=18})=><svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
const art={
 home:svg("M3 11l9-8 9 8v9H3z M9 20v-6h6v6"),
 files:svg("M3 7a2 2 0 012-2h5l2 2h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"),
 terminal:svg("M3 4h18v16H3z M7 9l3 3-3 3m6 0h4"),
 browser:svg("M3 5h18v14H3z M3 9h18 M6 7h.01 M9 7h.01"),
 plus:svg("M12 5v14M5 12h14"),
 code:svg("m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16"),
 wallet:svg("M4 6h16v13H4z M4 10h16 M16 15h1"),
 arrow:svg("M19 12H5m6-6-6 6 6 6")
};
const rootPref=document.documentElement;
const reduced=()=>rootPref.dataset.prefMotion==="reduce"||matchMedia("(prefers-reduced-motion:reduce)").matches;
export function mountWorkspaceTabs(host,sources,active){
 const pairs=sources.filter(([,button])=>!button.hidden);
 const tabs=pairs.map(([mode,button])=>({id:mode,title:button.getAttribute("aria-label")||button.textContent.trim(),icon:art[mode]}));
 const root=createRoot(host);
 const choose=mode=>pairs.find(([id])=>id===mode)?.[1].click();
 let current=active();
 const render=()=>{
  root.render(<MotionConfig reducedMotion={reduced()?"always":"user"}><DiscreteTabs tabs={tabs} active={current} onChange={choose} accent="var(--blue)" size="sm"/></MotionConfig>);
 };
 flushSync(render);
 const buttons=[...host.querySelectorAll("button")];
 if(buttons.length!==pairs.length){root.unmount();throw Error("Farsify workspace tabs unavailable");}
 // The displayed components retain the existing command and shortcut IDs.
 for(const [index,[mode,source]] of pairs.entries()){
  const id=source.id;source.removeAttribute("id");source.hidden=true;source.dataset.dockSource=mode;
  const replacement=buttons[index];replacement.id=id;replacement.dataset.dockMode=mode;
  replacement.title=source.title;replacement.setAttribute("aria-controls","desk-slot");
 }
 host.dataset.farsify="discrete-tabs";
 const mark=()=>{for(const [index,button] of buttons.entries())button.tabIndex=tabs[index].id===current?0:-1;};
 const now=()=>{current=active();render();mark();};
 const motion=new MutationObserver(now);motion.observe(rootPref,{attributes:true,attributeFilter:["data-pref-motion"]});
 host.addEventListener("keydown",event=>{
  const index=buttons.indexOf(event.target);if(index<0)return;
  const delta=event.key==="ArrowLeft"?1:event.key==="ArrowRight"?-1:0;
  if(!delta&&!["Home","End"].includes(event.key))return;
  event.preventDefault();
  const next=event.key==="Home"?0:event.key==="End"?buttons.length-1:(index+delta+buttons.length)%buttons.length;
  choose(tabs[next].id);buttons[next].focus({preventScroll:true});
 });
 // DiscreteTabs intentionally ignores an already selected tab; the old
 // terminal control is also a toggle, so preserve its second-press action.
 host.addEventListener("click",event=>{
  const terminal=event.target.closest("[data-dock-mode=terminal]");
  if(terminal&&current==="terminal"){event.stopPropagation();choose("terminal");}
 },true);
 mark();return {update:now};
}
export function mountWorkspaceActions(host,actions){
 const root=createRoot(host);
 const render=()=>root.render(actions.map(({id,title,description,run})=>{
  const Icon=art[id],Arrow=art.arrow;
  return <SpotlightCard key={id} className="pc-workspace-action-card" spotlightColor="var(--blue)"
    intensity={reduced()?0:.10} borderGlow={reduced()?0:.30} grain={0} proximity={0} ambient={false} flare={!reduced()}
    data-farsify="spotlight-card">
    <button type="button" onClick={run} aria-label={title} className="pc-workspace-action">
      <span className="pc-workspace-action-icon"><Icon/></span>
      <span className="pc-workspace-action-copy"><strong>{title}</strong><small>{description}</small></span>
      <Arrow size={14}/>
    </button>
  </SpotlightCard>;
 }));
 flushSync(render);
 if(host.querySelectorAll(".pc-workspace-action").length!==actions.length){root.unmount();throw Error("Farsify workspace cards unavailable");}
 const motion=new MutationObserver(render);motion.observe(rootPref,{attributes:true,attributeFilter:["data-pref-motion"]});
}
