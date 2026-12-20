import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import SquishSwitch from "./vendor/farsify/squish-switch.tsx";
import "./farsify-workspace-switch-skin.css";
export function mountWorkspaceFollowSwitch(host,input,label){
  function Follow(){
    const [checked,setChecked]=React.useState(input.checked);
    React.useEffect(()=>{
      const sync=()=>setChecked(input.checked);
      input.addEventListener("change",sync);return ()=>input.removeEventListener("change",sync);
    },[]);
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return <SquishSwitch label={label} ariaLabel={label} checked={checked} width={37}
      height={22} radius={11} speed={65} hoverScale={reduced?1:1.035}
      trackColor="var(--line)" trackOnColor="var(--blue)" thumbColor="var(--muted)"
      thumbOnColor="var(--bg)" onChange={next=>{input.checked=next;setChecked(next);}}/>;
  }
  const root=createRoot(host);flushSync(()=>root.render(<Follow/>));
}
