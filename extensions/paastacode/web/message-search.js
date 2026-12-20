import {icon} from "./components.js";

const count=new Intl.NumberFormat("fa-IR-u-nu-latn");
const messageSelector=":scope > article.message.chat-markdown";
const blocks="p,h2,h3,h4,h5,h6,blockquote,ul,ol,.chat-table-scroll";
export const normalizeMessageSearch=value=>value.normalize("NFKC").toLowerCase()
  .replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u064b-\u065f\u0670\u0640\u200c\u200d]/g,"")
  .replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>="۰"?1776:1632))).replace(/\s+/gu," ").trim();
const make=(tag,cls,label)=>{
  const el=document.createElement(tag);el.className=cls;if(label)el.textContent=label;return el;
};
export function mountMessageSearch({heading,viewport,messages,prepare}){
  const toolbar=make("div","thread-message-search");
  toolbar.id="thread-message-search";toolbar.hidden=true;toolbar.setAttribute("role","search");
  toolbar.setAttribute("aria-label","جست‌وجو در پیام‌های گفتگوی فعلی");
  function button(label,glyph,action){
    const b=make("button","thread-search-button");b.type="button";b.title=label;b.setAttribute("aria-label",label);
    b.append(icon(glyph));b.addEventListener("click",action);return b;
  }
  const launcher=button("جست‌وجو در این گفتگو","search",()=>toolbar.hidden?open():close(true));
  launcher.id="thread-search-open";launcher.hidden=true;launcher.setAttribute("aria-controls",toolbar.id);launcher.setAttribute("aria-expanded","false");
  const controls=make("div","thread-search-heading-actions");
  const state=heading.querySelector("#thread-state");
  if(state)controls.append(state);
  controls.append(launcher);heading.append(controls);heading.after(toolbar);
  const input=make("input","thread-search-input");
  input.type="search";input.dir="auto";input.maxLength=200;input.autocomplete="off";input.spellcheck=false;
  input.placeholder="جست‌وجو در پیام‌ها…";input.setAttribute("aria-label","متن جست‌وجو");
  const position=make("output","thread-search-position");position.setAttribute("role","status");position.setAttribute("aria-live","polite");position.setAttribute("aria-atomic","true");
  const actions=make("div","thread-search-actions");
  const previous=button("پیام قبلی","chevron",()=>step(-1));previous.classList.add("thread-search-prev");
  const next=button("پیام بعدی","chevron",()=>step(1));
  actions.append(previous,next,button("بستن جست‌وجو","close",()=>close(true)));
  toolbar.append(input,position,actions);
  let current=null,result=[],scope,index=-1,queued=false,preparing=false,failed=false,request=0;
  const cache=new WeakMap();
  function searchable(row){
    const revision=row.dataset.rendered;
    const previous=cache.get(row);
    if(previous&&revision!==undefined&&previous.revision===revision)return previous;
    const value={revision,texts:[],code:[]};
    for(const child of row.children){
      if(child.matches(blocks))value.texts.push(normalizeMessageSearch(child.textContent));
      else if(child.matches(".chat-code-box"))value.code.push([child,normalizeMessageSearch(child.querySelector("pre code")?.textContent||"")]);
    }
    cache.set(row,value);return value;
  }

  function paint(jump=false){
    current?.classList.remove("thread-search-current");
    current=result[index]||null;current?.classList.add("thread-search-current");
    const text=normalizeMessageSearch(input.value);
    position.textContent=!text?"":current?count.format(index+1)+" از "+count.format(result.length)+" پیام":"پیامی پیدا نشد";
    if(preparing)position.textContent="در حال دریافت پیام‌های قبلی…";
    else if(failed)position.textContent="جست‌وجو در پیام‌های نمایش‌داده‌شده";
    previous.disabled=next.disabled=preparing||result.length<2;
    if(jump&&current){
      const offset=current.getBoundingClientRect().top-viewport.getBoundingClientRect().top;
      viewport.scrollTop+=offset-viewport.clientHeight/3;
      // Use the nearest visible viewport only, leaving the document and keyboard focus untouched.
    }
  }
  function collect(jump=false,reset=false){
    const rows=[...messages.querySelectorAll(messageSelector)];
    launcher.hidden=!rows.length;
    if(!rows.length){close(false);return;}
    if(toolbar.hidden)return;
    if(preparing){paint();return;}
    const query=normalizeMessageSearch(input.value), prior=current?.dataset.message;
    result=query?rows.filter(row=>{
      const {texts,code}=searchable(row);
      return texts.some(text=>text.includes(query))||code.some(([box,text])=>box.dataset.expanded==="true"&&text.includes(query));
    }):[];
    const previousIndex=reset?-1:result.findIndex(row=>row.dataset.message===prior);
    index=previousIndex>=0?previousIndex:result.length?0:-1;
    paint(jump);
  }
  function open(){
    if(launcher.hidden)return;
    toolbar.hidden=false;launcher.setAttribute("aria-expanded","true");input.focus();
    let pending;
    try{pending=prepare?.();}catch{failed=true;}
    if(!pending){collect();return;}
    const token=++request;preparing=true;collect();
    Promise.resolve(pending).then(ok=>{if(token===request)failed=!ok;}).catch(()=>{if(token===request)failed=true;})
      .finally(()=>{if(token===request){preparing=false;collect();}});
  }
  function close(focus){
    if(toolbar.hidden)return;
    request++;preparing=failed=false;toolbar.hidden=true;launcher.setAttribute("aria-expanded","false");input.value="";index=-1;result=[];paint();
    if(focus&&!launcher.hidden)launcher.focus({preventScroll:true});
  }
  function step(delta){
    if(!result.length)return;
    index=(index+delta+result.length)%result.length;paint(true);
  }
  input.addEventListener("input",event=>{if(!event.isComposing)collect(true,true);});
  input.addEventListener("compositionend",()=>collect(true,true));
  toolbar.addEventListener("keydown",event=>{
    if(event.isComposing)return;
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close(true);}
    if(event.target===input&&event.key==="Enter"){event.preventDefault();step(event.shiftKey?-1:1);}
  });
  const refresh=()=>{
    if(queued)return;
    queued=true;queueMicrotask(()=>{queued=false;collect();});
  };
  new MutationObserver(recs=>{if(recs.some(({target})=>!target.closest?.(".tool")))refresh();}).observe(messages,{childList:true,subtree:true,attributes:true,attributeFilter:["data-expanded"]});
  return {setScope(id){if(id===scope)return;scope=id;close(false);launcher.hidden=true;},refresh};
}
