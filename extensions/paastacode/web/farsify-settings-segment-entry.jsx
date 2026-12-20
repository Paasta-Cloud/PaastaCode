import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import RubberSegment from "./vendor/farsify/rubber-segment.tsx";
import "./farsify-settings-segment-skin.css";
export function mountSettingsSegment(host,items,label,onChange,value,reduced=false){
  const root=createRoot(host),options=items.map(([value,label])=>({value,label}));
  const render=(selected,reduce)=>root.render(<RubberSegment aria-label={label} items={options}
    value={selected} onChange={onChange} equalSlots size="sm" inset={3} radius={9} draggable={false}
    trackColor="var(--soft)" thumbColor="var(--selected)" textColor="var(--ink)"
    activeTextColor="var(--ink)" stretch={reduce?0:30} squash={reduce?0:18}/>);
  flushSync(()=>render(value,reduced));
  if(!host.querySelector('[role=radiogroup]'))throw Error("Farsify settings segment unavailable");
  return {update:render};
}

// Native rail buttons own focus, labels, permissions, and switching.
export function mountRailSegment(host,items){
  const root=createRoot(host),options=items.map(value=>({value,label:""}));
  return (value,reduced)=>flushSync(()=>root.render(
    <RubberSegment key={reduced?value:"motion"} items={options} value={value}
      equalSlots size="md" inset={0} radius={8} draggable={false}
      trackColor="transparent" thumbColor="var(--pa-rail-thumb)"
      stretch={reduced?0:19} squash={reduced?0:7}/>
  ));
}
