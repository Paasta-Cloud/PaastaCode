import {createGlass,supportsBackdropRefraction} from "./vendor/vaso/core/index.ts";

// Decorative hosts avoid reparenting interactive form fields, summary and
// native controls. Only visible surfaces get Vaso's size-aware GPU layer.
const root=document.documentElement;
const contrast=matchMedia("(prefers-reduced-transparency:no-preference) and (forced-colors:none)");
const reduced=matchMedia("(prefers-reduced-motion:reduce)");
const overlay=[
 "dialog[open]:not(.sidebar-page,.settings-embedded)",".context-menu:popover-open",
 "#app-menus",".topbar .pa-header-menu[data-open=true]>div>div:first-child",
 ".glide-select__menu",".pa-select-menu:not([hidden])",".prompt-mentions"
].join(",");
const prominent=[
"#composer","#rail","#conversation #agent-checklist",
 ".workspace>main>.topbar","dialog.sidebar-page[open]>.dialog-heading",
 ".prompt-mentions",".thread-message-search",".glide-select__menu",".pa-select-menu:not([hidden])",
 "body>aside","body>main>header","body>main>footer"
].join(",");
const cards=[
 "#messages .pc-support-card",
 "#messages>.message.user","#empty .pa-starter-action","#empty .suggestions button",
 ".appearance-preview-copy",".media-studio-preview",".media-studio-compose",".media-studio-output",
 ".work-leader",".work-team-message",".aura-evo-card",".cloud-project-item",
 "#tools-page [data-skills]>.integration-row","#tools-page .skill-library-item",
 "#account-overview .usage-quota","#account-overview .usage-more",
 "#workspace-kit .workspace-kit-launchers button","#intro button","#recent-files button"
].join(",");
const selector=overlay+","+prominent+","+cards;
const visible=new Set(),mounted=new Map();
let inventory=new Set(),intersect,mutations,frame=0,highlight;
const supports=()=>root.dataset.prefGlass==="liquid"&&contrast.matches&&supportsBackdropRefraction();
const moving=()=>!reduced.matches&&root.dataset.prefMotion!=="reduce";
const schedule=()=>{if(!frame)frame=requestAnimationFrame(reconcile);};
function remove(node){
 const entry=mounted.get(node);if(!entry)return;
 entry.glass.destroy();entry.host.remove();node.removeAttribute("data-pa-vaso");
 node.removeAttribute("data-pa-vaso-static");
 if(highlight===node)highlight=null;
 mounted.delete(node);
}
function mount(node){
 // Zero-specificity positioning cannot outrank the native split/drawer
 // rules when the window changes width or switches layout.
 if(getComputedStyle(node).position==="static")node.setAttribute("data-pa-vaso-static","");
 const host=document.createElement("span");host.className="pc-vaso-host";host.setAttribute("aria-hidden","true");host.inert=true;
 node.append(host);
 try{
  const sheet=node.matches("#rail,body>aside");
  const controls=node.matches("#composer,.topbar,body>main>header,body>main>footer");
  const glass=createGlass(host,{depth:sheet?1.34:controls?1.08:1.26,
   blur:sheet?3:controls?1.15:1.45,outset:0,dispersion:false,specular:.49,light:312});
  node.setAttribute("data-pa-vaso","");
  mounted.set(node,{host,glass});
 }catch{
  host.remove();
  node.removeAttribute("data-pa-vaso-static");
 }
}
function reconcile(){
 frame=0;if(!supports())return;
 const modal=[...document.querySelectorAll("dialog:modal")].at(-1);
 // Chromium can withhold IntersectionObserver intersections for top-layer
 // dialogs in a native child WebContents. The modal is already constrained
 // to the top layer; qualify its nonempty rendered box directly.
 const current=new Set(visible);
 if(modal?.matches(overlay)&&modal.getClientRects().length&&getComputedStyle(modal).visibility==="visible")current.add(modal);
 const candidates=[...current].filter(el=>el.isConnected&&
   !el.closest(".pc-vaso-host")&&!el.closest("[hidden]")&&(!modal||el===modal||modal.contains(el)));
 const rank=el=>el.matches(overlay)?0:el.matches(prominent)?1:2;
 const ordered=candidates.sort((a,b)=>rank(a)-rank(b));
 const chosen=[];
 for(const node of ordered){
  if(chosen.length>=11)break;
  // Do not sample one glass through another. Unselected items keep the
  // existing themed surface as the lower-cost fallback.
  if(chosen.some(el=>el.contains(node)||node.contains(el)))continue;
  chosen.push(node);
 }
 const next=new Set(chosen);
 for(const node of mounted.keys())if(!next.has(node))remove(node);
 for(const node of next)if(!mounted.has(node))mount(node);
}
function scan(){
 const next=new Set(document.querySelectorAll(selector));
 for(const node of inventory)if(!next.has(node)){intersect.unobserve(node);visible.delete(node);}
 for(const node of next)if(!inventory.has(node))intersect.observe(node);
 inventory=next;schedule();
}
function move(event){
 if(!moving()||event.pointerType==="touch"){clearLight();return;}
 const hovered=event.target instanceof Element?event.target.closest("[data-pa-vaso]"):null;
 if(hovered===highlight)return;
 clearLight();
 if(hovered&&mounted.has(hovered)){
  highlight=hovered;mounted.get(hovered).glass.update({light:"pointer",specular:.7});
 }
}
function clearLight(){
 if(highlight){mounted.get(highlight)?.glass.update({light:312,specular:.49});highlight=null;}
}
function sync(){
 if(!supports()){
  if(intersect){
   intersect.disconnect();mutations.disconnect();intersect=null;mutations=null;
   cancelAnimationFrame(frame);frame=0;visible.clear();inventory.clear();
   document.removeEventListener("pointermove",move);document.removeEventListener("pointerleave",clearLight);
   for(const node of mounted.keys())remove(node);
  }
  delete root.dataset.liquidLenses;
  return;
 }
 if(intersect)return;
 root.dataset.liquidLenses="vaso";
 intersect=new IntersectionObserver(entries=>{
  for(const entry of entries){if(entry.isIntersecting&&inventory.has(entry.target))visible.add(entry.target);else visible.delete(entry.target);}
  schedule();
 },{threshold:0});
 mutations=new MutationObserver(records=>{
  if(records.some(r=>!(r.target instanceof Element&&r.target.closest(".pc-vaso-host"))))scan();
  // Hidden native child WebContents can defer animation frames even after
  // showModal(). Apply sparse dialog transitions at the mutation checkpoint.
  if(records.some(r=>r.attributeName==="open"&&r.target instanceof HTMLDialogElement)){
   cancelAnimationFrame(frame);reconcile();
  }
 });
 mutations.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["open","hidden","data-sidebar-page"]});
 document.addEventListener("pointermove",move,{passive:true});document.addEventListener("pointerleave",clearLight);
 scan();
}
new MutationObserver(records=>{
 if(records.some(r=>r.attributeName==="data-pref-motion"))clearLight();
 sync();
}).observe(root,{attributes:true,attributeFilter:["data-pref-glass","data-pref-motion"]});
contrast.addEventListener("change",sync);reduced.addEventListener("change",clearLight);sync();
