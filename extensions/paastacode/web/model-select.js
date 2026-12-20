let pickerSequence=0;
const normalized=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d]/g," ").replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const makeButton=(text,cls)=>Object.assign(node("button",text,cls),{type:"button"});

// The hidden select remains the source of truth. No new dialog or second focus trap.
export function modelSelect(select,{label,search=false}={}){
  if(select.nextElementSibling?.classList.contains("pa-custom-select"))return;
  const host=node("div","","pa-custom-select"), head=makeButton("","pa-select-trigger");
  const name=node("bdi"), mark=node("span","","pa-select-arrow");
  const menu=node("div","","pa-select-menu"), results=node("div","","pa-select-options"), input=node("input");
  name.dir="auto";head.append(name,mark);mark.setAttribute("aria-hidden","true");head.setAttribute("aria-expanded","false");
  const listId="pa-select-options-"+(++pickerSequence);menu.id=listId;head.setAttribute("aria-controls",listId);
  input.type="search";input.placeholder="جست‌وجو…";input.autocomplete="off";input.setAttribute("aria-label","جست‌وجوی "+label);
  results.setAttribute("role","group");results.setAttribute("aria-label",label);
  if(search)menu.append(input);
  menu.append(results);host.append(head,menu);select.after(host);
  select.dataset.paNativeSelect="true";select.hidden=true;menu.hidden=true;
  const optionText=o=>o?.label||o?.textContent||"انتخاب کن";
  function sync(){
    name.textContent=optionText(select.selectedOptions[0]);
    head.disabled=select.disabled||!select.options.length;
    head.setAttribute("aria-label",label+"، "+name.textContent);
  }
  function hide(focus=false){
    menu.hidden=true;head.setAttribute("aria-expanded","false");
    if(focus)head.focus({preventScroll:true});
  }
  host.addEventListener("pa-close-select",()=>hide(false));
  host.addEventListener("focusout",event=>{if(event.relatedTarget&&!host.contains(event.relatedTarget))hide();});
  function render(){
    const terms=normalized(input.value).trim().split(/\s+/).filter(Boolean);
    const entries=[...select.options].filter(o=>!o.disabled&&!o.hidden&&!o.parentElement.disabled&&terms.every(term=>normalized([optionText(o),o.value,o.dataset.search].join(" ")).includes(term)));
    const chunks=new Map();
    for(const option of entries){
      const group=option.parentElement.tagName==="OPTGROUP"?option.parentElement.label:"";
      if(!chunks.has(group))chunks.set(group,[]);
      chunks.get(group).push(option);
    }
    const parts=[];
    for(const [group,options] of chunks){
      if(group)parts.push(node("p",group,"pa-option-group"));
      for(const option of options){
        const b=makeButton("","pa-select-option");
        const text=node("bdi",optionText(option));text.dir="auto";b.setAttribute("aria-label",optionText(option));
        if(option.dataset.hint){
          const caption=node("span","","pa-select-caption"),note=node("small",option.dataset.hint);
          b.classList.add("pa-has-caption");b.setAttribute("aria-description",option.dataset.hint);
          caption.append(text,note);b.append(caption);
        }else b.append(text);
        const selected=select.selectedIndex===option.index;
        b.setAttribute("aria-pressed",String(selected));
        if(selected){const check=node("span","✓","pa-select-check");check.setAttribute("aria-hidden","true");b.append(check);}
        b.onclick=()=>{
          if(option.disabled||option.hidden||option.parentElement.disabled||select.disabled)return;
          const changed=select.selectedIndex!==option.index;select.selectedIndex=option.index;sync();hide(true);
          if(changed)for(const event of ["input","change"])select.dispatchEvent(new Event(event,{bubbles:true}));
        };
        parts.push(b);
      }
    }
    if(!parts.length)parts.push(node("p","گزینه‌ای پیدا نشد.","pa-select-empty"));
    results.replaceChildren(...parts);
  }
  function show(){
    for(const open of (host.closest(".pa-model-shell")||document).querySelectorAll(".pa-custom-select"))if(open!==host)open.dispatchEvent(new Event("pa-close-select"));
    input.value="";render();menu.hidden=false;head.setAttribute("aria-expanded","true");
    if(search)input.focus({preventScroll:true});else (results.querySelector("[aria-pressed=true]")||results.querySelector("button"))?.focus({preventScroll:true});
    menu.scrollIntoView({block:"nearest"});
  }
  head.onclick=()=>menu.hidden?show():hide(true);
  input.oninput=render;select.addEventListener("change",sync);
  host.onkeydown=event=>{
    if(event.isComposing)return;
    const key=event.key;
    if(menu.hidden){if(event.target===head&&key==="ArrowDown"){event.preventDefault();event.stopPropagation();show();}return;}
    if(key==="Escape"){event.preventDefault();event.stopPropagation();hide(true);return;}
    const bs=[...results.querySelectorAll("button")],current=bs.indexOf(document.activeElement);
    if(key==="Enter"&&event.target===input){event.preventDefault();event.stopPropagation();bs[0]?.click();return;}
    if(key==="ArrowDown"||key==="ArrowUp"){
      event.preventDefault();event.stopPropagation();
      const next=current+(key==="ArrowDown"?1:-1);
      if(next<0&&search)input.focus();else bs[Math.max(0,next)]?.focus();
    }
  };
  sync();return {sync,hide,host,head};
}
