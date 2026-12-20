export async function writeTranscriptText(text,event){
 if(!event?.isTrusted||event.type!=="click"||typeof text!=="string"||!text.length)return false;
 try{if(await window.paastacodeDesktop?.copyTranscriptText?.(text))return true;}catch{/* Safe clipboard fallback. */}
 try{
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}
 }catch{/* Preserve the explicit gesture with the legacy browser fallback where available. */}
 if(!navigator.userActivation?.isActive||!document.queryCommandSupported?.("copy"))return false;
 const active=document.activeElement,selection=getSelection();
 const ranges=selection?Array.from({length:selection.rangeCount},(_,i)=>selection.getRangeAt(i).cloneRange()):[];
 const field=document.createElement("textarea");
 field.className="pc-copy-fallback";field.readOnly=true;field.tabIndex=-1;field.value=text;
 (active?.closest("dialog[open]")||document.body).append(field);
 try{
  field.focus({preventScroll:true});field.select();
  return document.execCommand("copy")===true;
 }catch{return false;}
 finally{
  field.remove();if(active instanceof HTMLElement&&active.isConnected)active.focus({preventScroll:true});
  if(selection&&ranges.length){selection.removeAllRanges();for(const range of ranges)selection.addRange(range);}
 }
}
let load;
function loadControl(){
 if(!load){
  const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("./farsify-transcript-copy.css",import.meta.url);
  const loaded=new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject;});document.head.append(css);
  load=Promise.all([loaded,import("./farsify-transcript-copy.js")])
   .then(([,controls])=>controls).catch(()=>{css.remove();return null;});
 }
 return load;
}
export function enhanceTranscriptCopy(native,copy){
 if(!("customElements" in window)||typeof copy!=="function")return;
 if(!customElements.get("pc-farsify-copy")){
  const hosts=new WeakMap();
  const observer=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){
    observer.unobserve(entry.target);hosts.get(entry.target)?.activate();
   }
  }):null;
  customElements.define("pc-farsify-copy",class extends HTMLElement{
   connectedCallback(){
    if(!this.native||this.mount)return;
    if(observer){hosts.set(this.native,this);observer.observe(this.native);}
    else this.activate();
   }
   disconnectedCallback(){
    queueMicrotask(()=>{
     if(this.isConnected)return;
     observer?.unobserve(this.native);hosts.delete(this.native);
     if(this.mount){this.mount();this.mount=null;}
    });
   }
   async activate(){
    if(this.mount||this.pending)return;this.pending=true;
    const controls=await loadControl();this.pending=false;
    if(!controls||!this.isConnected||!this.native?.isConnected)return;
    const focused=document.activeElement===this.native;
    try{
     this.hidden=false;
     this.mount=controls.mountTranscriptCopy(this,this.native.getAttribute("aria-label")||this.native.textContent,this.copy);
     this.native.dataset.pcCopyReplaced="true";
     this.dataset.farsify="save-button";
     if(focused)this.querySelector("button")?.focus({preventScroll:true});
    }catch{this.hidden=true;}
   }
  });
 }
 const host=document.createElement("pc-farsify-copy");host.hidden=true;host.native=native;host.copy=copy;
 native.before(host);
}
