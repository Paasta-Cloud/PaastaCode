// The original input remains the only focusable/form control. Farsify draws
// the visible state, and CSS falls back to native until it matches.
const selector='input[type="checkbox"]:not([data-farsify-skip])';
export function watchFarsifyChoices(){
 watchWorkbenchSelects();
 if(typeof IntersectionObserver!=="function")return;
 let module,frame=0;
 const tracked=new Map(),painted=new Map();
 function sync(){
  frame=0;
  for(const [input,entry] of painted){
   if(!input.isConnected)continue;
   const state=input.checked?"yes":"no";
   if(entry.state!==state){entry.control.update(input.checked);entry.state=state;entry.wrap.dataset.pcChecked=state;}
  }
 }
 function requestSync(){if(!frame)frame=requestAnimationFrame(sync);}
 function decorate(input){
  if(painted.has(input)||painted.size>=64||!input.isConnected||input.closest(".desktop-follow-edits"))return;
  const wrap=document.createElement("span"), visual=document.createElement("span");
  wrap.className="pc-form-choice";wrap.dataset.pcChoice=input.getAttribute("role")==="switch"?"switch":"checkbox";
  wrap.dataset.pcChecked=input.checked?"yes":"no";visual.className="pc-form-choice-drawing";visual.inert=true;visual.setAttribute("aria-hidden","true");
  input.before(wrap);wrap.append(input,visual);
  try{
   const control=module.mountFarsifyFormChoice(visual,wrap.dataset.pcChoice,input.checked);
   painted.set(input,{wrap,control,state:wrap.dataset.pcChecked});
  }catch{wrap.replaceWith(input);}
 }
 const seen=new IntersectionObserver(entries=>{
  const ready=entries.filter(entry=>entry.isIntersecting).map(entry=>entry.target);
  if(!ready.length)return;
  if(module){for(const input of ready)decorate(input);return;}
  import("./farsify-activity.js").then(next=>{module=next;for(const input of ready)decorate(input);}).catch(()=>{});
 });
 function discover(root){
  if(root.nodeType!==1&&root.nodeType!==9)return;
  const values=[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)];
  for(const field of values)if(!tracked.has(field)&&!field.closest(".desktop-follow-edits")){
   tracked.set(field,true);seen.observe(field);
  }
 }
 discover(document);
 const observer=new MutationObserver(records=>{
  for(const record of records)for(const child of record.addedNodes)discover(child);
  for(const [field] of tracked)if(!field.isConnected){
   seen.unobserve(field);tracked.delete(field);
   const item=painted.get(field);if(item){item.control.unmount();painted.delete(field);}
  }
  requestSync();
 });
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["checked","disabled","open"]});
 for(const type of ["input","change","click","focusin","reset"])document.addEventListener(type,requestSync,true);
}

/* Only opted-in plain option lists get GlideSelect. Native values and change
   handlers stay authoritative; unsupported options remain native. */
function watchWorkbenchSelects(){
 const selector='select[data-farsify-field]';
 let frame=0,bundle;
 const tracked=new Map();
 const supports=select=>{
  const options=[...select.options];
  return !select.multiple&&options.length>=2&&options.length<=32&&options.every(o=>!o.disabled&&!o.hidden&&o.parentElement===select)&&new Set(options.map(o=>o.value)).size===options.length;
 };
 function intend(){if(!frame)frame=requestAnimationFrame(sync);}
 function drop(select,entry){
  if(!entry.host)return;
  entry.control?.unmount();entry.host.remove();entry.host=entry.control=null;
  select.hidden=false;delete select.dataset.farsifyMounted;
 }
 function sync(){
  frame=0;
  for(const [select,entry] of tracked){
   if(!select.isConnected){drop(select,entry);entry.observer.disconnect();tracked.delete(select);continue;}
   if(!supports(select)){drop(select,entry);continue;}
   if(entry.control){entry.control.update();continue;}
   if(entry.pending||select.hidden||!select.getClientRects().length)continue;
   entry.pending=true;
   bundle??=import("./farsify-activity.js").catch(()=>null);
   void bundle.then(api=>{
    if(!api?.mountFarsifyStudioSelect||!select.isConnected||select.hidden||!supports(select)||!select.getClientRects().length)return;
    const host=document.createElement("span");host.className="pa-workbench-select";host.dataset.farsify="glide-select";
    const restore=document.activeElement===select;
    select.after(host);
    try{
     entry.control=api.mountFarsifyStudioSelect(host,select);
     entry.host=host;select.hidden=true;select.dataset.farsifyMounted=true;
     if(restore)host.querySelector('[role=combobox]')?.focus({preventScroll:true});
    }catch{host.remove();}
   }).finally(()=>{entry.pending=false;});
  }
 }
 function watch(root){
  if(!root.querySelectorAll)return;
  const found=[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)];
  for(const select of found){
   if(tracked.has(select))continue;
   const observer=new MutationObserver(intend);
   observer.observe(select,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["label","disabled","selected","value","hidden"]});
   tracked.set(select,{observer});
  }
 }
 watch(document);
 const discovery=new MutationObserver(records=>{
  const before=tracked.size;
  let relevant=false;
  for(const event of records){
   for(const child of event.addedNodes)watch(child);
   if(event.type==="attributes")for(const select of tracked.keys()){
    if(event.target===select||event.target.contains(select)){relevant=true;break;}
   }
  }
  if(relevant||before!==tracked.size||[...tracked.keys()].some(select=>!select.isConnected))intend();
 });
 discovery.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","open"]});
 for(const type of ["change","focusin","click","keydown","pa-select-sync"])document.addEventListener(type,intend,true);
 intend();
}
