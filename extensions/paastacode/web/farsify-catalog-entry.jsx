import React,{Component,Suspense,useMemo,useState} from "react";
import {createRoot} from "react-dom/client";
import {MotionConfig} from "motion/react";
import {catalog,demos} from "./farsify-catalog-data.js";
class Boundary extends Component{
 state={broken:false};
 static getDerivedStateFromError(){return {broken:true};}
 render(){return this.state.broken?<p role="alert">این پیش‌نمایش باز نشد.</p>:this.props.children;}
}
const categories=[...new Set(catalog.map(x=>x.category))].sort();
const css=new URL("./index.css",import.meta.url).href;
function props(k){
 const sample=<span className="pc-sample">نمونهٔ محلی پاستاکد</span>;
 const samples=[<span className="pc-sample" key="1">اول</span>,<span className="pc-sample" key="2">دوم</span>];
 return ({"lattice-loader":{elapsed:0,showTimer:false,glow:false},"thought-line":{label:"بررسی فایل‌های پروژه…",showTimer:false,shimmer:false},"status-mark":{status:"done",label:"آماده"},"accordion-os":{autoPlay:false,containerHeight:300},"border-glow":{children:sample},"glare-hover":{children:sample},"spotlight-card":{children:sample},"card-swap":{children:samples},carousel:{children:samples},"discrete-tabs":{tabs:[{id:"one",title:"اول"},{id:"two",title:"دوم"}]},"task-list":{defaultTasks:[{id:"1",label:"خواندن فایل‌ها"},{id:"2",label:"نوشتن تست",done:true}]}})[k]||{};
}
function Catalog(){
 const [q,Q]=useState(""),[cat,C]=useState(""),[id,S]=useState(""),[ready,R]=useState(false),[err,E]=useState(false);
 const chosen=catalog.find(x=>x.slug===id),Demo=useMemo(()=>demos[id]?React.lazy(demos[id]):null,[id]);
 const rows=catalog.filter(x=>(!cat||x.category===cat)&&[x.name,x.slug,x.description].some(v=>v?.toLowerCase().includes(q.trim().toLowerCase())));
 return <><link rel="stylesheet" href={css} onLoad={()=>R(true)} onError={()=>E(true)}/><section className="pc-cat" dir="rtl" aria-label="کتابخانهٔ فارسفای"><h2>کتابخانهٔ فارسفای</h2><p>{catalog.length} جزء در فهرست · {Object.keys(demos).length} پیش‌نمایش محلی</p>
 <div className="pc-filter"><label>جست‌وجو<input type="search" dir="auto" value={q} onChange={e=>Q(e.target.value)}/></label><label>دسته<select value={cat} onChange={e=>C(e.target.value)}><option value="">همه</option>{categories.map(x=><option key={x}>{x}</option>)}</select></label></div>
 {err&&<p role="alert">استایل کتابخانه بارگذاری نشد.</p>}
 <div className="pc-cols"><ul role="list" aria-label="کامپوننت‌ها">{rows.map(x=><li key={x.slug} data-catalog-slug={x.slug}><button type="button" aria-pressed={id===x.slug} onClick={()=>S(x.slug)}><bdi>{x.name}</bdi><small>{x.enabled?"پیش‌نمایش":"معرفی"}</small></button></li>)}{!rows.length&&<li role="status">نتیجه‌ای پیدا نشد.</li>}</ul>
 <section className="pc-preview" aria-label="پیش‌نمایش">{chosen?<><h3><bdi>{chosen.name}</bdi></h3><p dir="auto">{chosen.description}</p>{Demo?<div className="pc-demo" key={id} onClickCapture={e=>{if(e.target instanceof Element&&e.target.closest("a"))e.preventDefault();}} onSubmit={e=>e.preventDefault()}>{ready&&<Boundary><MotionConfig reducedMotion="user"><Suspense fallback={<p role="status" data-catalog-loading>در حال بارگذاری…</p>}><Demo {...props(id)}/></Suspense></MotionConfig></Boundary>}</div>:<p>پیش‌نمایش محلی این جزء فعال نیست.</p>}</>:<p>یک جزء را برای دیدن توضیحات یا پیش‌نمایش انتخاب کنید.</p>}</section></div></section></>;
}
export function mountFarsifyCatalog(host){
 const shadow=host.shadowRoot||host.attachShadow({mode:"open"}),mount=document.createElement("div");
 if(shadow.childElementCount)throw Error("Farsify catalog already mounted");
 shadow.append(mount);const root=createRoot(mount);root.render(<Catalog/>);
 let live=true;return {unmount(){if(live){live=false;root.unmount();mount.remove();}}};
}

