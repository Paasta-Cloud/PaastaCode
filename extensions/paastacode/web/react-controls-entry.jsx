
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import DiscreteTabs from './vendor/farsify/discrete-tabs.tsx';

const icons=new Map();
function svgIcon(path){
  if(!path)return undefined;
  if(!icons.has(path))icons.set(path,({size})=><svg width={size} height={size} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>);
  return icons.get(path);
}
function FarsifyTabs({items=[],value,onChange,label,disabled=false}){
  const host=React.useRef(null);
  const tabs=items.map(item=>({id:item.value,title:item.label,icon:svgIcon(item.icon)}));
  const buttons=()=>Array.from(host.current?.querySelectorAll('button')||[]);
  React.useLayoutEffect(()=>{
    const group=host.current?.firstElementChild;
    if(group)group.setAttribute('aria-label',label||'بخش‌ها');
    buttons().forEach((button,index)=>{
      button.disabled=disabled||Boolean(items[index]?.disabled);
      button.tabIndex=!button.disabled&&items[index]?.value===value?0:-1;
    });
    if(!buttons().some(button=>button.tabIndex===0)){
      const first=buttons().find(button=>!button.disabled);
      if(first)first.tabIndex=0;
    }
  });
  const select=id=>{if(!disabled&&items.some(item=>item.value===id&&!item.disabled))onChange?.(id);};
  function keyboard(event){
    const controls=buttons(), index=controls.indexOf(event.target);
    if(index<0||disabled)return;
    const rtl=getComputedStyle(event.currentTarget).direction==='rtl';
    const offset={ArrowLeft:rtl?1:-1,ArrowRight:rtl?-1:1,ArrowUp:-1,ArrowDown:1}[event.key];
    if(offset===undefined&&!['Home','End'].includes(event.key))return;
    const enabled=controls.map((button,i)=>button.disabled?-1:i).filter(i=>i>=0);
    if(!enabled.length)return;
    event.preventDefault();
    const next=event.key==='Home'?enabled[0]:event.key==='End'?enabled.at(-1):enabled[(enabled.indexOf(index)+offset+enabled.length)%enabled.length];
    select(items[next].value);
    buttons()[next]?.focus();
  }
  return <div ref={host} data-react-control="discrete-tabs" data-farsify-original="discrete-tabs" onKeyDown={keyboard}>
    <DiscreteTabs className="pc-farsify-tabstrip" tabs={tabs} active={value} onChange={select} size="sm" accent="var(--ink,currentColor)"/>
  </div>;
}
export function mountReactTabs(host,props){
  const root=createRoot(host);
  let live=true;
  const update=value=>{if(live)flushSync(()=>root.render(<FarsifyTabs {...value}/>));};
  update(props);
  return {update,unmount(){if(live){live=false;root.unmount();}}};
}
