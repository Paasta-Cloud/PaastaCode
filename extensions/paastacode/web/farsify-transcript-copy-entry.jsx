import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {SaveButton} from "./vendor/farsify/save-button.tsx";
export function mountTranscriptCopy(host,label,copy){
 const root=createRoot(host);
 let gesture;
 function capture(event){
  if(!event.isTrusted||!event.target.closest("button"))return;
  gesture=event;setTimeout(()=>{if(gesture===event)gesture=undefined;},0);
 }
 try{
  flushSync(()=>root.render(<span className="pc-copy-with-glyph"><svg className="pc-copy-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg><SaveButton className="pc-copy-original" ariaLabel={label}
    idleLabel="کپی" loadingLabel="کپی…" successLabel={"کپی\u00a0شد"} successMs={1200}
    backgroundColor="var(--soft)" textColor="var(--ink)" successColor="var(--success)"
    onSave={async()=>{const click=gesture;gesture=undefined;if(!await copy(click))throw Error("Copy unavailable");}}/></span>));
  const button=host.querySelector("button");
  if(!button)throw Error("Missing Farsify copy action");
  // The upstream handler still rejects repeated activation; keep the focused
  // button in the tab order while it shows its loading/success label.
  const keepFocusable=new MutationObserver(()=>{if(button.disabled)button.disabled=false;});
  host.addEventListener("click",capture,true);
  keepFocusable.observe(button,{attributes:true,attributeFilter:["disabled"]});
  return ()=>{host.removeEventListener("click",capture,true);keepFocusable.disconnect();root.unmount();};
 }catch(error){root.unmount();throw error;}
}
