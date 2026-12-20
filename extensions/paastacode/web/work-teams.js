
import {icon,statusMark} from "./components.js";

const phases={planning:["در حال تقسیم کار","running"],queued:["در صف","waiting"],running:["در حال کار","running"],tracking:["در حال پیگیری","running"],reporting:["در حال نوشتن گزارش","running"],review:["آمادهٔ بازبینی","done"],ready_for_review:["آمادهٔ بازبینی","done"],complete:["انجام شد","done"],completed:["انجام شد","done"],fallback:["گزارش آماده است","done"],failed:["ناموفق","failed"],interrupted:["متوقف شد","cancelled"],cancelled:["لغو شد","cancelled"],stopped:["متوقف شد","cancelled"]};
const live=new Set(["planning","queued","running","tracking","reporting"]);
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;};
const btn=(text,action,glyph)=>{const b=el("button");b.type="button";if(glyph)b.append(icon(glyph));b.append(text);b.onclick=action;return b;};
const stamp=phase=>{const [label,state]=phases[phase]||["در انتظار","waiting"];const node=el("span","work-team-state");node.append(statusMark(state),label);return node;};
const keyOf=run=>run.teamId||run.id;
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(value);

export function workTeamsUI({api,getView,onModel,start,review}){
  const page=document.getElementById("agent-page"),content=page?.querySelector(".agent-page-content");
  if(!content)return {sync(){}};
  const box=el("section","work-teams");
  const body=el("div","work-team-body"),nav=el("nav","work-team-crumb"),note=el("p","work-team-notice");
  nav.setAttribute("aria-label","مسیر تیم‌ها");note.setAttribute("role","status");
  box.append(nav,note,body);content.prepend(box);
  const title=page.querySelector(".dialog-heading h2");title.textContent="تیم‌ها";
  const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("./work-teams.css",import.meta.url);document.head.append(css);
  // Retain advanced controls outside the everyday team workflow.
  const advanced=el("details","work-team-advanced"),summary=el("summary",null,"ابزارهای تکمیلی");
  advanced.append(summary,...[...content.children].filter(child=>child!==box));content.append(advanced);

  let runs=[],view=null,scope=null,tick=0,serial=0,detail=null,historyOpen=false,busy=false;
  const selected=()=>runs.find(run=>run.id===view?.runId);
  const currentScope=()=>getView().teamNoticeScope||null;
  const hasScope=()=>scope&&scope===currentScope()&&page.open;
  const reset=()=>{
    clearTimeout(tick);serial++;runs=[];view=null;detail=null;scope=null;historyOpen=false;busy=false;
    body.replaceChildren();nav.replaceChildren();note.textContent="";
  };
  function renderNav(){
    nav.replaceChildren();
    if(view){
      const back=btn("همهٔ تیم‌ها",()=>navigate(null),"folder");nav.append(back);
      if(view.memberId&&selected())nav.append(btn(selected().name||"تیم کاری",()=>navigate({runId:view.runId}),"spark"));
    }
    const node=el("span",null,view?.memberId?"گفتگوی عضو":view?.newTeam?"تیم جدید":view?"جزئیات تیم":"تیم‌های این پروژه");
    node.setAttribute("aria-current","page");nav.append(node);
  }
  function navigate(next){
    serial++;clearTimeout(tick);view=next;detail=null;historyOpen=false;busy=false;note.textContent="";render();
    if(next?.runId)void refresh();else schedule();
    (body.querySelector("h3")||body).tabIndex=-1;(body.querySelector("h3")||body).focus({preventScroll:true});
  }
  function schedule(){
    clearTimeout(tick);
    if(hasScope()&&(busy||runs.some(run=>live.has(run.phase))))tick=setTimeout(refresh,3200);
  }
  function leaderBox(run){
    const card=el("section","work-leader");
    const header=el("div","work-team-heading");header.append(icon("spark"),el("h3",null,run?.leader?.name||"لیدر تیم"));
    if(run?.leader?.phase)header.append(stamp(run.leader.phase));
    card.append(header);
    if(run?.leader?.report){
      const report=el("p","work-leader-report",run.leader.report);report.dir="auto";card.append(report);
    }else if(run)card.append(el("p","muted",live.has(run.phase)?"گزارش تیم بعد از بررسی کار اعضا اینجا می‌آید.":"هنوز گزارشی برای این اجرا ثبت نشده."));
    if(run?.error)card.append(el("p","muted",run.error));
    if(run&&detail?.id===run.id&&["review","ready_for_review"].includes(run.phase)&&review)card.append(btn("بازبینی تغییرات",()=>review(detail),"code"));
    if(run&&(!Array.isArray(run.members)||run.members.length<2))return card;
    if(run&&live.has(run.phase))return card;
    const hint=el("p","muted",run?"درخواست بعدی را به لیدر همین تیم بده.":"کار را برای لیدر توضیح بده. لیدر نقش اعضا را مشخص می‌کند و گزارش تیم را برمی‌گرداند.");
    const form=el("form","work-leader-form"),label=el("label",null,"درخواست از لیدر"),input=el("textarea");
    input.rows=3;input.maxLength=1600;input.required=true;input.dir="auto";input.placeholder="مثلاً خطای ورود را بررسی کنید و نتیجهٔ تست‌ها را گزارش دهید.";label.append(input);
    input.value=view?.draft||"";input.addEventListener("input",()=>{if(view)view.draft=input.value;});
    const controls=el("div","work-team-actions"),model=getView();
    if(onModel&&model.canRunTeam){const change=btn(model.modelName?"مدل: "+model.modelName:"انتخاب مدل",onModel,"spark");controls.append(change);}
    const submit=el("button","primary","ارسال به لیدر");submit.type="submit";submit.disabled=!model.canRunTeam||!model.canCodingTeam||!model.model||busy;
    controls.append(submit);form.append(label,controls);card.append(hint,form);
    if(!model.canRunTeam||!model.canCodingTeam)card.append(el("p","muted","شروع تیم در فضای کار محلی با حساب متصل در دسترس است."));
    form.onsubmit=event=>{
      event.preventDefault();const brief=input.value.trim();
      if(!brief||submit.disabled)return;
      const before=currentScope();
      if(!start(brief,{roster:run?{rosterRunId:run.id,rosterParent:run.parent}:null,onAccepted:async (started,parent)=>{
        if(before!==currentScope())return;
        if(!started||!page.open)return;
        if(!runs.some(item=>item.id===started.id))runs.unshift({...started,parent});
        navigate({runId:started.id});
      }}))note.textContent="مدل و اتصال حساب را بررسی کن و دوباره تلاش کن.";
    };
    return card;
  }
  function render(){
    renderNav();body.replaceChildren();advanced.hidden=!!view;
    if(!view){
      const head=el("div","work-team-heading");head.append(el("h3",null,"تیم‌های کاری"),btn("تیم جدید",()=>navigate({newTeam:true}),"plus"));body.append(head);
      if(!runs.length)body.append(el("p","work-team-empty",busy?"در حال دریافت تیم‌ها…":scope?"هنوز تیمی در این پروژه ثبت نشده. از «تیم جدید» کار را به لیدر بسپار.":"برای دیدن تیم‌های این پروژه، حساب پاستا را وصل کن."));
      const seen=new Set(),list=el("ul","work-team-list");
      for(const run of runs){
        const key=keyOf(run);if(seen.has(key))continue;seen.add(key);
        const row=el("li"),name=el("span","work-team-name",run.name||"تیم کاری");name.dir="auto";
        const open=btn("",()=>navigate({runId:run.id}),"spark");open.dataset.workTeamRun=run.id;
        open.append(name,stamp(run.phase));row.append(open);list.append(row);
      }
      if(list.children.length)body.append(list);
      return;
    }
    if(view.newTeam){body.append(el("h3",null,"شروع یک تیم کاری"),leaderBox(null));return;}
    const run=selected();
    if(!run){body.append(el("p","work-team-empty","این اجرا دیگر در دسترس نیست."));return;}
    const visible=detail?.id===run.id?detail:run;
    if(view.memberId){
      const member=visible.members?.find(item=>item.id===view.memberId);
      body.append(el("h3",null,member?.role||"عضو تیم"));
      if(!member)return;
      if(member.task){const duty=el("p","work-team-duty",member.task);duty.dir="auto";body.append(duty);}
      body.append(stamp(member.phase));
      const thread=el("section","work-team-thread");thread.setAttribute("aria-label","گفتگوی فقط‌خواندنی لیدر و عضو");
      for(const item of Array.isArray(member.messages)?member.messages:[]){
        if(!["leader","worker"].includes(item.role)||typeof item.text!=="string"||!item.text.trim())continue;
        const message=el("article","work-team-message");message.dataset.speaker=item.role;
        const text=el("p",null,item.text);text.dir="auto";
        message.append(el("strong",null,item.role==="leader"?"لیدر تیم":member.role),text);thread.append(message);
      }
      if(!thread.children.length)thread.append(el("p","muted",busy?"در حال دریافت پیام‌ها…":"برای این عضو هنوز گفتگویی ثبت نشده."));
      body.append(thread);return;
    }
    const head=el("div","work-team-heading");head.append(el("h3",null,visible.name||"تیم کاری"),stamp(visible.phase));body.append(head,leaderBox(visible));
    const list=el("ul","work-team-list work-team-members");
    for(const member of visible.members||[]){
      if(!validId(member.id))continue;
      const row=el("li"),open=btn("",()=>navigate({runId:run.id,memberId:member.id}),"chat");
      open.dataset.workTeamMember=member.id;const name=el("span","work-team-name",member.role);name.dir="auto";open.append(name,stamp(member.phase));
      if(member.task){const duty=el("small","work-team-duty",member.task);duty.dir="auto";name.append(duty);}
      row.append(open);list.append(row);
    }
    if(list.children.length)body.append(el("h4",null,"اعضای تیم"),list);
    const previous=runs.filter(item=>item.id!==run.id&&keyOf(item)===keyOf(run));
    if(previous.length){
      const h=el("details","work-team-history");h.open=historyOpen;h.ontoggle=()=>{if(h.isConnected)historyOpen=h.open;};
      h.append(el("summary",null,"اجراهای قبلی"));
      for(const item of previous){
        const label=new Date(item.created).toLocaleString("fa-IR-u-nu-latn");
        if(label!=="Invalid Date")h.append(btn(label,()=>navigate({runId:item.id}),"book"));
      }
      body.append(h);
    }
  }
  async function refresh(){
    if(!hasScope())return;
    const observed=++serial,runId=view?.runId;
    busy=true;
    try{
      const data=await api("coding-team");
      if(observed!==serial||!hasScope())return;
      runs=(Array.isArray(data.runs)?data.runs:[]).filter(r=>validId(r?.id)&&validId(r?.parent));
      const run=selected();
      if(run&&run.id===runId){
        const loaded=await api("coding-team?id="+encodeURIComponent(run.parent));
        if(observed!==serial||!hasScope())return;
        detail=loaded.runs?.find(item=>item.id===run.id)||null;
      }
      note.textContent="";
    }catch(error){if(observed===serial&&hasScope()&&!error.stale)note.textContent=error.message||"دریافت اطلاعات تیم انجام نشد.";}
    finally{
      if(observed===serial&&hasScope()){
        busy=false;
        if(!body.querySelector("form :focus")&&!document.querySelector("dialog:modal")){
          const focused=document.activeElement,token=focused?.dataset.workTeamRun||focused?.dataset.workTeamMember;
          render();
          if(token)[...body.querySelectorAll("button[data-work-team-run],button[data-work-team-member]")].find(b=>(b.dataset.workTeamRun||b.dataset.workTeamMember)===token)?.focus({preventScroll:true});
        }
        schedule();
      }
    }
  }
  function sync(){
    if(!page.open){if(scope||view||body.childElementCount)reset();return;}
    const active=currentScope();
    if(scope!==active){reset();scope=active;}
    if(!body.childElementCount){
      busy=!!scope;render();if(scope)void refresh();
    }
  }
  const observer=new MutationObserver(sync);observer.observe(page,{attributes:true,attributeFilter:["open"]});
  document.getElementById("model")?.addEventListener("change",()=>{if(page.open&&!busy)render();});
  return {sync,openRun(run,parent){
    if(!run||!validId(run.id)||!validId(parent))return;
    if(!page.open)page.showModal();
    sync();
    if(!runs.some(item=>item.id===run.id))runs.unshift({...run,parent});
    navigate({runId:run.id});
  }};
}
