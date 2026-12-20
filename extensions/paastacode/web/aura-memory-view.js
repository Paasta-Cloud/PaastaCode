import {specialtySelect} from "./specialty-controls.js";

const types=[
  ["working","در حال کار"],["episodic","رویداد"],["semantic","دانش پروژه"],["decision","تصمیم"],["procedural","روال انجام کار"],
];
const locale=new Intl.NumberFormat("fa-IR-u-nu-latn");
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const make=(tag,text="",className="")=>{const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node;};
const button=(text,type="button")=>{const node=make("button",text,"pa-context-action");node.type=type;return node;};
const hint=text=>make("p",text,"pa-context-helper");
const isRevision=n=>Number.isSafeInteger(n)&&n>=0;
const caption=value=>types.find(([key])=>key===value)?.[1]||"یادداشت";
const safeError=error=>typeof error?.message==="string"?error.message:"خواندن حافظهٔ پروژه ممکن نشد.";

export function mountAuraMemoryPanel({api,valid,use}){
  const panel=make("details","","aura-suggest aura-memory");
  panel.append(make("summary","حافظهٔ پروژه"),
    hint("یادداشت‌ها مختص این پروژه‌اند و خودکار به مدل فرستاده نمی‌شوند. رمز و کلید را اینجا ذخیره نکن."));
  const searchForm=make("form"),query=make("input"),search=button("جست‌وجو","submit");
  query.type="search";query.maxLength=240;query.dir="auto";query.placeholder="عنوان یا متن یادداشت";
  query.setAttribute("aria-label","جست‌وجوی حافظهٔ پروژه");query.style.minInlineSize="0";query.style.flex="1";
  searchForm.append(query,search);
  const status=hint("");status.setAttribute("role","status");status.setAttribute("aria-atomic","true");
  const list=make("section","","aura-report");list.setAttribute("aria-label","یادداشت‌ها");
  const add=make("details","","aura-suggest"),addForm=make("form"),fields=make("div","","aura-report");
  fields.style.inlineSize="100%";
  const title=make("input"),content=make("textarea"),type=make("select"),source=make("input"),stageAdd=button("مرور و ذخیره","submit");
  title.maxLength=140;title.required=true;title.dir="auto";
  content.rows=3;content.maxLength=2400;content.required=true;content.dir="auto";
  source.maxLength=400;source.dir="auto";source.placeholder="مثلاً گفتگو یا سند";
  for(const [key,name] of types){const option=make("option",name);option.value=key;type.append(option);}
  type.value="semantic";type.dataset.paNativeSelect="true";type.setAttribute("aria-label","نوع یادداشت");
  const typeControl=specialtySelect(type);
  add.addEventListener("toggle",()=>{if(add.open)void typeControl.show();else typeControl.close();});
  const label=(title,node)=>{const entry=make("label","","aura-report");entry.append(make("small",title),node);return entry;};
  fields.append(label("عنوان",title),label("نوع",type),label("متن یادداشت",content),label("منبع (اختیاری)",source),stageAdd);
  addForm.append(fields);add.append(make("summary","یادداشت تازه"),addForm);
  const confirm=make("div","","aura-proposal"),decision=hint(""),yes=button("تأیید"),no=button("انصراف");
  confirm.hidden=true;confirm.style.display="none";confirm.append(decision,yes,no);
  panel.append(searchForm,status,list,add,confirm);
  let request=0,revision=null,submitting=false,pending=null;
  const alive=()=>panel.open&&valid();
  const say=message=>{status.textContent=message;};
  function enable(){
    stageAdd.disabled=submitting||revision===null;
    search.disabled=submitting;
    yes.disabled=submitting;
    for(const node of [title,content,type,source,query])node.disabled=submitting;
    for(const b of list.querySelectorAll("button"))b.disabled=submitting||revision===null;
  }
  function disarm(restoreFocus=false){
    const focus=pending?.focus;
    pending=null;confirm.hidden=true;confirm.style.display="none";decision.textContent="";
    if(restoreFocus&&focus?.isConnected)focus.focus({preventScroll:true});
  }
  function arm(payload,text,focus){
    if(submitting||revision===null||!alive())return;
    pending={payload:{...payload,expectedRevision:revision,approved:true},focus};
    yes.textContent=payload.action==="remove"?"تأیید حذف":"تأیید ذخیره";
    decision.textContent=text;
    confirm.hidden=false;confirm.style.display="";yes.focus({preventScroll:false});
  }
  function paint(data){
    list.replaceChildren();
    const records=Array.isArray(data.records)?data.records:[];
    const count=isRevision(data.counts?.matched)?data.counts.matched:records.length;
    if(count>records.length)list.append(hint(locale.format(records.length)+" از "+locale.format(count)+" یادداشت نمایش داده می‌شود."));
    if(!records.length){list.append(hint(query.value.trim()?"یادداشت منطبق پیدا نشد.":"هنوز یادداشتی ثبت نشده."));return;}
    for(const entry of records){
      if(!uuid.test(entry?.id||"")||typeof entry.title!=="string"||typeof entry.content!=="string")continue;
      const row=make("article","","aura-run");
      const heading=make("div","","aura-file-entry");
      const copy=make("div"),name=make("bdi",entry.title),description=hint(entry.content),remove=button("حذف");
      name.dir="auto";copy.append(name,make("small",caption(entry.type)));heading.append(copy,remove);
      description.dir="auto";description.style.whiteSpace="pre-wrap";description.style.overflowWrap="anywhere";
      remove.setAttribute("aria-label","حذف یادداشت "+entry.title);
      remove.onclick=()=>arm({action:"remove",id:entry.id},"یادداشت «"+entry.title+"» از حافظهٔ این پروژه حذف می‌شود.",remove);
      row.append(heading,description);
      if(typeof entry.provenance==="string"&&entry.provenance){const origin=hint("منبع: "+entry.provenance);origin.dir="auto";origin.style.overflowWrap="anywhere";row.append(origin);}
      if(typeof use==="function"&&entry.source==="user-approved"){
        const draft=button("افزودن به پیش‌نویس");
        draft.setAttribute("aria-label","افزودن به پیش‌نویس: "+entry.title);
        draft.onclick=()=>{
          if(!alive()||submitting||revision===null)return;
          disarm();
          try{
            const result=use({id:entry.id,title:entry.title,content:entry.content,type:entry.type,provenance:entry.provenance,source:entry.source});
            if(result!==false&&alive())say("به پیش‌نویس اضافه شد؛ چیزی ارسال نشده.");
          }catch(error){if(alive())say(safeError(error));}
        };
        row.append(draft);
      }
      list.append(row);
    }
  }
  async function load(message=""){
    const mark=++request,q=query.value.trim();
    revision=null;enable();disarm();
    say(message||"در حال خواندن یادداشت‌ها…");
    try{
      const data=await api("aura/memory"+(q?"?q="+encodeURIComponent(q):""));
      if(!alive()||mark!==request)return;
      if(!isRevision(data?.revision))throw Error("نسخهٔ فعلی حافظه مشخص نیست. ذخیره و حذف غیرفعال شد.");
      revision=data.revision;
      paint(data);
      say(message);
    }catch(error){
      if(!alive()||mark!==request||error.stale)return;
      list.replaceChildren();
      say(message?message+" "+safeError(error):safeError(error));
    }finally{if(alive()&&mark===request)enable();}
  }
  searchForm.onsubmit=event=>{event.preventDefault();if(!submitting&&alive())void load();};
  query.addEventListener("input",()=>disarm());
  addForm.addEventListener("input",()=>disarm());
  addForm.addEventListener("change",()=>disarm());
  addForm.onsubmit=event=>{
    event.preventDefault();
    const record={title:title.value.trim(),content:content.value.trim(),type:type.value};
    if(!record.title||!record.content||!types.some(([key])=>key===record.type))return;
    const provenance=source.value.trim();if(provenance)record.provenance=provenance;
    arm({action:"add",record},"«"+record.title+"» به‌عنوان "+caption(record.type)+" در همین پروژه ذخیره می‌شود.",stageAdd);
  };
  no.onclick=()=>disarm(true);
  yes.onclick=async()=>{
    if(!alive()||!pending||submitting||revision!==pending.payload.expectedRevision)return;
    const data=pending.payload;
    disarm();submitting=true;enable();
    say(data.action==="add"?"در حال ذخیره…":"در حال حذف…");
    try{
      const result=await api("aura/memory","POST",data);
      if(!alive())return;
      if(!isRevision(result?.revision))throw Error("ذخیره یا حذف قطعی تأیید نشد. دوباره فهرست را بررسی کن.");
      if(data.action==="add"){addForm.reset();type.value="semantic";add.open=false;}
      await load(data.action==="add"?"یادداشت ذخیره شد.":"یادداشت حذف شد.");
    }catch(error){
      if(!alive()||error.stale)return;
      const message=error.status===409?safeError(error)+" برای هر تغییر دوباره تأیید کن.":safeError(error);
      await load(message);
    }finally{
      submitting=false;
      if(alive())enable();
    }
  };
  panel.addEventListener("toggle",()=>{
    if(panel.open){if(valid()&&!submitting)void load();}
    else{request++;revision=null;disarm();}
  });
  enable();
  return panel;
}
