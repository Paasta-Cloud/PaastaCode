import {providerBadge} from "./provider-marks.js";
import {icon,statusMark} from "./components.js";
import {workTeamsUI} from "./work-teams.js";
import {renderChatMarkdown} from "./chat-format.js";

// Route explicit user directives only, not quotes, questions or arbitrary mentions.
const agents=String.raw`(?:چند\s+(?:تا\s+)?)?(?:زیرایجنت|ا[یي]?جنت|عامل)(?:[\s‌]*ها(?:ی)?)?[\s‌]+موازی`;
const useAgents=new RegExp(String.raw`^(?:لطفاً\s+|لطفا\s+)?از\s+${agents}\s+استفاده\s+کن(?:ید)?(?:\s*[:：،]\s*|\s+و\s+|\s+|$)([\s\S]*)$`,"u");
const prefixAgents=new RegExp(String.raw`^(?:لطفاً\s+|لطفا\s+)?با\s+${agents}\s*[:：،]\s*([\s\S]*)$`,"u");
const startWithAgents=new RegExp(String.raw`^(?:لطفاً\s+|لطفا\s+)?با\s+${agents}\s+([\s\S]+\s+(?:کن|کنید|بزن|بده|بنویس|بساز|ببر))[.!]*$`,"u");
const endWithAgents=new RegExp(String.raw`^([\s\S]+?)\s+با\s+${agents}\s+(?:انجام\s+بده|پیش\s+ببر)(?:ید)?[.!]*$`,"u");
export function chatTeamRequest(value){
  const text=typeof value==="string"?value.trim():"";
  const slash=text.match(/^(?:\/team(?:\s+|$)|تیم\s+بساز\s*[:：])([\s\S]*)$/iu);
  if(slash)return {brief:slash[1].trim()};
  if(!text||text.length>1650||/[?؟]$/.test(text)||/^(?:[\x60"'«>]|نمی|هرگز|نه[،\s])/.test(text)||/(?:استفاده\s+نکن|اجرا\s+نکن|انجام\s+نده)/.test(text))return null;
  for(const re of [useAgents,prefixAgents,startWithAgents,endWithAgents]){
    const match=text.match(re);
    if(match)return {brief:match[1].trim()};
  }
  return null;
}
const teamPending=new Set(["planning","queued","submitted","running","tracking","reporting","approval"]);
export function teamMilestone(team){
  const members=Array.isArray(team?.members)?team.members:[];
  if(members.some(m=>m.phase==="approval"))return "approval";
  if(teamPending.has(team?.phase)||members.some(m=>teamPending.has(m.phase)))return null;
  if(["failed","interrupted"].includes(team?.phase))return "failed";
  if(["cancelled","stopped"].includes(team?.phase))return null;
  if(["review","ready_for_review","complete","completed"].includes(team?.phase)||members.some(m=>m.phase==="complete"))return "review";
  return members.some(m=>["failed","unknown","interrupted"].includes(m.phase))?"failed":null;
}
const isTeamActive=team=>teamPending.has(team?.phase)||(team?.members||[]).some(m=>teamPending.has(m.phase));
const milestoneMessages={review:"گزارش تیم آمادهٔ بازبینی است.",failed:"اجرای تیم کامل نشد. گزارش را بررسی کن.",approval:"یک مرحلهٔ تیم منتظر تأیید توست."};
const leaderPhases={planning:"کارها رو تقسیم می‌کنه",tracking:"در حال پیگیری اعضا",reporting:"در حال جمع‌بندی",complete:"گزارش آماده‌ست",failed:"جمع‌بندی کامل نشد",fallback:"خلاصهٔ محلی آماده‌ست"};
export function agentTeamsUI({api,getView,ensureSession,onCreated,onUse,onModel,onTeamNotice}) {
  const teamWatches=new Map(), teamNotices=new Set();
  let teamNoticeTimer=0, pollingTeams=false;
  async function sendTeamMilestone(event,id,scope){
    let shown=false;
    try{shown=(await window.paastacodeDesktop?.notifyTeam?.(event,id))?.shown===true;}catch{}
    if(!shown&&scope===getView().teamNoticeScope)onTeamNotice?.(milestoneMessages[event],event==="review"?"info":"warning");
  }
  function queueTeamPoll(){
    if(!teamWatches.size||teamNoticeTimer||pollingTeams)return;
    teamNoticeTimer=setTimeout(pollTeamWatches,4800);
  }
  function observeTeams(path,id,teams,scope,initiated=false){
    if(!scope||scope!==getView().teamNoticeScope)return;
    for(const team of teams){
      if(!team?.id||typeof team.id!=="string"||!/^[a-zA-Z0-9_-]{1,100}$/.test(team.id))continue;
      const key=path+":"+id+":"+team.id, seen=teamWatches.has(key), active=isTeamActive(team), event=teamMilestone(team);
      if(!seen&&!active&&!initiated)continue; // Do not announce completed runs when opening old chats.
      if(event){
        const noticeKey=scope+":"+key+":"+event;
        if(!teamNotices.has(noticeKey)){
          teamNotices.add(noticeKey);
          if(teamNotices.size>120)teamNotices.delete(teamNotices.values().next().value);
          void sendTeamMilestone(event,team.id,scope);
        }
      }
      if(active){
        const first=teamWatches.get(key)?.first||Date.now();
        teamWatches.set(key,{path,id,run:team.id,scope,first});
        if(teamWatches.size>8)teamWatches.delete(teamWatches.keys().next().value);
      }else teamWatches.delete(key);
    }
    queueTeamPoll();
  }
  async function pollTeamWatches(){
    teamNoticeTimer=0;pollingTeams=true;
    try{
      const scope=getView().teamNoticeScope, queries=new Set();
      for(const [key,watch] of teamWatches){
        if(!scope||watch.scope!==scope||Date.now()-watch.first>32*60*1000){teamWatches.delete(key);continue;}
        const query=watch.path+"?id="+encodeURIComponent(watch.id);
        if(queries.has(query))continue;
        queries.add(query);
        try{
          const data=await api(query), list=watch.path==="coding-team"?data.runs:data.teams;
          if(Array.isArray(list))observeTeams(watch.path,watch.id,list,scope);
        }catch{/* Foreground polling and a later check may recover. */}
      }
    }finally{pollingTeams=false;queueTeamPoll();}
  }
  function resetTeamNotices(){
    clearTimeout(teamNoticeTimer);teamNoticeTimer=0;teamWatches.clear();teamNotices.clear();
  }
  function makeLeader(leader,short=false){
    if(!leader||typeof leader!=="object")return null;
    const row=document.createElement(short?"p":"section"), label=document.createElement("strong"), status=document.createElement("small");
    row.className=short?"team-leader-badge":"team-leader-report";
    label.textContent=typeof leader.name==="string"&&leader.name.length?leader.name.slice(0,65):"سرپرست تیم";
    status.textContent=leaderPhases[leader.phase]||"گزارش سرپرست";
    row.append(icon("spark"),label,status);
    if(!short&&typeof leader.report==="string"&&leader.report.trim()){
      const report=document.createElement("p");report.textContent=leader.report.slice(0,4000);report.dir="auto";
      row.append(report);
      if(leader.source==="local"){
        const source=document.createElement("small");source.textContent="خلاصهٔ وضعیت ثبت‌شدهٔ اعضا";row.append(source);
      }
    }
    return row;
  }
  const trigger=document.createElement("button"), panel=document.createElement("section");
  trigger.className="agent-team-open";trigger.type="button";trigger.textContent="تیم دلخواه";
  trigger.setAttribute("aria-controls","agent-team-panel");trigger.setAttribute("aria-expanded","false");
  panel.className="agent-team-panel";panel.id="agent-team-panel";panel.hidden=true;panel.setAttribute("aria-labelledby","agent-team-title");
  panel.innerHTML=`<header class="agent-team-head"><h2 id="agent-team-title" tabindex="-1">تیم ایجنت‌ها</h2><button type="button" data-team-close aria-label="بستن">×</button></header>
  <div class="agent-team-body"><nav aria-label="بخش تیم" class="agent-team-tabs f-discrete-tabs"><button type="button" data-team-compose aria-pressed="true">ساخت تیم</button><button type="button" data-team-history aria-pressed="false">نتیجه‌ها</button></nav>
  <section data-team-setup>
  <section class="agent-team-draft" aria-label="ساخت تیم با هوش مصنوعی">
    <div class="team-brief-heading"><strong>مأموریت تیم</strong><label class="agent-team-presets"><span class="sr-only">الگوی تیم</span><select data-pa-native-select="true" data-farsify-field aria-label="الگوی تیم" data-team-preset><option value="">تیم دلخواه</option><option value="review">بازبینی کد</option><option value="debug">ریشه‌یابی باگ</option><option value="release">آمادگی انتشار</option></select></label></div>
  <label class="agent-team-brief"><span class="sr-only">شرح کار</span><textarea data-team-brief rows="3" maxlength="1600" placeholder="مثلاً: بررسی کن چرا صفحهٔ ورود بعد از به‌روزرسانی باز نمی‌شه."></textarea></label>
    <div class="agent-team-draft-actions"><button type="button" data-team-draft>پیشنهاد نقش‌ها</button><button type="button" data-team-draft-model>انتخاب مدل</button><button type="button" data-team-example>نمونه</button></div>
    <p data-team-draft-cost class="muted"></p><p data-team-draft-status role="status"></p>
  </section>
  <div class="agent-team-selected"><div><strong data-team-type></strong><p data-team-roster></p></div><span data-team-policy>بدون تغییر فایل</span></div>

  <details data-team-advanced><summary>تنظیم تیم و ترتیب اجرا</summary>
  <div class="agent-team-advanced-body">
  <div class="agent-team-form"><div class="team-identity-line">
    <label>نام تیم <input data-team-name maxlength="60" placeholder="نام این تیم"></label>
    <button type="button" class="agent-team-model" data-team-model>انتخاب مدل تیم</button>
  </div>
  <label data-team-context-row hidden><span><input type="checkbox" data-team-context> افزودن پیش‌نویس چت به ورودی تیم</span></label>
  <div class="team-execution"><strong>ترتیب اجرا</strong>
    <div data-team-react-mode></div><label data-team-native-mode><span class="sr-only">ترتیب اجرا</span><select data-team-mode><option value="parallel">هم‌زمان</option><option value="sequence">پشت‌سرهم</option><option value="review">بازبینی نهایی</option></select></label>
    <p data-team-mode-note class="muted"></p>
  </div></div>
  <section class="agent-team-roster-editor">
    <div class="team-roster-heading"><h3>اعضای تیم</h3><button type="button" data-team-add>افزودن نقش</button></div>
    <div data-team-members></div>
  </section>
  <details class="team-extras"><summary>الگوها و خروجی n8n</summary>
    <div class="agent-team-template"><label>ترکیب ذخیره‌شده <select data-pa-native-select="true" data-farsify-field aria-label="قالب‌های ذخیره‌شده" data-team-saved><option value="">انتخاب ترکیب</option></select></label>
    <div class="team-role-actions"><button type="button" data-team-template-load>باز کردن</button><button type="button" data-team-template-save>ذخیرهٔ ترکیب</button><button type="button" data-team-template-delete>حذف ترکیب</button></div></div>
  </details>
  <details class="team-extras"><summary>پیش‌نمایش مسیر اجرا</summary>
    <nav class="agent-team-flow" data-team-flow aria-label="مسیر اجرا"></nav>
    <p class="muted">ارسال یا ویرایش پیام فقط پس از دیدن و تأیید متن و مقصد انجام می‌شود.</p>
  </details>
  </div></details><div class="agent-team-actions agent-team-submit"><button type="button" class="primary" data-team-run>اجرای تیم</button><p data-team-price></p></div></section>
  <p data-team-notice role="status"></p><section data-team-results hidden>هنوز تیمی برای این گفتگو اجرا نشده.</section></div>`;
  const find=name=>panel.querySelector("[data-team-"+name+"]");
  find("compose").prepend(icon("spark"));find("history").prepend(icon("book"));
  const rows=find("members"), add=find("add"), run=find("run"), results=find("results"), status=find("notice");
  document.getElementById("conversation").prepend(panel);
  const composer=document.getElementById("composer");
  document.getElementById("agent-team-links").append(trigger);
  const historyButton=document.createElement("button");
  historyButton.type="button";historyButton.append(icon("book"),"نتیجه‌های این گفتگو");
  document.getElementById("agent-team-links").append(historyButton);
  const conversation=document.getElementById("conversation");
  const chatCard=document.createElement("section");chatCard.className="team-chat-card";chatCard.hidden=true;
  chatCard.setAttribute("aria-label","وضعیت تیم گفت‌وگو");conversation.prepend(chatCard);
  function paintChatCard(team,id,isCoding=false){
    const focusRole=chatCard.contains(document.activeElement)?document.activeElement?.dataset.cardAction:null;
    chatCard.replaceChildren();chatCard.hidden=!team;
    if(!team)return;
    const heading=document.createElement("strong");heading.textContent=team.name||"تیم گفت‌وگو";
    const open=document.createElement("button");open.type="button";
    const waiting=team.members.filter(m=>m.phase==="approval").length;
    open.dataset.cardAction="review";
    open.textContent=isCoding?"بازبینی تغییرات":waiting?"بازبینی و تأیید":"جزئیات تیم";
    open.onclick=isCoding?()=>reviewCoding():()=>{if(id===getView().id){selectedTeam=team.id;snapshot="";show(true);}};
    const head=document.createElement("div");head.className="team-chat-card-head";head.append(heading,open);
    const roles=document.createElement("ul");roles.setAttribute("aria-live","polite");roles.setAttribute("aria-label","وضعیت هر عضو");
    for(const member of team.members){
      const row=document.createElement("li"),name=document.createElement("span");
      name.textContent=member.role;
      const state=document.createElement("small");state.textContent=(labels[member.phase]||labels.queued)+(isCoding&&Array.isArray(member.changes)?" · "+member.changes.length.toLocaleString("fa-IR-u-nu-latn")+" فایل تغییرکرده":"");
      const signal={approval:"waiting",queued:"waiting",unknown:"waiting",running:"running",complete:"done",failed:"failed",cancelled:"cancelled",interrupted:"waiting"};
      row.append(statusMark(signal[member.phase]),name,state);roles.append(row);
    }
    if(isCoding){
      const phase=document.createElement("p");phase.className="team-chat-phase";phase.setAttribute("role","status");phase.textContent=codingPhase(team.phase);
      if(team.phase==="running"&&team.members.length){
        const running=team.members.filter(m=>m.phase==="running").length,queued=team.members.filter(m=>m.phase==="queued").length;
        phase.textContent+=" · "+running+" فعال"+(queued?" · "+queued+" در صف":"");
      }
      if(["planning","queued","running","reporting"].includes(team.phase)){
        const stop=document.createElement("button");stop.type="button";stop.dataset.cardAction="stop";stop.textContent="توقف";
        stop.onclick=async()=>{
          if(stop.disabled||id!==getView().id||codingRun?.id!==team.id||!window.confirm("اجرای این تیم متوقف شود؟"))return;
          stop.disabled=true;
          try{await api("coding-team/stop","POST",{id,runId:team.id});await refreshCoding();}
          catch(error){if(getView().id===id)phase.textContent=error.message;}
          finally{stop.disabled=false;}
        };
        head.append(stop);
      }
      chatCard.append(head,phase);
      const leader=makeLeader(team.leader,true);if(leader)chatCard.append(leader);
      chatCard.append(roles);
    }else {
      chatCard.append(head);
      const leader=makeLeader(team.leader,true);if(leader)chatCard.append(leader);
      chatCard.append(roles);
    }
    if(focusRole)chatCard.querySelector("[data-card-action="+focusRole+"]")?.focus({preventScroll:true});
  }
  let codingTimer,codingLoading=false,codingRun=null,codingSession=null,codingReview=null;
  const codingPhase=value=>({
    planning:"در حال برنامه‌ریزی",planned:"پیشنهاد شده",queued:"در صف",running:"در حال کار",review:"آمادهٔ بازبینی",
    complete:"تمام شد",completed:"تمام شد",failed:"ناموفق",cancelled:"لغو شد",stopped:"متوقف شد"
  })[value]||labels[value]||"گزارش وضعیت در دسترس نیست";
  function reviewCoding(run=codingRun,{leaderOnly=false}={}){
    if(!run||run===codingRun&&codingSession!==getView().id)return;
    if(codingReview?.open)return;
    codingReview=document.createElement("dialog");codingReview.className="team-coding-review";
    const dialog=codingReview,header=document.createElement("header"), title=document.createElement("h2"),close=document.createElement("button");
    title.textContent="بازبینی تغییرات تیم";title.id="team-coding-review-title";dialog.setAttribute("aria-labelledby",title.id);
    close.type="button";close.textContent="بستن";close.onclick=()=>dialog.close();
    const details=document.createElement("div");details.dataset.codingReviewDetails="";
    details.dataset.leaderOnly=String(leaderOnly);
    header.className="dialog-heading";header.append(title,close);dialog.append(header,details);
    document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    paintCodingReview(run);dialog.showModal();
  }
  function paintCodingReview(run=codingRun){
    const target=codingReview?.querySelector("[data-coding-review-details]");
    if(!target||!run||target.dataset.reviewRun&&target.dataset.reviewRun!==run.id)return;
    target.dataset.reviewRun=run.id;
    const focusMember=target.contains(document.activeElement)?document.activeElement?.closest("[data-member]")?.dataset.member:null;
    const expanded=new Set([...target.querySelectorAll("details[data-member][open]")].map(d=>d.dataset.member));
    const expandedFiles=new Set([...target.querySelectorAll("details[data-preview][open]")].map(d=>d.dataset.preview));
    const owners=new Map();
    for(const member of run.members||[])for(const change of member.changes||[]){
      const key=change.path.normalize("NFC");
      if(!owners.has(key))owners.set(key,new Set());
      owners.get(key).add(member.id);
    }
    target.replaceChildren();
    const status=document.createElement("p");status.textContent=codingPhase(run.phase)+" · این صفحه تغییرها را نمایش می‌دهد و چیزی را ادغام نمی‌کند.";target.append(status);
    const leader=makeLeader(run.leader);if(leader)target.append(leader);
    if(run.error){const error=document.createElement("p");error.textContent=run.error;target.append(error);}
    const overlaps=[...owners.entries()].filter(([,ids])=>ids.size>1);
    if(overlaps.length){
      const warning=document.createElement("p");warning.className="team-review-overlap";warning.textContent=overlaps.length.toLocaleString("fa-IR-u-nu-latn")+" فایل را چند عضو تغییر داده‌اند.";
      target.append(warning);
    }
    for(const member of run.members||[]){
      const details=document.createElement("details"), summary=document.createElement("summary");
      details.dataset.member=member.id;details.open=expanded.has(member.id);
      summary.textContent=member.role+" · "+codingPhase(member.phase)+(member.reviewOnly?" · بازبین":"");details.append(summary);
      if(member.model||run.model){const badge=document.createElement("small");badge.dir="auto";badge.textContent="مدل: "+(member.model||run.model);details.append(badge);}
      if(target.dataset.leaderOnly!=="true"){
        const note=document.createElement("p");note.dir="auto";note.textContent=member.error||member.output||member.task||"";details.append(note);
      }
      if(Array.isArray(member.changes)&&member.changes.length){
        const paths=document.createElement("ul");paths.className="team-review-files";
        for(const change of member.changes){
          const line=document.createElement("li"),path=document.createElement("bdi"),state=document.createElement("small");
          path.dir="ltr";path.textContent=change.path;
          state.textContent=owners.get(change.path.normalize("NFC"))?.size>1?"مشترک":/[?A]/.test(change.status)?"جدید":change.status.includes("D")?"حذف‌شده":"ویرایش‌شده";
          line.append(path,state);paths.append(line);
        }
        details.append(paths);
      }
      if(member.diff){
        const diff=document.createElement("pre");diff.dir="ltr";diff.className="team-review-diff";diff.tabIndex=0;
        const lines=member.diff.split("\n");
        if(lines.length>1800)diff.textContent=member.diff;
        else lines.forEach((value,i)=>{
          const line=document.createElement("span");
          line.className=value.startsWith("+")&&!value.startsWith("+++")?"added":value.startsWith("-")&&!value.startsWith("---")?"removed":value.startsWith("@@")?"hunk":"";
          line.textContent=value+(i+1<lines.length?"\n":"");diff.append(line);
        });
        details.append(diff);
      }
      if(Array.isArray(member.newFiles))for(const file of member.newFiles){
        if(typeof file?.path!=="string"||typeof file.text!=="string")continue;
        const section=document.createElement("details"), label=document.createElement("summary"), code=document.createElement("pre");
        section.dataset.preview=member.id+":"+file.path;section.open=expandedFiles.has(section.dataset.preview);
        const path=document.createElement("bdi");path.dir="ltr";path.textContent=file.path;
        label.append("فایل جدید: ",path);code.dir="ltr";code.textContent=file.text;section.append(label,code);details.append(section);
      }
      target.append(details);
    }
    if(focusMember)[...target.children].find(el=>el.dataset.member===focusMember)?.querySelector("summary")?.focus({preventScroll:true});
  }
  async function refreshCoding(){
    clearTimeout(codingTimer);
    const {id,teamNoticeScope}=getView();
    if(!id||!canUseAccount()||!getView().canCodingTeam||codingLoading)return;
    codingLoading=true;
    try{
      const data=await api("coding-team?id="+encodeURIComponent(id));
      if(getView().id!==id)return;
      if(Array.isArray(data.runs))observeTeams("coding-team",id,data.runs,teamNoticeScope);
      const next=data.runs?.[0]||null, changed=JSON.stringify(next)!==JSON.stringify(codingRun);
      codingRun=next;codingSession=id;
      if(next&&changed){
        paintChatCard({...next,members:next.members||[],name:"تیم برنامه‌نویسی"},id,true);
        paintCodingReview();
      }
      if(next&&!["review","complete","completed","failed","cancelled","stopped","ready_for_review"].includes(next.phase))
        codingTimer=setTimeout(refreshCoding,2300);
    }catch{if(getView().id===id&&codingRun)codingTimer=setTimeout(refreshCoding,5000);}
    finally{codingLoading=false;if(getView().id!==id)queueMicrotask(refreshCoding);}
  }
  function fromChat(brief,{onAccepted,roster}={}){
    const view=getView(), text=typeof brief==="string"?brief.trim():"";
    if(!canUseAccount()||!view.canCodingTeam||!view.model||!text||text.length>1600)return false;
    const dialog=document.createElement("dialog");dialog.className="team-coding-review";
    const title=document.createElement("h2");title.textContent="شروع ایجنت‌های موازی";
    const desc=document.createElement("p");desc.textContent="مدل همهٔ اعضا: "+view.modelName+" · با روش پرداخت فعال حساب. تیم می‌تواند تا ۶ عضو داشته باشد؛ حداکثر ۴ عضو هم‌زمان اجرا می‌شوند. سرپرست کارها را تقسیم و نتیجه را جمع‌بندی می‌کند. تغییرها برای بازبینی می‌مانند و خودکار ادغام نمی‌شوند. پروژه باید محلی و در Git ثبت شده باشد. تیم از آخرین کامیت شروع می‌کند؛ تغییرهای ثبت‌نشدهٔ تو دست‌نخورده می‌مانند.";
    const preview=document.createElement("pre");preview.dir="auto";preview.textContent=text;
    const status=document.createElement("p");status.setAttribute("role","status");
    const actions=document.createElement("div");actions.className="dialog-actions";
    const cancel=document.createElement("button"), start=document.createElement("button");
    dialog.setAttribute("aria-label",title.textContent);
    cancel.type=start.type="button";cancel.textContent="انصراف";cancel.autofocus=true;cancel.onclick=()=>dialog.close();
    start.textContent="تأیید و شروع تیم";start.className="primary";
    start.onclick=async()=>{
      if(start.disabled||!dialog.open)return;
      if(getView().model!==view.model||!canUseAccount()){status.textContent="حساب یا مدل تغییر کرده؛ دوباره از گفت‌وگو شروع کن.";return;}
      start.disabled=true;cancel.disabled=true;
      try{
        const id=view.id||await ensureSession();
        if(id!==getView().id||getView().model!==view.model||!canUseAccount()||!dialog.open)return;
        const result=await api("coding-team","POST",{id,model:view.model,brief:text,confirmed:true,...(roster||{})});
        if(result.run)observeTeams("coding-team",id,[result.run],view.teamNoticeScope,true);
        dialog.close();if(!view.id)await onCreated();
        onAccepted?.(result.run,id);await refreshCoding();
      }catch(error){if(dialog.open)status.textContent=error.message;}
      finally{start.disabled=false;cancel.disabled=false;}
    };
    actions.append(cancel,start);dialog.append(title,desc,preview,status,actions);document.body.append(dialog);
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();return true;
  }

  let previousTop=0;
  const presets={
    review:["بازبینی کد",[["درستی","منطق و حالت‌های مرزی مسیر مرتبط را بررسی و ایرادهای قابل مشاهده را با نشانی فایل گزارش کن."],["تست‌ها","تست‌های موجود و سناریوهای پوشش‌داده‌نشده را پیدا کن؛ اجرای تست را ادعا نکن."]]],
    debug:["ریشه‌یابی باگ",[["مسیر اجرا","مسیر اجرای مرتبط با شرح مسئله را دنبال کن و علت‌های محتمل را با شواهد کد بنویس."],["بازتولید","ورودی‌ها و شرایط بازتولید را از کد و تست‌های موجود استنباط کن؛ موارد تأییدنشده را مشخص کن."]]],
    release:["آمادگی انتشار",[["بستهٔ انتشار","تنظیمات بسته‌بندی و مستندات اجرا را بخوان و مانع‌های انتشار را گزارش کن."],["سازگاری","تغییرات مرتبط و تست‌های سازگاری را بررسی و ریسک‌های انتشار را با شواهد فهرست کن."]]]
  };
  Object.assign(presets,{
    build:["طراحی قابلیت",[["معمار","فایل‌های مرتبط، وابستگی‌ها و مسیر اجرای تغییر را با نشانی دقیق فهرست کن."],["طراح رابط","تعاملات، چیدمان و وضعیت‌های خطا را برای موبایل و دسکتاپ پیشنهاد بده."],["مسئول تست","برای مسیرهای اصلی و شرایط مرزی، معیار پذیرش و تست مشخص بنویس."],["هماهنگ‌کننده","پیشنهادهای اعضا را مقایسه کن و یک برنامهٔ اجرایی منسجم با اولویت و معیار پایان تحویل بده."]]],
    editorial:["تیم تحریریه",[["پژوهشگر","ادعاهای موضوع را مرتب کن و موارد نیازمند منبع را مشخص کن."],["نویسنده","پیش‌نویس روان و کاربردی بساز؛ جزئیات تأییدنشده را قطعی نگو."],["ویراستار","خوانایی، استنادها و ادعاهای مبهم را مستقل بررسی کن."]]],
    product:["تیم محصول",[["پژوهشگر محصول","نیاز کاربر، فرض‌ها و پرسش‌های باز را بنویس."],["طراح تجربه","یک مسیر ساده پیشنهاد بده و وضعیت‌های خطا را پوشش بده."],["بازبین","پیشنهادها را از نظر دسترس‌پذیری، هزینه و امکان اجرا بسنج."]]]
  });
  const actionLabels={identity:"خواندن هویت اتصال",destination:"بررسی مقصد مجاز",send:"ارسال با تأیید",edit:"ویرایش با تأیید"};
  const outbound=action=>action==="send"||action==="edit";
  const activePhases=["queued","running","submitted","approval"];
  let connectors=[],connectorRequest=0;
  const providerLabels={telegram:"تلگرام",bale:"بله",rubika:"روبیکا"};
  const connectorLabel=id=>providerLabels[id]||id;
  const modeNotes={parallel:"اعضا مستقل و هم‌زمان کار می‌کنند.",sequence:"هر عضو خروجی مراحل قبلی را می‌بیند.",review:"عضو آخر خروجی بقیه را بازبینی می‌کند."};
  let modeControl=null,modeBundle=null,lastMode="";
  const modeItems=[
    {value:"parallel",label:"هم‌زمان"},{value:"sequence",label:"پشت‌سرهم"},{value:"review",label:"بازبینی نهایی"}
  ];
  function setReactMode(value){
    const select=find("mode");select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));
  }
  const modeProps=()=>({items:modeItems,value:find("mode").value,label:"ترتیب اجرای تیم",onChange:setReactMode});
  function mountMode(){
    if(modeControl||modeBundle||panel.hidden)return;
    // Keep the native control as a functional fallback until React is loaded.
    modeBundle=import("./react-controls.js").then(({mountReactTabs})=>{
      if(!panel.isConnected)return;
      modeControl=mountReactTabs(find("react-mode"),modeProps());lastMode=find("mode").value;find("native-mode").hidden=true;
    }).catch(()=>{}).finally(()=>{modeBundle=null;});
  }
  function updateMode(){
    if(modeControl&&lastMode!==find("mode").value){modeControl.update(modeProps());lastMode=find("mode").value;}
    find("mode-note").textContent=({parallel:"همهٔ اعضا مستقل و هم‌زمان اجرا می‌شوند.",sequence:"هر عضو پس از مرحلهٔ قبل اجرا می‌شود و نتیجهٔ آن را می‌بیند.",review:"اعضا هم‌زمان کار می‌کنند؛ عضو آخر نتیجهٔ آن‌ها را بازبینی می‌کند."})[find("mode").value]||"";}
  find("mode").onchange=()=>{updateMode();updateRows();};updateMode();
  function paintFlow(){
    const flow=find("flow"),mode=find("mode").value,runs=[...rows.children];
    const make=(key,text,glyph)=>{const chip=document.createElement("span");chip.className="team-flow-node";chip.dataset.flow=key;chip.append(icon(glyph),text);return chip;};
    const arrow=()=>{const el=icon("chevron");el.classList.add("team-flow-arrow");return el;};
    const stages=document.createElement("div");stages.className="team-flow-stages";stages.dataset.mode=mode;
    runs.forEach((row,i)=>{
      const isMcp=row.querySelector("[data-role-kind]").value==="mcp";
      const final=mode==="review"&&i===runs.length-1;
      const title=row.querySelector("input").value.trim()||"مرحلهٔ "+(i+1).toLocaleString("fa-IR-u-nu-latn");
      const button=document.createElement("button");button.type="button";button.className="team-flow-node";
      button.title=title;button.append(icon(isMcp?"cloud":final?"check":"spark"),title);
      if(i&&(mode==="sequence"||final))stages.append(arrow());
      button.onclick=()=>{find("advanced").open=true;row.openEditor?.(true);row.scrollIntoView({block:"nearest"});row.querySelector("input").focus({preventScroll:true});};
      stages.append(button);
    });
    flow.replaceChildren(make("input","ورودی","chat"),arrow(),stages,arrow(),make("output","نتیجه","book"));
  }
  const names=["معمار پروژه","بازبین رابط کاربری","بازبین تست‌ها","نویسندهٔ مستندات"];
  const teamIcons={build:"spark",review:"code",debug:"search",release:"deploy",editorial:"book",product:"code"};
  const teamNotes={build:"معماری، طراحی، تست و جمع‌بندی",review:"منطق و تست‌ها",debug:"علت خطا و شرایط تکرار",release:"بسته و سازگاری"};
  Object.assign(teamNotes,{editorial:"پژوهش، نوشتن و بازبینی",product:"نیاز کاربر، طراحی و ارزیابی"});
  for(const key of ["build","editorial","product"]){const option=document.createElement("option");option.value=key;option.textContent=presets[key][0];find("preset").append(option);}
  let chosenPreset="";
  const launch=document.createElement("button");
  launch.id="launch-team";launch.type="button";launch.title="کار با تیم ایجنت‌ها";
  launch.setAttribute("aria-controls",panel.id);
  const badge=document.createElement("span");
  badge.textContent="تیم";
  launch.append(icon("spark"),badge);
  composer.querySelector(".composer-tools").append(launch);
  launch.onclick=()=>{
    if(!panel.hidden){close(true);return;}
    if(!canUseAccount())document.getElementById("agent-page-open").click();
    const draft=getView().draft.trim();
    if(!find("brief").value&&draft.length<=1600)find("brief").value=draft;
    find("advanced").open=false;
    show(hasActive);
  };
  const cards=document.getElementById("agent-team-templates");
  for(const [key,[name]] of Object.entries(presets)){
    const card=document.createElement("button"),label=document.createElement("strong"),sub=document.createElement("small");
    card.type="button";card.dataset.agentTemplate=key;label.textContent=name;sub.textContent=teamNotes[key];
    card.append(icon(teamIcons[key]),label,sub);cards.append(card);
    card.onclick=()=>{if(applyPreset(key)){find("advanced").open=false;show(false);}};
  }
  let roleSequence=0;
  function refreshRoleLabels(){
    [...rows.children].forEach((row,i)=>{
      row.querySelector("[data-role-index]").textContent=(i+1).toLocaleString("fa-IR-u-nu-latn");
      row.querySelector("[data-role-heading]").textContent=row.querySelector("[data-role-name]").value.trim()||"نقش بدون نام";
      const final=find("mode").value==="review"&&i===rows.children.length-1;
      row.querySelector("[data-role-summary]").textContent=final?"بازبین نهایی":row.querySelector("[data-role-kind]").value==="mcp"?"پیام‌رسان":"ایجنت";
    });
  }
  function roster(){

    find("type").textContent=find("name").value.trim()||presets[chosenPreset]?.[0]||"تیم دلخواه";
    find("roster").textContent=[...rows.children].map(r=>r.querySelector("input").value.trim()).filter(Boolean).join("، ");
    find("policy").textContent=[...rows.children].some(r=>outbound(r.readStep()?.action))?"ارسال با تأیید":"بدون تغییر فایل";
    refreshRoleLabels();paintFlow();
  }
  rows.addEventListener("input",roster);find("name").addEventListener("input",roster);
  const updateRows=()=>{
    add.disabled=rows.children.length>=6;
    [...rows.children].forEach((row,i)=>{
      row.querySelector("legend").textContent="مرحلهٔ "+(i+1).toLocaleString("fa-IR-u-nu-latn")+(find("mode").value==="review"&&i===rows.children.length-1?" · بازبین نهایی":"");
      row.querySelector("[data-team-up]").disabled=i===0;
      row.querySelector("[data-team-down]").disabled=i===rows.children.length-1;
      row.querySelector("[data-team-remove]").disabled=rows.children.length<=2;
    });
    roster();
  };
  function addRole(role,task,step){
    if(rows.children.length>=6)return;
    const row=document.createElement("fieldset");
    row.innerHTML='<legend class="sr-only"></legend><button type="button" class="team-member-toggle" aria-expanded="false"><span data-role-index></span><bdi data-role-heading dir="auto"></bdi><small data-role-summary></small></button><div class="team-member-body" hidden><label>نام نقش <input maxlength="60" data-role-name></label><label>وظیفهٔ عضو <textarea rows="2" maxlength="4000" data-role-task placeholder="این عضو چه کاری انجام دهد؟"></textarea></label><label>نوع مرحله <select data-role-kind><option value="agent">ایجنت</option><option value="mcp">عملیات پیام‌رسان</option></select></label><label data-role-connector hidden>پیام‌رسان <select></select></label><label data-role-action hidden>عملیات <select></select></label><label data-role-destination hidden>مقصد مجاز <select></select></label><label data-role-text hidden>متن دقیق پیام <textarea rows="3" maxlength="3000"></textarea></label><label data-role-message hidden>شناسهٔ پیام برای ویرایش <input maxlength="64" dir="ltr"></label><div class="team-role-actions"><button type="button" data-team-up aria-label="بردن نقش به بالا">↑</button><button type="button" data-team-down aria-label="بردن نقش به پایین">↓</button><button type="button" data-team-remove>حذف نقش</button></div></div>';
    const toggle=row.querySelector(".team-member-toggle"),editor=row.querySelector(".team-member-body");
    toggle.append(icon("chevron"));editor.id="team-member-"+(++roleSequence);toggle.setAttribute("aria-controls",editor.id);
    row.openEditor=open=>{
      if(open)for(const sibling of rows.children)if(sibling!==row)sibling.openEditor?.(false);
      toggle.setAttribute("aria-expanded",String(!!open));editor.hidden=!open;
    };
    toggle.onclick=()=>row.openEditor(editor.hidden);
    row.querySelector("textarea").value=task||"";
    row.querySelector("input").value=role||names.find(name=>![...rows.children].some(node=>node.querySelector("input").value===name))||("عضو "+(rows.children.length+1));
    const type=row.querySelector("[data-role-kind]"), connector=row.querySelector("[data-role-connector] select"), action=row.querySelector("[data-role-action] select"), destination=row.querySelector("[data-role-destination] select");
    const outgoingText=row.querySelector("[data-role-text] textarea"),messageId=row.querySelector("[data-role-message] input");
    outgoingText.value=step?.args?.text||"";messageId.value=step?.args?.messageId||"";
    type.value=step?.kind==="mcp"?"mcp":"agent";
    const choices=(select,values,selected)=>{select.replaceChildren(...values.map(([id,text])=>new Option(text,id)));if(values.some(([id])=>id===selected))select.value=selected;};
    function sync(preferred={}){
      const mcp=type.value==="mcp", c=preferred.connector??connector.value,a=preferred.action??action.value,d=preferred.args?.destination??destination.value;
      type.options[1].disabled=connectors.length===0;
      row.querySelector("textarea").parentElement.hidden=mcp;
      connector.parentElement.hidden=action.parentElement.hidden=!mcp;
      choices(connector,[[ "","انتخاب پیام‌رسان"],...connectors.map(x=>[x.name,connectorLabel(x.name)])],c);
      const verified=connectors.find(x=>x.name===connector.value);
      choices(action,[[ "","انتخاب عملیات"],...(verified?.capabilities||[]).filter(x=>x==="identity"||verified.destinations?.length).map(x=>[x,actionLabels[x]])],a);
      choices(destination,[[ "","انتخاب مقصد"],...(verified?.destinations||[]).map(x=>[x,x])],d);
      destination.parentElement.hidden=!mcp||!["destination","send","edit"].includes(action.value);
      outgoingText.parentElement.hidden=!mcp||!outbound(action.value);
      messageId.parentElement.hidden=!mcp||action.value!=="edit";
    }
    let savedStep=step?.kind==="mcp"?step:null;
    type.onchange=connector.onchange=action.onchange=destination.onchange=()=>{savedStep=null;sync();roster();};
    row.refreshConnectors=()=>{sync(savedStep||{});if(savedStep&&connectors.some(c=>c.name===savedStep.connector))savedStep=null;};
    row.refreshConnectors();
    row.readStep=()=>type.value==="mcp"?{kind:"mcp",connector:connector.value,action:action.value,args:{...(action.value!=="identity"?{destination:destination.value}:{}),...(outbound(action.value)?{text:outgoingText.value}:{}),...(action.value==="edit"?{messageId:messageId.value.trim()}:{})}}:null;
    row.querySelector("[data-team-remove]").onclick=()=>{if(rows.children.length<=2)return;const next=row.nextElementSibling||row.previousElementSibling;row.remove();updateRows();next?.querySelector(".team-member-toggle").focus();};
    row.querySelector("[data-team-up]").onclick=()=>{if(row.previousElementSibling){rows.insertBefore(row,row.previousElementSibling);updateRows();row.querySelector("input").focus();}};
    row.querySelector("[data-team-down]").onclick=()=>{if(row.nextElementSibling){rows.insertBefore(row.nextElementSibling,row);updateRows();row.querySelector("input").focus();}};
    rows.append(row);updateRows();return row;
  }
  for(let i=0;i<2;i++)addRole();
  add.onclick=()=>{const row=addRole();row?.openEditor(true);row?.querySelector("input").focus();};
  const tabBar=find("compose").parentElement;
  const tabHost=document.createElement("div");tabHost.className="team-view-tabs";tabHost.hidden=true;tabBar.append(tabHost);
  let tabControl,tabBundle,activeTeamTab,panelMotion;
  const tabProps=()=>({items:[
    {value:"build",label:find("compose").textContent.trim(),icon:"M3 12h18m-9-9v18"},
    {value:"history",label:find("history").textContent.trim(),icon:"M4 20h16M6 17v-6m6 6V7m6 10V4",disabled:find("history").disabled}
  ],value:activeTeamTab||"build",label:tabBar.getAttribute("aria-label"),onChange:id=>find(id==="history"?"history":"compose").click()});
  function mountTeamTabs(){
    if(tabControl||tabBundle)return;
    tabBundle=import("./react-controls.js").then(({mountReactTabs})=>{
      if(!panel.isConnected)return;
      const focused=document.activeElement,wasFocused=focused===find("compose")||focused===find("history");
      tabHost.hidden=false;
      try{tabControl=mountReactTabs(tabHost,tabProps());}catch(error){tabHost.hidden=true;throw error;}
      tabBar.classList.add("team-tabs-enhanced");
      if(wasFocused)tabHost.querySelector('button[aria-pressed=true]')?.focus({preventScroll:true});
    }).catch(()=>{}).finally(()=>{tabBundle=null;});
  }
  const tabs=history=>{
    const next=history?"history":"build",changed=activeTeamTab!==undefined&&next!==activeTeamTab;
    activeTeamTab=next;
    find("compose").setAttribute("aria-pressed",String(!history));
    find("history").setAttribute("aria-pressed",String(history));
    find("setup").hidden=history;results.hidden=!history;
    if(!panel.hidden)conversation.scrollTop=0;
    tabControl?.update(tabProps());
    if(changed&&!panel.hidden){
      panelMotion?.cancel();
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&document.documentElement.dataset.prefMotion!=="reduce"){
        panelMotion=(history?results:find("setup")).animate([{opacity:.55,translate:"0 5px"},{opacity:1,translate:"0 0"}],
          {duration:185,easing:"cubic-bezier(.16,1,.3,1)"});
      }
    }
  };
  find("compose").onclick=()=>tabs(false);
  find("history").onclick=()=>{if(canUseAccount()){tabs(true);void refresh();}};
  function close(restore=false){if(panel.hidden)return;panel.hidden=true;launch.setAttribute("aria-expanded","false");trigger.setAttribute("aria-expanded","false");trigger.textContent=activeTitle;conversation.scrollTop=previousTop;if(restore&&!composer.hidden)document.getElementById("prompt").focus({preventScroll:true});}
  find("close").onclick=()=>close(true);
  panel.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();close(true);}});
  let draftContext="",activeTitle="تیم دلخواه";
  find("context").onchange=()=>{
    if(!find("context").checked){draftContext="";return;}
    draftContext=getView().draft.trim();
    if(!draftContext){find("context").checked=false;setStatus("کادر گفتگو خالی است.");return;}
    setStatus("متن فعلی گفتگو برای این اجرا ثبت شد.");
  };
  function applyPreset(key){
    if(key===chosenPreset)return true;
    const preset=presets[key],prior=presets[chosenPreset];
    const edited=find("name").value.trim()!==(prior?.[0]||"")||
      rows.children.length!==(prior?.[1].length||2)||[...rows.children].some((row,i)=>
        row.querySelector("input").value.trim()!==(prior?.[1][i]?.[0]||names[i])||
        row.querySelector("textarea").value.trim()!==(prior?.[1][i]?.[1]||""));
    if(edited&&!window.confirm("نام و نقش‌های تیم با الگوی جدید جایگزین بشن؟ شرح کار باقی می‌مونه.")){
      find("preset").value=chosenPreset;return false;
    }
    chosenPreset=key;rows.replaceChildren();find("name").value=preset?.[0]||"";
    if(preset)for(const [role,task] of preset[1])addRole(role,task);
    else for(let i=0;i<2;i++)addRole();
    find("preset").value=key;find("mode").value=["build","editorial","product"].includes(key)?"review":"parallel";updateMode();updateRows();return true;
  }
  find("preset").onchange=()=>applyPreset(find("preset").value);
  let templates=[],templateRequest=0;
  function memberValues(){return [...rows.children].map(row=>({role:row.querySelector("input").value.trim(),...(row.readStep()||{task:row.querySelector("textarea").value.trim()})}));}
  const exportButton=document.createElement("button");exportButton.type="button";exportButton.textContent="خروجی n8n";
  exportButton.title="فقط ساختار نقش‌ها؛ بدون وظایف، اطلاعات اتصال یا داده‌های پروژه";
  find("template-load").parentElement.append(exportButton);
  exportButton.onclick=async()=>{
    try{const {downloadN8nWorkflow}=await import("./n8n-export.js");downloadN8nWorkflow({name:find("name").value,mode:find("mode").value,model:getView().model,members:memberValues()});}
    catch(error){setStatus(error.message);}
  };
  function validMember(m,hasContext){
    if(m.kind!=="mcp")return !!(m.task||hasContext);
    const c=connectors.find(x=>x.name===m.connector);
    return !!(c?.capabilities.includes(m.action)&&(m.action==="identity"||c.destinations?.includes(m.args.destination))&&(!outbound(m.action)||m.args.text?.trim())&&(m.action!=="edit"||m.args.messageId));
  }
  async function loadConnectors(){
    const token=++connectorRequest;
    try{
      const data=await api("integrations");if(token!==connectorRequest||panel.hidden)return;
      connectors=(data.servers||[]).filter(x=>x.type==="messenger"&&x.enabled&&x.hasSecrets&&Array.isArray(x.capabilities)&&x.capabilities.some(c=>Object.hasOwn(actionLabels,c))).map(x=>({...x,capabilities:x.capabilities.filter(c=>Object.hasOwn(actionLabels,c))}));
      [...rows.children].forEach(row=>row.refreshConnectors());
    }catch(error){if(token===connectorRequest&&!error.stale){connectors=[];[...rows.children].forEach(row=>row.refreshConnectors());}}
  }
  function setTemplateButtons(){
    find("template-load").disabled=find("template-delete").disabled=!canUseAccount()||!find("saved").value;
    find("template-save").disabled=!canUseAccount();
  }
  async function loadTemplates(selected=find("saved").value){
    if(!canUseAccount())return;
    const token=++templateRequest;
    try{
      const data=await api("team-templates");if(token!==templateRequest||panel.hidden)return;
      templates=Array.isArray(data.templates)?data.templates:[];
      const list=find("saved");list.replaceChildren(new Option("انتخاب ترکیب",""));
      for(const template of templates)list.append(new Option(template.name,template.id));
      list.value=templates.some(x=>x.id===selected)?selected:"";setTemplateButtons();
    }catch(error){if(token===templateRequest&&!error.stale)setTemplateButtons();}
  }
  find("saved").onchange=setTemplateButtons;setTemplateButtons();
  find("template-load").onclick=()=>{
    const template=templates.find(x=>x.id===find("saved").value);if(!template)return;
    if((find("brief").value.trim()||memberValues().some(x=>x.task))&&!window.confirm("ترکیب فعلی جایگزین شود؟"))return;
    chosenPreset="";find("preset").value="";find("name").value=template.name;find("brief").value="";find("brief").removeAttribute("aria-invalid");find("context").checked=false;draftContext="";
    find("mode").value=Object.hasOwn(modeNotes,template.mode)?template.mode:"parallel";updateMode();
    rows.replaceChildren();for(const member of template.members.slice(0,6))addRole(member.role,member.task,member);
    while(rows.children.length<2)addRole();
    setStatus("ترکیب باز شد.");find("name").focus();
  };
  find("template-save").onclick=async()=>{
    if(!canUseAccount())return;
    const name=find("name").value.trim(),members=memberValues();
    if(!name||members.some(m=>!m.role||!validMember(m,false))||new Set(members.map(m=>m.role.toLocaleLowerCase())).size!==members.length){setStatus("برای ذخیره، نام تیم و نام و وظیفهٔ متمایز هر عضو را وارد کن.");return;}
    const button=find("template-save");button.disabled=true;
    const templateId=find("saved").value||undefined;
    if(templateId&&!window.confirm("ترکیب انتخاب‌شده به‌روزرسانی شود؟")){button.disabled=false;return;}
    try {const saved=await api("team-templates","POST",{templateId,name,mode:find("mode").value,members});
      await loadTemplates(saved.id);setStatus("ترکیب ذخیره شد؛ متن کوتاه درخواست و پیش‌نویس چت ذخیره نشدند.");
    } catch(error){if(!error.stale)setStatus(error.message);}finally{button.disabled=false;}
  };
  find("template-delete").onclick=async()=>{
    if(!canUseAccount())return;
    const templateId=find("saved").value;if(!templateId||!window.confirm("ترکیب ذخیره‌شده حذف شود؟"))return;
    try{await api("team-templates","POST",{action:"remove",templateId});await loadTemplates("");setStatus("ترکیب حذف شد.");}
    catch(error){if(!error.stale)setStatus(error.message);}
  };
  let drafting=false;
  const draftButton=find("draft"),draftStatus=find("draft-status");
  function draftView(view=getView()){
    const ready=!!view.model&&view.canDraftTeam!==false;
    draftButton.disabled=drafting||!ready||!find("brief").value.trim();
    find("draft-cost").hidden=!find("brief").value.trim();
    find("draft-cost").textContent=ready?'با روش پرداخت فعال حساب':
      'برای پیش‌نویس خودکار، مدل قابل استفاده لازم است. ساخت دستی همچنان در دسترس است.';
    return ready;
  }
  find("draft-model").onclick=()=>onModel?.();
  find("example").onclick=()=>{
    find("brief").value="برای یک کانال فناوری، تیم کوچکی می‌خواهم که موضوع‌های تازه پیشنهاد دهد، متن پست فارسی بنویسد و پیش از انتشار، ادعاها و لحن متن را بررسی کند. هیچ‌چیز خودکار منتشر نشود.";
    draftView();find("brief").focus();
  };
  draftButton.onclick=async()=>{
    const view=getView(), brief=find("brief").value.trim();
    if(drafting||!draftView(view)||!brief)return;
    const approve=window.confirm("ارسال این شرح برای پیش‌نویس به مدل "+view.modelName+" را تأیید می‌کنی؟ این درخواست از روش پرداخت فعال حساب استفاده می‌کند و تیم را اجرا نمی‌کند.");
    if(!approve)return;
    const fingerprint=()=>JSON.stringify([find('name').value,find('mode').value,memberValues()]);
    const startingForm=fingerprint();
    drafting=true;draftView();draftStatus.textContent="مدل در حال آماده‌کردن پیش‌نویس است…";
    try{
      const data=await api("teams/draft","POST",{model:view.model,brief,confirmed:true});
      if(panel.hidden||getView().model!==view.model||find("brief").value.trim()!==brief)return;
      if(fingerprint()!==startingForm){draftStatus.textContent="فرم هنگام ساخت پیش‌نویس تغییر کرد. برای حفظ تغییراتت، نتیجه جایگزین نشد.";return;}
      const draft=data.draft;
      find("name").value=draft.name;find("mode").value=draft.mode;find("preset").value="";chosenPreset="";
      rows.replaceChildren();for(const member of draft.members)addRole(member.role,member.task);
      updateMode();updateRows();find("advanced").open=true;
      draftStatus.textContent="پیش‌نویس آماده است. نقش‌ها را بخوان و ویرایش کن؛ هیچ تیمی ذخیره یا اجرا نشده است.";
    }catch(error){if(!error.stale)draftStatus.textContent=error.message;}
    finally{drafting=false;draftView();}
  };
  function showPrice(view){
    draftView(view);
    for(const key of ["draft-model","model"]){const target=find(key);target.querySelector(".provider-badge")?.remove();if(view.model)target.prepend(providerBadge(view.modelProvider||view.modelName,view.model));}
    find("price").title=view.tariff||"";
    find("price").textContent=view.tariff?view.modelName+" · "+view.tariff:"تعرفه در فهرست مدل‌های پاستا";
  }
  find("model").onclick=()=>onModel?.();
  composer.addEventListener("change",()=>{if(!panel.hidden)showPrice(getView());});
  function canUseAccount(){return getView().canRunTeam??!composer.hidden;}
  function show(history){
    const online=canUseAccount();
    if(online){trigger.closest("dialog")?.close();conversation.prepend(panel);}
    else document.querySelector("#agent-page .agent-page-content")?.append(panel);
    history=history&&online;
    find("history").disabled=!online;historyButton.disabled=!online;
    run.disabled=!online||submitting||hasActive;setTemplateButtons();
    const view=getView();find("context-row").hidden=!view.draft.trim();
    if(find("context-row").hidden){find("context").checked=false;draftContext="";}
    showPrice(view);roster();
    if(panel.hidden)previousTop=conversation.scrollTop;
    panel.hidden=false;launch.setAttribute("aria-expanded","true");trigger.setAttribute("aria-expanded","true");trigger.textContent="بازگشت به گفتگو";
    tabs(history);mountTeamTabs();mountMode();requestAnimationFrame(()=>{
      if(panel.hidden)return;
      (history?panel.querySelector("h2"):find("brief")).focus({preventScroll:true});
    });
    conversation.scrollTop=0;
    if(online){void refresh();void loadTemplates();void loadConnectors();}
    else {find("advanced").open=true;setStatus("در حالت دستی می‌توانی تیم را طراحی کنی و فایل n8n بگیری. اجرا، پیش‌نویس با مدل و ذخیرهٔ الگو به حساب و صورتحساب فعال پاستا نیاز دارند.");}
  }
  trigger.onclick=()=>{if(!panel.hidden){trigger.closest("dialog")?.close();close(true);return;}find("advanced").open=false;show(false);};
  historyButton.onclick=()=>{if(canUseAccount())show(true);};
  document.getElementById("agent-page")?.addEventListener("close",()=>{if(!canUseAccount())close();});
  let timer=0, viewing=null, snapshot="", revision=0, selectedTeam=null, loading=false, submitting=false, hasActive=false;
  const labels={approval:"در انتظار تأیید شما",unknown:"نتیجه نامشخص",queued:"در صف",submitted:"در صف",running:"در حال کار",complete:"تمام شد",failed:"ناموفق",cancelled:"متوقف شد",interrupted:"ناتمام"};
  const setStatus=text=>{status.textContent=text;};
  find("brief").addEventListener("input",()=>{
    draftView();
    if(find("brief").getAttribute("aria-invalid")==="true"){
      find("brief").removeAttribute("aria-invalid");setStatus("");
    }
  });
  function render(teams,id) {
    const current=teams.find(team=>team.id===selectedTeam)||teams[0];
    const expanded=new Set([...results.querySelectorAll("details[open]")].map(node=>node.dataset.worker));
    const signature=JSON.stringify([teams,current?.id]);if(snapshot===signature)return;snapshot=signature;
    if(!codingRun)paintChatCard(teams[0],id);
    results.replaceChildren();
    if(!current){results.textContent="هنوز تیمی برای این گفتگو اجرا نشده.";hasActive=false;run.disabled=!canUseAccount()||submitting;activeTitle="تیم دلخواه";trigger.textContent=panel.hidden?activeTitle:"بازگشت به گفتگو";return;}
    const label=document.createElement("label"), picker=document.createElement("select");
    label.append("نتیجهٔ اجرا",picker);
    for(const team of teams){const option=document.createElement("option");option.value=team.id;option.textContent=team.name;picker.append(option);}
    picker.value=current.id;
    picker.onchange=()=>{selectedTeam=picker.value;revision++;void refresh();};
    results.append(label);
    const leader=makeLeader(current.leader);if(leader)results.append(leader);
    const reviewTitle=document.createElement("h3");reviewTitle.textContent="بازبینی تیم";results.append(reviewTitle);
    const reviewHelp=document.createElement("p");reviewHelp.textContent="وضعیت و نتیجهٔ اعضا اینجاست. هیچ اقدام بیرونی بدون تأیید جداگانه انجام نمی‌شود.";reviewHelp.className="muted";results.append(reviewHelp);
    const reuse=document.createElement("button");reuse.type="button";reuse.textContent="استفاده دوباره از این ترکیب";
    reuse.onclick=()=>{
      if(id!==getView().id)return;
      if((find("brief").value.trim()||[...rows.querySelectorAll("textarea")].some(x=>x.value.trim()))&&!window.confirm("ترکیب فعلی و متن آن جایگزین شوند؟"))return;
      chosenPreset="";find("preset").value="";find("brief").value="";find("brief").removeAttribute("aria-invalid");find("context").checked=false;draftContext="";
      find("name").value=current.name||"";find("mode").value=Object.hasOwn(modeNotes,current.mode)?current.mode:"parallel";updateMode();
      rows.replaceChildren();for(const member of current.members.slice(0,6))addRole(member.role,member.task,member);
      while(rows.children.length<2)addRole();
      find("advanced").open=true;setStatus("");tabs(false);find("name").focus();
    };results.append(reuse);
    const progress=document.createElement("section"),summary=document.createElement("strong"),meter=document.createElement("progress");
    const completeCount=current.members.filter(member=>member.phase==="complete").length;
    const waiting=current.members.filter(member=>member.phase==="approval").length;
    progress.className="team-progress";
    summary.textContent=completeCount.toLocaleString("fa-IR-u-nu-latn")+" از "+current.members.length.toLocaleString("fa-IR-u-nu-latn")+" کار تکمیل شده"+(waiting?" · "+waiting.toLocaleString("fa-IR-u-nu-latn")+" در انتظار تأیید":"");
    meter.max=current.members.length||1;meter.value=completeCount;meter.setAttribute("aria-label",summary.textContent);
    progress.append(summary,meter);results.append(progress);
    for(const member of current.members){
      const worker=document.createElement("details"), title=document.createElement("summary"), output=document.createElement("div");
      worker.dataset.worker=member.id||member.role;worker.open=member.phase==="approval"||expanded.has(worker.dataset.worker);
      title.className="f-worker-status";
      const signal={approval:"waiting",unknown:"waiting",running:"running",complete:"done",failed:"failed",cancelled:"cancelled",interrupted:"waiting"};
      title.append(statusMark(signal[member.phase]),member.role+" · "+(labels[member.phase]||labels.queued));
      output.className="agent-team-output";output.dir="auto";
      renderChatMarkdown(output,member.output||member.task||(outbound(member.action)?"مرحلهٔ پیام‌رسان با تأیید دستی":"مرحلهٔ خواندن از پیام‌رسان"));
      if(member.phase==="complete"&&member.output){
        const use=document.createElement("button");use.type="button";use.textContent="افزودن نتیجه به پیش‌نویس";
        use.onclick=()=>{if(id===getView().id&&onUse([{role:member.role,output:member.output}]))close();};output.append(use);
      }
      if(member.phase==="unknown"){
        const warning=document.createElement("p");warning.className="team-outbound-warning";warning.textContent="ممکن است عملیات انجام شده باشد. مقصد را بررسی کن؛ این عملیات خودکار تکرار نمی‌شود.";output.prepend(warning);
      }
      if(member.phase==="approval"&&outbound(member.action)&&member.stepId&&member.reviewKey){
        const review=document.createElement("section");review.className="team-outbound-review";
        const heading=document.createElement("strong");heading.textContent="قبل از اجرا، مقصد و متن دقیق را بررسی کن.";review.append(heading);
        for(const [caption,value] of [["پیام‌رسان",connectorLabel(member.connector)],["مقصد",member.args?.destination],...(member.action==="edit"?[["شناسهٔ پیام",member.args?.messageId]]:[]),["متن",member.args?.text]]){
          const label=document.createElement("b");label.textContent=caption;
          const plain=document.createElement("pre");plain.dir="auto";plain.textContent=String(value??"");review.append(label,plain);
        }
        const confirm=document.createElement("button");confirm.type="button";confirm.className="primary";
        confirm.textContent=member.action==="edit"?"تأیید و ویرایش":"تأیید و ارسال";
        confirm.onclick=async()=>{
          if(confirm.disabled||id!==getView().id)return;
          confirm.disabled=true;
          try{await api("teams/approve","POST",{id,teamId:current.id,stepId:member.stepId,reviewKey:member.reviewKey});await refresh();}
          catch(error){if(!error.stale){setStatus("تأیید قطعی نشد؛ وضعیت را بررسی کن. "+error.message);void refresh();}}
        };
        review.append(confirm);output.append(review);
      }
      worker.append(title,output);results.append(worker);
    }
    const active=current.members.some(member=>activePhases.includes(member.phase));
    if(active){
      const stop=document.createElement("button");stop.type="button";stop.textContent="توقف تیم";results.append(stop);
      stop.onclick=async()=>{stop.disabled=true;try{await api("teams/stop","POST",{id,teamId:current.id});await refresh();}catch(error){if(!error.stale)setStatus(error.message);}finally{stop.disabled=false;}};
    }
    const complete=current.members.filter(member=>member.phase==="complete"&&member.output);
    if(complete.length>1){
      const use=document.createElement("button");use.type="button";use.textContent="افزودن همهٔ نتیجه‌ها به پیش‌نویس";
      use.onclick=()=>{if(id===getView().id&&onUse(complete))close();};results.append(use);
    }
    const count=teams[0]?.members.filter(member=>activePhases.includes(member.phase)).length||0;
    activeTitle=count?"تیم · "+count.toLocaleString("fa-IR-u-nu-latn")+" فعال":"تیم دلخواه";
    badge.textContent=count?count.toLocaleString("fa-IR-u-nu-latn")+" فعال":"تیم";
    launch.classList.toggle("running",count>0);
    if(panel.hidden)trigger.textContent=activeTitle;
    hasActive=count>0;run.disabled=!canUseAccount()||submitting||hasActive;
  }
  async function refresh(force=false){
    clearTimeout(timer);
    const {id,teamNoticeScope}=getView();
    if(!id||!canUseAccount()||(panel.hidden&&!hasActive&&!force))return;
    if(viewing!==id){viewing=id;snapshot="";selectedTeam=null;results.replaceChildren();setStatus("");}
    if(loading){timer=setTimeout(refresh,240);return;}
    loading=true;const observed=revision;
    try{
      const data=await api("teams?id="+encodeURIComponent(id)+(selectedTeam?"&team="+encodeURIComponent(selectedTeam):""));
      if(observed===revision&&getView().id===id){
        if(Array.isArray(data.teams))observeTeams("teams",id,data.teams,teamNoticeScope);
        render(data.teams,id);if(hasActive)timer=setTimeout(refresh,panel.hidden?3500:1800);
      }
    }catch(error){if(observed===revision&&getView().id===id&&!error.stale){setStatus(error.message);if(hasActive)timer=setTimeout(refresh,6000);}}
    finally{loading=false;}
  }
  new MutationObserver(()=>{if(composer.hidden){close();revision++;clearTimeout(timer);}}).observe(composer,{attributes:true,attributeFilter:["hidden"]});
  let viewId=null;
  run.onclick=async()=>{
    if(!canUseAccount()||submitting||hasActive)return;
    const view=getView(), name=find("name").value.trim()||"تیم بررسی";
    const brief=find("brief").value.trim(),context=find("context").checked&&!find("context-row").hidden?draftContext:"";
    const baseline=presets[chosenPreset]?.[1];
    const members=memberValues();
    showPrice(view);
    if(!view.model){setStatus("ابتدا یک مدل انتخاب کنید.");return;}
    const hasManualTasks=members.every(member=>member.kind==="mcp"||member.task)&&(!baseline||members.some((member,i)=>member.task!==baseline[i]?.[1]));
    if(!brief&&!context&&!hasManualTasks){find("brief").setAttribute("aria-invalid","true");setStatus("اول بنویس تیم چی رو بررسی کنه.");find("brief").focus();return;}
    find("brief").removeAttribute("aria-invalid");
    if(members.some(member=>!member.role||!validMember(member,brief||context))||(find("mode").value==="review"&&members.at(-1)?.kind==="mcp")){
      setStatus("برای هر عضو یک نقش مشخص کن.");find("advanced").open=true;return;
    }
    if(new Set(members.map(member=>member.role.toLocaleLowerCase())).size!==members.length){setStatus("برای هر عضو نام نقش متفاوتی انتخاب کنید.");return;}
    if(brief||context)for(const member of members)if(member.kind!=="mcp")member.task=[member.task,brief&&"شرح مشترک کار:\n"+brief,context&&"متن فعلی گفتگو:\n"+context].filter(Boolean).join("\n\n");
    if(members.some(member=>member.task?.length>4000)){setStatus("متن وظیفه با شرح مشترک برای هر عضو باید حداکثر 4000 نویسه باشد.");return;}
    const observed=revision;let id=view.id;
    submitting=true;run.disabled=true;setStatus("در حال راه‌اندازی ایجنت‌ها…");
    try{
      if(!id){id=await ensureSession();if(!id||observed!==revision)return;viewId=id;viewing=id;}
      const started=await api("teams","POST",{id,model:view.model,name,mode:find("mode").value,members});
      if(started.team)observeTeams("teams",id,[started.team],view.teamNoticeScope,true);
      if(observed!==revision||id!==getView().id)return;
      setStatus("");selectedTeam=null;revision++;hasActive=true;tabs(true);await refresh();
    }catch(error){if(!error.stale&&observed===revision)setStatus(error.message);}
    finally{
      submitting=false;run.disabled=!canUseAccount()||hasActive;
      if(!view.id&&id&&id===getView().id)void onCreated();
    }
  };
  const workTeams=workTeamsUI({api,getView,onModel,start:fromChat,review:run=>reviewCoding(run,{leaderOnly:true})});
  return {fromChat,reset(force=false){workTeams.sync();if(force)resetTeamNotices();const next=getView().id??null;if(!force&&viewId===next)return;viewId=next;close();clearTimeout(codingTimer);codingReview?.close();codingRun=null;codingSession=null;paintChatCard(null);badge.textContent="تیم";launch.classList.remove("running");templateRequest++;connectorRequest++;templates=[];connectors=[];find("saved").replaceChildren(new Option("انتخاب ترکیب",""));setTemplateButtons();viewing=null;selectedTeam=null;snapshot="";hasActive=false;activeTitle="تیم دلخواه";trigger.textContent=activeTitle;results.textContent="هنوز تیمی برای این گفتگو اجرا نشده.";setStatus("");tabs(false);run.disabled=!canUseAccount()||submitting;find("name").value="";find("brief").value="";find("brief").removeAttribute("aria-invalid");chosenPreset="";find("preset").value="";find("mode").value="parallel";updateMode();find("advanced").open=false;find("context").checked=false;draftContext="";rows.replaceChildren();for(let i=0;i<2;i++)addRole();revision++;clearTimeout(timer);if(next&&canUseAccount())queueMicrotask(()=>{void refresh(true);void refreshCoding();});}};
}

