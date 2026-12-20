import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {withSearchScope} from "./farsify-command-search-options";
import InputSwitch from "./vendor/farsify/input-switch.tsx";
export function mountCommandSearch(host,{value,onChange,onScope,onSubmit}){
 const root=createRoot(host);let reset;
 function Control(){
   const [query,setQuery]=React.useState(value),[scope,setScope]=React.useState(0);
   reset=()=>{setQuery("");setScope(0);};
   return <InputSwitch className="pc-command-switch" options={withSearchScope}
     activeOption={scope} value={query} onChange={next=>{setQuery(next);onChange(next);}}
     onOptionChange={next=>{setScope(next);onScope(next);}}
     onSubmit={onSubmit} pillColor="var(--soft)" buttonColor="var(--hover)"
     textColor="var(--ink)" buttonTextColor="var(--ink)"
     placeholderColor="var(--muted)"/>;
 }
 flushSync(()=>root.render(<Control/>));
 const input=host.querySelector("input");
 if(!input)throw Error("Farsify command search is unavailable");
 input.setAttribute("aria-label","جست‌وجوی فرمان");
 input.setAttribute("aria-controls","command-list");
 input.addEventListener("keydown",event=>{if(event.key==="Enter"&&(event.isComposing||event.keyCode===229))event.stopPropagation();});
 return {focus:()=>input.focus(),reset:()=>flushSync(reset)};
}
