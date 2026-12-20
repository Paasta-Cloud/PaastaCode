import {openCodeModelPicker} from './model-dialog.js';
import {studioText,uiLocale} from './locale.js';
// Native adaptation of VibeFarsi's PromptInput and FarsiUI's RTL dialog patterns.
// Sources and MIT notices: ../THIRD_PARTY_NOTICES.md and ../licenses/.
export function promptInput(textarea){
  const resize=()=>{textarea.style.height="auto";textarea.style.height=Math.min(textarea.scrollHeight,260)+"px";};
  textarea.addEventListener("input",resize);
  resize();return resize;
}
// DOM port of VibeFarsi Select: keep the native value, validity and form
// semantics; open a shared RTL picker for the options.
// https://vibefarsi.ir/r/components/select.json (MIT)
export function enhanceSelects(root=document){
  const selects=root.matches?.('select')?[root]:root.querySelectorAll('select');
  for(const select of selects){
    if(select.hidden||select.dataset.paNativeSelect==='true'||select.multiple||select.size>1||select.parentElement.classList.contains('vf-select'))continue;
    select.setAttribute('aria-haspopup','dialog');
    const wrapper=document.createElement('span');wrapper.className='vf-select';
    select.before(wrapper);wrapper.append(select,icon('chevron'));
  }
}
// The native input still opens the OS picker and owns validation / selection.
export function enhanceFiles(root=document){
  const selector='input[type=file]:not([hidden])'
  const fields=root.matches?.(selector)?[root]:root.querySelectorAll(selector)
  for(const field of fields){
    if(field.parentElement.classList.contains('file-control'))continue
    const box=document.createElement('span'),face=document.createElement('span'),details=document.createElement('bdi')
    const directory=field.hasAttribute('webkitdirectory')
    const pickerText=directory?'انتخاب پوشه':'انتخاب فایل'
    box.className='file-control'
    face.className='file-control-action'
    face.setAttribute('aria-hidden','true')
    face.append(icon(directory?'folder':'attach'),pickerText)
    details.className='file-control-name'
    details.dir='auto'
    details.setAttribute('aria-hidden','true')
    if(!field.getAttribute('aria-label')&&!field.labels?.length)field.setAttribute('aria-label',pickerText)
    field.before(box);box.append(field,face,details)
    const update=()=>{
      if(!field.files?.length){details.textContent=directory?'پوشه‌ای انتخاب نشده':'فایلی انتخاب نشده';box.removeAttribute('title');return}
      const first=field.files[0]
      details.textContent=directory&&first.webkitRelativePath?first.webkitRelativePath.split('/')[0]:
        field.files.length===1?first.name:field.files.length.toLocaleString('fa-IR-u-nu-latn')+' فایل'
      box.title=details.textContent
    }
    field.addEventListener('change',()=>queueMicrotask(update))
    field.form?.addEventListener('reset',()=>queueMicrotask(update))
    update()
  }
}
export function labelDialog(dialog){
  // Escape must never reuse consent from a previous submission of this dialog.
  dialog.addEventListener("cancel",()=>{dialog.returnValue="cancel";});
  const title=dialog.querySelector("h2"),description=dialog.querySelector("p");
  if(title){title.id||=dialog.id+"-title";dialog.setAttribute("aria-labelledby",title.id);}
  if(description){description.id||=dialog.id+"-description";dialog.setAttribute("aria-describedby",description.id);}
  dialog.addEventListener("click",event=>{
    if(event.target!==dialog||dialog.dataset.busy==='true')return;
    const r=dialog.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close("cancel");
  });
}
// Decorative UI symbols share one grid; the adjacent Persian text is the accessible label.
export function icon(name){
const paths={toolbox:"M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M9 8V5h6v3 M3 13h18 M9 12v3 M15 12v3",more:"M5 12h.01 M12 12h.01 M19 12h.01",document:"M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6",alert:"M12 3 2 20h20z M12 9v4m0 4h.01",textWrap:"M3 5h18M3 11h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 17h5",check:"m5 12 4 4L19 6",edit:"M4 20l4-.8L20 7l-4-4L4 15z M13 6l4 4",trash:"M4 6h16M9 6V3h6v3m3 0-1 14H7L6 6m4 4v6m4-6v6",selectAll:"M4 4h16v16H4z m4 8 3 3 5-6",clearSelection:"M4 4h16v16H4z m5 5 6 6m0-6-6 6",spark:"M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4L12 2z",sliders:"M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-5 0v6",mic:"M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3",plus:"M12 4v16M4 12h16",user:"M8 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0M4 21a8 7 0 0 1 16 0",copy:"M8 8h13v13H8z M15 5V3H3v12h2",paste:"M9 5H5v16h14V5h-4 M9 3h6v4H9z M9 12h6m-6 4h4",cut:"M8 8l13 13M8 16 21 3M8 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0",undo:"M4 10h10a6 6 0 0 1 6 6v3M4 10l5-5m-5 5 5 5",terminal:"M3 4h18v16H3z M6 9l3 3-3 3m6 0h5",panel:"M3 4h18v16H3z M15 4v16 M18 8v.1 M18 12v.1",branch:"M6 3v12m3-2a8 8 0 0 0 9-7M6 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6m12-13a3 3 0 1 0 0 6 3 3 0 1 0 0-6",media:"M3 4h18v16H3z M3 18l6-6 4 4 4-6 4 6 M8 8h.1",book:"M4 4h7a3 3 0 0 1 3 3v14a3 3 0 0 0-3-3H4zM14 7a3 3 0 0 1 3-3h4v14h-4a3 3 0 0 0-3 3",close:"m6 6 12 12M6 18 18 6",arrowUp:"M12 19V5m-6 6 6-6 6 6",chevron:"m6 9 6 6 6-6",wallet:"M4 5h16v14H4zM4 10h16m-5 4h2",attach:"M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8m-5 9 6-6",folder:"M3 7h7l2 2h9v11H3z M3 7V4h6l2 3",cloud:"M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-2 5 5 0 0 0 0 10",deploy:"M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6",import:"M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5",devices:"M3 4h14v12H3zM7 20h6m-3-4v4M19 9h3v12h-6v-3",update:"M20 7a8 8 0 1 0 0 10M20 3v5h-5",sun:"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",moon:"M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11",save:"M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8",search:"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6",chat:"M3 4h18v13H8l-5 4z",code:"m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18"};
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("class","ui-icon");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.6");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
  const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",paths[name]||paths.code);svg.append(path);return svg;
}
let contextComponent;
export function contextMenu(event,items,{kind}={}){
  const menu=document.createElement("div");
  menu.popover="auto";menu.className="context-menu";menu.dir="rtl";menu.setAttribute("role","menu");
  const field=editableTarget(event.target);
  const previous=field||document.activeElement,rows=[];
  let interacted=false,engaged=false,mount;
  const quick=kind==="workspace";
  if(quick){
    menu.dataset.contextKind="workspace";
    menu.setAttribute("aria-label","دسترسی سریع");
  }
  for(const [name,label,run,shortcut] of items){
    if(!run&&!shortcut)continue;
    const button=document.createElement("button"),title=document.createElement("span");
    button.type="button";button.setAttribute("role","menuitem");button.disabled=!run;title.textContent=label;
    const glyph=icon(name);
    button.append(glyph,title);
    rows.push({id:String(rows.length),name,label,enabled:Boolean(run),shortcut,glyph:glyph.querySelector("path").getAttribute("d"),button});
    if(shortcut){const key=document.createElement("kbd");key.dir="ltr";key.textContent=shortcut;key.setAttribute("aria-hidden","true");button.append(key);}
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      interacted=true;menu.hidePopover();previous?.focus({preventScroll:true});void run();
    };
    menu.append(button);
  }
  if(!menu.childElementCount)return;
  if(quick){
    const heading=document.createElement("div");
    heading.className="pa-context-heading";heading.setAttribute("aria-hidden","true");heading.textContent="دسترسی سریع";
    menu.prepend(heading);
  }
  event.preventDefault();
  const activeItems=()=>[...menu.querySelectorAll("button[role=menuitem]:enabled")];
  const restore=()=>{if(previous?.isConnected)previous.focus({preventScroll:true});};
  menu.onpointerdown=()=>{engaged=true;};
  menu.onkeydown=e=>{
    engaged=true;
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();interacted=true;menu.hidePopover();restore();return;}
    if(!["ArrowUp","ArrowDown","Home","End","Tab"].includes(e.key))return;
    if(e.key==="Tab"){menu.hidePopover();return;}
    e.preventDefault();
    const rows=activeItems(),at=rows.indexOf(document.activeElement);
    const next=e.key==="Home"?0:e.key==="End"?rows.length-1:(at+(e.key==="ArrowUp"?-1:1)+rows.length)%rows.length;
    rows[next]?.focus({preventScroll:true});
  };
  menu.ontoggle=e=>{if(e.newState==="closed"){if(!interacted&&menu.contains(document.activeElement))restore();mount?.unmount();menu.remove();}};
  const host=event.target.closest?.("dialog")||document.body;host.append(menu);menu.showPopover();
  const rect=event.target.getBoundingClientRect?.(),keyboard=!event.clientX&&!event.clientY;
  const x=keyboard?(rect?.left||6):event.clientX,y=keyboard?(rect?.bottom||6):event.clientY;
  function position(){
    menu.style.left=Math.max(6,Math.min(x,innerWidth-menu.offsetWidth-7))+"px";
    menu.style.top=Math.max(6,Math.min(y,innerHeight-menu.offsetHeight-7))+"px";
  }
  position();
  if(quick||keyboard||!event.button){const first=activeItems()[0];if(first)first.focus({preventScroll:true});}
  contextComponent??=import("./farsify-header-menu.js").catch(()=>null);
  void contextComponent.then(module=>{
    const cssReady=[...document.styleSheets].some(sheet=>sheet.href&&new URL(sheet.href).pathname.endsWith("/farsify-header-menu.css"));
    if(engaged||!menu.matches(":popover-open")||!module?.mountFarsifyContextMenu||!cssReady)return;
    const active=rows.find(row=>row.button===document.activeElement);
    const component=document.createElement("div");
    try{
      mount=module.mountFarsifyContextMenu(component,rows,(id)=>rows.find(row=>row.id===id)?.button.click(),{kind});
      for(const row of rows)row.button.remove();
      menu.append(component);menu.dataset.farsify="pop-menu";position();
      if(active)[...activeItems()].find(button=>button.dataset.contextId===active.id)?.focus({preventScroll:true});
    }catch{/* Instant native fallback stays available. */}
  });
}

export function editableTarget(target){
  const selected=target.closest?.("textarea,input,[contenteditable=true],[contenteditable=plaintext-only]");
  if(selected?.matches("input")&&!["text","search","url","tel","email","password"].includes(selected.type))return null;
  return selected||null;
}
export function editMenuKey(event,handler){
  if(event.defaultPrevented||event.isComposing||!(event.key==="ContextMenu"||event.shiftKey&&event.key==="F10")||!editableTarget(event.target))return;
  event.preventDefault();handler(event.target);
}
export function textActions(target,paste){
  const field=editableTarget(target);
  const selection=getSelection();
  if(!field)return [["copy","کپی",selection?.toString()&&(()=>document.execCommand("copy"))]];
  const isText=field.matches("textarea,input"),password=field.type==="password";
  const selected=isText?typeof field.selectionStart==="number"&&field.selectionStart!==field.selectionEnd:!!selection?.toString()&&field.contains(selection.anchorNode)&&field.contains(selection.focusNode);
  const writable=!field.disabled&&!field.readOnly;
  const edit=cmd=>()=>{if(!field.isConnected)return;field.focus({preventScroll:true});document.execCommand(cmd);};
  const key=(value)=>/Mac/i.test(navigator.platform)?"⌘"+value:"Ctrl+"+value;
  const canEdit=cmd=>writable&&(document.activeElement!==field||document.queryCommandEnabled(cmd));
  const insert=paste||navigator.clipboard?.readText&&(async()=>{
    try{const value=await navigator.clipboard.readText();if(field.isConnected&&document.activeElement===field)document.execCommand("insertText",false,value);}
    catch{/* Clipboard access remains governed by the browser permission prompt. */}
  });
  return [
    ["undo","واگرد",canEdit("undo")&&edit("undo"),key("Z")],
    ["redo","انجام دوباره",canEdit("redo")&&edit("redo"),key("Shift+Z")],
    ["cut","برش",selected&&!password&&writable&&edit("cut"),key("X")],
    ["copy","کپی",selected&&!password&&edit("copy"),key("C")],
    ["paste","چسباندن",writable&&insert&&(()=>{field.focus({preventScroll:true});return insert();}),key("V")],
    ["trash","حذف",selected&&writable&&edit("delete"),"Del"],
    ["selectAll","انتخاب همه",!field.disabled&&edit("selectAll"),key("A")],
  ];
}

export function estimateText(text){
  // Rough multilingual comparison, independent of any provider tokenizer.
  const persian=(text.match(/[\u0600-\u06ff]/g)||[]).length
  return Math.ceil(persian/2+(text.length-persian)/4)
}

export function picker(select,models,profile,estimateProject,pricing,quota,capabilities){
  if(["model","execution-model"].includes(select.id))return openCodeModelPicker(select,models,{icon,labelDialog,profile,estimateProject,pricing,quota,capabilities});
  const media=select.dataset.modelPicker==="media",trigger=document.activeElement,dialog=document.createElement("dialog");
  dialog.className=media?"picker model-menu media-model-menu":"picker simple-picker";
  dialog.innerHTML='<header><h2></h2><button type="button" aria-label="بستن"></button></header>'+
    '<div class="picker-search"><input type="search" dir="auto" autofocus placeholder="جست‌وجو…" aria-label="جست‌وجو"></div><div class="options"></div>';
  const label=select.getAttribute("aria-label")||[...select.labels||[]].map(node=>Array.from(node.childNodes).filter(child=>!child.matches?.(".vf-select, select")).map(child=>child.textContent.trim()).join(" ").trim()).filter(Boolean)[0];
  dialog.id="select-picker-"+crypto.randomUUID();
  dialog.querySelector("h2").textContent=media?studioText("انتخاب مدل ")+select.dataset.modelKind:label||"انتخاب گزینه";
  const close=dialog.querySelector("header button"),search=dialog.querySelector("input"),list=dialog.querySelector(".options");
  if(media){close.setAttribute("aria-label",studioText("بستن"));search.setAttribute("aria-label",studioText("جست‌وجو"));}
  close.append(icon("close"));close.onclick=()=>dialog.close();
  dialog.querySelector(".picker-search").prepend(icon("search"));
  const searchable=media||select.options.length>6;
  search.parentElement.hidden=!searchable;
  if(!searchable){search.autofocus=false;close.autofocus=true;}
  let mediaProvider,mediaCategory,mediaCount,mediaReset,mediaBasis,mediaUse="all";
  const mediaUseButtons=new Map();
  const useOptions=Object.freeze({
    all:studioText("همه"),low:studioText("ارزان‌ترین"),high:studioText("گران‌ترین"),value:studioText("اقتصادی"),
    content:studioText("تولید محتوا"),anime:studioText("انیمه"),"3d":studioText("سه‌بعدی"),real:studioText("واقع‌گرایانه"),
  });
  const priceUse=()=>["low","high","value"].includes(mediaUse);
  const mediaFilterViews=[];
  if(media){
    search.placeholder=studioText("نام، شناسه یا ارائه‌دهنده…");
    const filter=document.createElement("div");filter.className="media-picker-filters";
    filter.setAttribute("role","group");filter.setAttribute("aria-label",studioText("فیلتر مدل‌ها"));
    const grid=document.createElement("div");grid.className="media-picker-filter-grid";
    const selected=[...select.options].filter(o=>!o.disabled&&!o.hidden&&o.value);
    const quick=document.createElement("div");quick.className="media-picker-quick";
    quick.setAttribute("role","group");quick.setAttribute("aria-label",studioText("دسته‌بندی بر اساس هزینه یا سبک"));
    for(const [key,text] of Object.entries(useOptions)){
      const chip=document.createElement("button");
      chip.type="button";chip.dataset.mediaUse=key;chip.textContent=text;
      chip.setAttribute("aria-pressed",String(key===mediaUse));
      chip.onclick=()=>{mediaUse=key;render();};mediaUseButtons.set(key,chip);quick.append(chip);
    }
    const field=(title,key,all)=>{
      const label=document.createElement("label"),control=document.createElement("select");
      label.textContent=title;control.dataset.mediaFilter=key;control.dataset.paNativeSelect="true";control.setAttribute("aria-label",title);control.add(new Option(all,""));
      for(const value of [...new Set(selected.map(o=>o.dataset[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,uiLocale())))control.add(new Option(value,value));
      label.append(control);grid.append(label);return control;
    };
    mediaProvider=field(studioText("ارائه‌دهنده"),"provider",studioText("همه"));
    mediaCategory=field(studioText("دسته"),"category",studioText("همه"));
    const clear=mediaReset=document.createElement("button");clear.type="button";clear.textContent=studioText("پاک کردن فیلترها");
    clear.onclick=()=>{mediaUse="all";mediaProvider.value="";mediaCategory.value="";search.value="";render();for(const view of mediaFilterViews)view.update();search.focus();};
    filter.append(quick,grid);
    mediaCount=document.createElement("p");mediaCount.className="media-picker-count";mediaCount.setAttribute("role","status");
    if(select.dataset.listingOnly==="true"){
      const note=document.createElement("p");note.className="media-picker-listing-note";
      note.textContent=studioText("دسته‌ها از نام منتشرشدهٔ مدل‌اند؛ امکانات، سرعت و هزینه بدون اتصال تأیید نمی‌شوند.");
      list.before(note);
    }
    const basis=mediaBasis=document.createElement("p");basis.className="media-picker-basis";basis.textContent=studioText("مبالغ به تومان؛ جزئیات را روی مبلغ ببین.");
    const summary=document.createElement("div");summary.className="media-picker-list-head";
    summary.append(mediaCount,basis,clear);
    const toolbar=document.createElement("section");toolbar.className="media-picker-toolbar";
    dialog.querySelector("header").after(toolbar);
    toolbar.append(search.parentElement,filter);
    list.after(summary);
    mediaProvider.onchange=mediaCategory.onchange=render;
  }
  const clean=value=>value.normalize("NFKC").toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d]/g," ");
  function render(){
    list.replaceChildren();const rows=[],needle=clean(search.value.trim()).split(/\s+/);
    const comparable=new Map();
    if(media&&priceUse()){
      for(const option of select.options){
        if(!option.value||option.disabled||option.hidden||option.parentElement.disabled)continue;
        const quote=select.mediaComparable?.(option.value);
        if(Number.isFinite(quote?.total)&&quote.total>=0)comparable.set(option.value,quote);
      }
    }
    const sortedCosts=[...comparable.values()].map(q=>q.total).sort((a,b)=>a-b);
    const economicCutoff=sortedCosts[Math.ceil(sortedCosts.length/3)-1];
    if(mediaBasis){
      if(priceUse())mediaBasis.textContent=sortedCosts.length
        ? [...comparable.values()][0].basis+(mediaUse==="value"?studioText(" · یک‌سوم کم‌هزینه‌تر"):studioText(" · فقط قیمت‌های قابل‌مقایسه"))
        : studioText("برای تنظیمات فعلی قیمت هم‌سطح پیدا نشد.");
      else if(mediaUse==="3d")mediaBasis.textContent=studioText("پیشنهاد برای ظاهر سه‌بعدی در تصویر یا ویدیو؛ نه فایل سه‌بعدی.");
      else if(mediaUse!=="all")mediaBasis.textContent=studioText("پیشنهاد سبک بر اساس نمونه‌های منتشرشده؛ نه رتبهٔ کیفیت.");
      else mediaBasis.textContent=studioText("هزینه و مبنای هر خروجی کنار نام مدل است.");
      for(const [key,chip] of mediaUseButtons)chip.setAttribute("aria-pressed",String(key===mediaUse));
    }
    for(const option of select.options){
      const parentGroup=option.parentElement.tagName==="OPTGROUP"?option.parentElement.label:"";
      const provider=media?(option.dataset.provider||""):"",category=media?(option.dataset.category||parentGroup):parentGroup;
      const tags=media?(select.mediaStyleTags?.(option.value)||[]):[];
      const quote=comparable.get(option.value);
      if(media&&mediaUse!=="all"&&(priceUse()?(!quote||mediaUse==="value"&&quote.total>economicCutoff):!tags.includes(mediaUse)))continue;
      const group=media&&mediaUse!=="all"?useOptions[mediaUse]:category;
      if(option.hidden||option.parentElement.disabled||media&&(option.disabled||!option.value||
        mediaProvider.value&&provider!==mediaProvider.value||mediaCategory.value&&category!==mediaCategory.value)||
        !needle.every(word=>clean([option.label,option.value,parentGroup,category,provider,...tags.map(tag=>useOptions[tag])].join(" ")).includes(word)))continue;
      const row=document.createElement("button"),name=document.createElement("bdi"),check=document.createElement("span");
      row.type="button";row.disabled=option.disabled;row.setAttribute("aria-pressed",String(option.selected));
      name.textContent=(media&&option.dataset.modelDisplay)||option.label;name.dir="auto";
      check.className="picker-check";check.setAttribute("aria-hidden","true");row.append(name,check);
      let item=row;
      if(media){
        row.dataset.mediaChoice='';
        const badge=select.renderProviderBadge?.(option.dataset.badgeProvider,option.dataset.badgeModel);
        const identity=document.createElement("span");identity.className="media-picker-identity";
        const source=document.createElement("small");source.textContent=provider;source.dir="auto";
        name.title=option.label;identity.append(name,source);row.replaceChildren(...(badge?[badge]:[]),identity,check);
        item=document.createElement('div');item.className='media-picker-model';
        item.dataset.selected=String(option.selected);item.append(row);
        const tariff=document.createElement('button');tariff.type='button';tariff.className='media-picker-tariff';
        tariff.dataset.model=option.value;const estimate=select.mediaEstimate?.(option.value);
        const cost=document.createElement("strong");cost.textContent=estimate?.value||studioText('هزینهٔ کل نامشخص');
        const tariffIcon=icon("wallet");tariffIcon.classList.add("media-picker-rate-icon");
        tariff.append(cost,tariffIcon);
        if(estimate?.basis){const basis=document.createElement("small");basis.textContent=estimate.basis;tariff.append(basis);}
        tariff.title=studioText('جزئیات تعرفه و مصرف ')+option.label;
        tariff.setAttribute('aria-label',[tariff.title,cost.textContent,estimate?.basis].filter(Boolean).join(uiLocale()==='en'?', ':'، '));
        tariff.onclick=()=>select.showMediaPricing?.(option.value);
        item.append(tariff);
      }
      if(select.id==="access-mode"){
        const detail=document.createElement("small");
        detail.textContent=option.value==="full"?"اجرای دستور و تغییر فایل بدون درخواست تأیید":"دستیار برای تغییر فایل و اجرای دستور از تو اجازه می‌گیرد.";
        row.append(detail);
      }
      row.onclick=()=>{
        dialog.close();
        if(!select.disabled&&option.isConnected&&select.selectedIndex!==option.index){
          select.selectedIndex=option.index;
          for(const type of ["input","change"])select.dispatchEvent(new Event(type,{bubbles:true}));
        }
      };
      rows.push({row:item,group,provider,name:option.label,total:quote?.total});
    }
    if(media)rows.sort((a,b)=>(priceUse()?(mediaUse==="high"?b.total-a.total:a.total-b.total):0)||a.group.localeCompare(b.group,uiLocale())||a.provider.localeCompare(b.provider,uiLocale())||a.name.localeCompare(b.name,uiLocale()));
    if(mediaCount){
      mediaCount.textContent=rows.length.toLocaleString(uiLocale()==="en"?"en-US":"fa-IR-u-nu-latn")+(uiLocale()==="en"?(rows.length===1?" model":" models"):" مدل");
      mediaReset.hidden=!(mediaUse!=="all"||mediaProvider.value||mediaCategory.value||search.value);
      list.classList.toggle("media-picker-empty",!rows.length);
    }
    for(const [group,items] of Map.groupBy(rows,item=>item.group)){
      const host=media?document.createElement('section'):list;
      if(media){host.className='media-catalog-section';host.setAttribute('aria-label',group);}
      if(group){const heading=document.createElement("h3");heading.className="model-group-heading";heading.textContent=group;host.append(heading);}
      if(media){
        host.append(...items.map(item=>item.row));
        list.append(host);
      }else list.append(...items.map(item=>item.row));
    }
    list.scrollTop=0;
    if(!list.childElementCount){const empty=document.createElement("p");empty.className="picker-empty";empty.setAttribute("role","status");empty.textContent=media?studioText("مدلی پیدا نشد. جست‌وجو یا فیلتر را تغییر بده."):"نتیجه‌ای پیدا نشد.";if(media&&priceUse()&&!sortedCosts.length)empty.textContent=studioText("مدل‌های بدون تعرفهٔ معتبر یا با تنظیمات متفاوت در این دسته نمی‌آیند.");
      list.append(empty);}
  }
  search.addEventListener("input",render);
  dialog.onkeydown=event=>{
    if(event.key==="Escape"&&!event.isComposing){event.preventDefault();event.stopPropagation();dialog.close();return;}
    if(event.defaultPrevented||event.isComposing||!event.target.closest(".options,.picker-search,header"))return;
    const options=Array.from(list.querySelectorAll(media?"button[data-media-choice]:enabled":"button:enabled"));
    if(event.target===search&&event.key==="Enter"){event.preventDefault();options[0]?.click();}
    if(!["ArrowDown","ArrowUp"].includes(event.key))return;
    event.preventDefault();
    const i=options.indexOf(document.activeElement)+(event.key==="ArrowDown"?1:-1);
    if(i<0)(searchable?search:close).focus();else options[i]?.focus();
  };
  dialog.onclose=()=>{
    dialog.remove();select.setAttribute("aria-expanded","false");
    if(select.getClientRects().length&&!select.disabled)select.focus({preventScroll:true});
    else if(trigger?.isConnected)trigger.focus({preventScroll:true});
  };
  labelDialog(dialog);document.body.append(dialog);render();dialog.showModal();select.setAttribute("aria-expanded","true");
  if(media){
    dialog.addEventListener("close",()=>{for(const view of mediaFilterViews)view.unmount();mediaFilterViews.length=0;},{once:true});
    void import("./farsify-activity.js").then(api=>{
      if(!dialog.open||!api.mountFarsifyStudioSelect)return;
      for(const native of [mediaProvider,mediaCategory]){
        if(!native||native.options.length<2)continue;
        const host=document.createElement("span");host.className="pc-studio-select";host.dataset.farsify="glide-select";native.after(host);
        try{
          const restore=document.activeElement===native;
          mediaFilterViews.push(api.mountFarsifyStudioSelect(host,native));
          native.hidden=true;native.dataset.pcStudioSelectReplaced="true";
          if(restore)host.querySelector("[role=combobox]")?.focus({preventScroll:true});
        }catch{host.remove();}
      }
    }).catch(()=>{});
  }
  if(!searchable){
    const current=list.querySelector('button[aria-pressed=true]:enabled')||list.querySelector('button:enabled');
    current?.focus({preventScroll:true});current?.scrollIntoView({block:"nearest"});
  }
}

// Native DOM port of Farsify Status Mark. Copyright (c) 2026 Mohammadjavad (Mmdj) - Farsify.
// FCL v1.0; see licenses/Farsify-FCL.md. The caller supplies real app state.
export function statusMark(state="pending"){
  const ns="http://www.w3.org/2000/svg";
  const make=(tag,attrs)=>{
    const node=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    return node;
  };
  const svg=make("svg",{viewBox:"0 0 24 24",class:"f-status-mark","aria-hidden":"true",focusable:"false"});
  svg.dataset.state=["pending","running","done","failed","cancelled","waiting"].includes(state)?state:"pending";
  svg.append(make("circle",{class:"f-status-track",cx:12,cy:12,r:8.8,pathLength:100}),
    make("circle",{class:"f-status-ring",cx:12,cy:12,r:8.8,pathLength:100}),
    make("path",{class:"f-status-check",d:"M7.5 12.25 10.5 15.25 16.75 8.75",pathLength:1}),
    make("path",{class:"f-status-cross",d:"M8.5 8.5 15.5 15.5M15.5 8.5 8.5 15.5",pathLength:1}),
    make("path",{class:"f-status-wait",d:"M9.5 9v6m5-6v6"}));
  return svg;
}
