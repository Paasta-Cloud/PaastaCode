import {uiText,uiLocale} from "./locale.js";
import {backendPreviewStatus} from "./backend-preview.js";
import {enhanceTranscriptCopy,writeTranscriptText} from "./transcript-copy.js";
import {modelIssue,toolArgumentIssue,toolInterruption,inputModalities,recoveryInput,unsentProviderDraft} from "./model-issue.js";
import {attachmentCard,inlineImageURL,previewParts} from "./attachment-view.js";
import {renderChatMarkdown as content} from './chat-format.js';
import './task-state.js';
import './review-ui.js';
import {icon,statusMark} from './components.js';
import {observedFileChange,byChangedFile,lineBadge,pathKey} from "./change-metrics.js";
import {codingToolView,renderCodingTool} from "./coding-tool-cards.js";
// OpenCode supplies metadata.display for file reads. Older saved conversations may
// contain only its text envelope; recognize that shape without interpreting HTML.
const measure=(value)=>Number.isSafeInteger(value)&&value>=0?value:null;
const displayPath=(value)=>typeof value==="string"&&value.length<=2048&&!/[\r\n\0]/.test(value)?value:"";
export function readPresentation(output,display){
  if(display&&typeof display==="object"){
    const path=displayPath(display.path);
    if(display.type==="directory"&&Array.isArray(display.entries)&&display.entries.length<=4000&&
       display.entries.every(x=>typeof x==="string"&&x.length<=4096))
      return {type:"directory",path,entries:display.entries,total:measure(display.totalEntries),partial:display.truncated===true||display.offset>1};
    if(display.type==="file"&&typeof display.text==="string"&&display.text.length<=150000&&measure(display.lineStart)>0){
      const lines=display.text===""&&display.lineEnd<display.lineStart?[]:display.text.split(/\r?\n/);
      if(lines.length<=4000)return {type:"file",path,lines,start:display.lineStart,total:measure(display.totalLines),partial:display.truncated===true||display.lineStart>1};
    }
  }
  if(typeof output!=="string"||output.length>180000)return null;
  const lines=output.replaceAll("\r\n","\n").split("\n"),pathLine=lines[0]?.match(/^<path>(.+)<\/path>$/);
  if(!pathLine)return null;
  const path=displayPath(pathLine[1]);
  if(lines[1]==="<type>directory</type>"&&lines[2]==="<entries>"&&lines.at(-1)==="</entries>"){
    const end=lines.at(-2)?.match(/^\((?:(\d+) entries|Showing \d+ of (\d+) entries\. .+)\)$/);
    if(!end)return null;
    const entries=lines.slice(3,-2).filter(Boolean);
    return entries.length<=4000?{type:"directory",path,entries,total:measure(Number(end[1]??end[2])),partial:!!end[2]}:null;
  }
  if(lines[1]==="<type>file</type>"&&lines[2]==="<content>"){
    const closing=lines.indexOf("</content>",3),tail=lines[closing-1]||"",body=lines.slice(3,closing);
    if(closing<4||!/^\((?:End of file - total \d+ lines|Showing lines \d+-\d+ of \d+\. .+|Output capped at .+)\)$/.test(tail))return null;
    const wrapped=body.slice(0,-1).filter(Boolean).map(line=>line.match(/^([1-9]\d{0,8}): (.*)$/));
    if(wrapped.length>4000||wrapped.some((line,i)=>!line||Number(line[1])!==Number(wrapped[0][1])+i))return null;
    const end=tail.match(/total (\d+) lines|of (\d+)\./);
    return {type:"file",path,lines:wrapped.map(line=>line[2]),start:Number(wrapped[0]?.[1]||1),total:end?measure(Number(end[1]??end[2])):null,partial:!tail.startsWith("(End")||Number(wrapped[0]?.[1]||1)>1};
  }
  return null;
}
// Native OpenCode currently puts live Bash stdout/stderr in metadata.output.
// A timeout still arrives as completed with no exit code; the shell wrapper's
// suffix is distinct from stdout and can be verified against that metadata.
export function terminalReport(part){
  const s=part?.state??{},meta=s.metadata??{},stream=typeof meta.output==="string"?meta.output:null;
  const final=typeof s.output==="string"?s.output:null;
  const exit=Number.isInteger(meta.exit)?meta.exit:null;
  const rawError=typeof s.error==="string"?s.error:"";
  let raw=["running","pending"].includes(s.status)?stream??final??"":final??stream??"";
  let timeoutMs=null;
  if(s.status==="completed"&&exit===null&&stream!==null&&raw.startsWith(stream)){
    const marker=/^\n{2}<shell_metadata>\nshell tool terminated command after exceeding timeout (\d{1,9}) ms\. If this command is expected to take longer and is not waiting for interactive input, retry with a larger timeout value in milliseconds\.\n<\/shell_metadata>\s*$/.exec(raw.slice(stream.length));
    if(marker&&Number(marker[1])>0&&(!Number.isInteger(s.input?.timeout)||s.input.timeout===Number(marker[1]))){
      timeoutMs=Number(marker[1]);raw=stream;
    }
  }
  return {raw,error:rawError,exit,timeoutMs};
}

function reportedBatchRead(part){
 if(part?.tool!=="paasta_workspace_workspace_batch"||part.state?.status!=="completed")return false;
 const input=part.state.input?.operations;
 if(!Array.isArray(input)||!input.length||input.length>12||!input.some(item=>item.tool==="read_ranges"))return false;
 const raw=part.state.output;if(typeof raw!=="string"||raw.length>48000)return false;
 try{
   const data=JSON.parse(raw);
   return Array.isArray(data.results)&&data.results.some(row=>row.tool==="read_ranges"&&row.ok===true&&!row.limited&&row.result!=null);
 }catch{return false;}
}
const terminalKind=part=>part?.type==="tool"&&part.tool==="bash"&&part.state?.status==="running";
function terminalSkeleton(message){
  if(!message.parts?.some(terminalKind))return null;
  return JSON.stringify({...message,parts:message.parts.map(part=>{
    if(!terminalKind(part))return part;
    const {output,...state}=part.state,{output:discarded,...metadata}=state.metadata??{};
    return {...part,state:{...state,metadata}};
  })});
}
// Keep the reading position and expanded tool reports stable during streaming.
// Deployment jobs are Paasta MCP snapshots, not proof inferred from tool success text.
const cloudActions={
  "paasta.deploy_source":"انتشار پروژه روی پاستا",
  "paasta.redeploy_git":"انتشار دوباره از گیت",
  "paasta.restart_project":"راه‌اندازی دوبارهٔ سرویس",
  "paasta.get_deployment_request":"وضعیت درخواست انتشار",
  "paasta.quote_domain":"استعلام دامنه"
};
const cloudStatuses={
  review:["در انتظار تأیید","انتشار شروع نشده است. مقصد و هزینه را در پنل انتشار بررسی کن.","pending"],
  deploying:["در حال استقرار","ساخت یا استقرار هنوز کامل نشده است.","running"],
  ready:["آماده","پاستا آماده‌بودن سرویس را گزارش کرده است.","completed"],
  complete:["عملیات انجام شد","اتمام همین عملیات ثبت شده است؛ این وضعیت تأیید آماده‌بودن سرویس نیست.","completed"],
  failed:["ناموفق","عملیات کامل نشد. پیش از تلاش دوباره وضعیت را در پنل انتشار بررسی کن.","error"],
  rejected:["رد شد","این درخواست از این پنل اجرا نشده است.","unverified"],
  expired:["منقضی شد","مهلت تأیید تمام شده است. پنل انتشار را برای پیش‌نمایش تازه بررسی کن.","unverified"]
};
const cloudNames=new Map(Object.keys(cloudActions).flatMap(name=>[
  ["paasta_"+name,name],["paasta_"+name.replace(".","_"),name]
]));
const cloudUUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cloudTarget=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const cloudQuote=value=>{
  const amount=typeof value==="number"?value:typeof value==="string"&&/^(?:0|[1-9]\d{0,14})(?:\.\d{1,6})?$/.test(value)?Number(value):NaN;
  return Number.isFinite(amount)&&amount>=0&&amount<=Number.MAX_SAFE_INTEGER?amount:null;
};
const cloudLabel=value=>{
  if(typeof value!=="string"||!value||value.length>64||!/^[-_ \p{L}\p{N}]+$/u.test(value)||/(?:paasta|sk|hae)[_-]|bearer/i.test(value))return null;
  return value;
};
const cloudDomain=value=>typeof value==="string"&&value.length<=253&&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);
const cloudText=(value)=>typeof value==="string"&&value.length<=128000?value:null;
const cloudJSON=value=>{try{return JSON.parse(cloudText(value)||"");}catch{return null;}};
export function deploymentToolView(part){
  const action=cloudNames.get(part?.tool);
  if(!action)return null;
  const state=part.state??{},title=uiText(cloudActions[action]),isQuote=action==="paasta.quote_domain";
  const pending=state.status==="running"||state.status==="pending";
  const neutral=(status,badge,message)=>({title,status,badge:uiText(badge),message:uiText(message),facts:[],jobId:null,isQuote});
  if(pending)return neutral(state.status,"در حال دریافت","نتیجهٔ درخواست هنوز ثبت نشده است.");
  if(state.status!=="completed")return neutral("error","نتیجه تأیید نشد",isQuote?"نتیجهٔ استعلام روشن نیست. این ابزار دامنه‌ای ثبت نمی‌کند.":"نتیجهٔ درخواست روشن نیست. وضعیت را در پنل انتشار بررسی کن.");
  const output=cloudJSON(state.output);
  const job=output?.isError===true?null:output?.structuredContent??
    (Array.isArray(output?.content)&&output.content.length===1&&output.content[0]?.type==="text"?cloudJSON(output.content[0].text):output);
  if(isQuote){
    if(!job||!cloudDomain(job.domain)||job.operation!=="register"||!Number.isSafeInteger(job.years)||job.years<1||job.years>10||
       !(typeof job.available==="boolean"||job.available===null)||
       !(job.priceToman===null||typeof job.priceToman==="number"&&cloudQuote(job.priceToman)!==null))
      return neutral("unverified","تعرفه تأیید نشد","نتیجهٔ استعلام قابل‌تأیید نیست. این ابزار دامنه‌ای ثبت نمی‌کند.");
    const requested=state.input?.domain;
    if(requested!==undefined&&(!cloudDomain(requested)||requested.toLowerCase()!==job.domain.toLowerCase()))
      return neutral("unverified","دامنه تأیید نشد","نام دامنه در نتیجه با درخواست یکسان نیست.");
    const available=job.available===true?"قابل ثبت":job.available===false?"در دسترس نیست":"نامشخص";
    const quote=job.priceToman;
    return {...neutral("completed","استعلام انجام شد","این ابزار فقط استعلام می‌گیرد؛ خریدی انجام نشده و هزینه‌ای بابت ثبت کسر نشده است."),project:job.domain,
      facts:[[uiText("امکان ثبت"),uiText(available)],[uiText("مدت ثبت (سال)"),String(job.years),true],
        [uiText("تعرفهٔ اعلام‌شدهٔ ثبت"),quote===null?uiText("نامشخص"):new Intl.NumberFormat(uiLocale()==="en"?"en":"fa-IR-u-nu-latn").format(quote)+" "+uiText("تومان")]]};
  }
  const bad=()=>neutral("unverified","وضعیت تأیید نشد","خروجی قابل‌تأیید نیست. برای مشاهدهٔ وضعیت به پنل انتشار برو.");
  if(!job||typeof job.id!=="string"||!cloudUUID.test(job.id)||typeof job.project!=="string"||!cloudTarget.test(job.project)||
     typeof job.name!=="string"||!Object.hasOwn(cloudActions,job.name)||["paasta.get_deployment_request","paasta.quote_domain"].includes(job.name)||
     typeof job.status!=="string"||!Object.hasOwn(cloudStatuses,job.status)||
     job.status==="ready"&&(job.name==="paasta.restart_project"||job.result?.status!=="ready")||
     job.status==="complete"&&job.name!=="paasta.restart_project"||
     action!=="paasta.get_deployment_request"&&job.name!==action||
     action==="paasta.get_deployment_request"&&job.id!==state.input?.id||
     job.requiresHumanApproval!==undefined&&job.requiresHumanApproval!==(job.status==="review"))return bad();
  const statusKey=job.status==="review"&&Number.isSafeInteger(job.expires)&&Date.now()>job.expires?"expired":job.status;
  const [badge,message,status]=cloudStatuses[statusKey],facts=[];
  if(action!==job.name)facts.push([uiText("عملیات"),uiText(cloudActions[job.name])]);
  const plan=cloudLabel(job.plan?.name),region=cloudLabel(job.region?.name);
  if(plan)facts.push([uiText("پلن"),plan]);
  if(region)facts.push([uiText("ناحیه"),region]);
  const billing=job.billing==="monthly"?"monthly":job.billing==="payg"?"payg":null;
  const quote=billing?cloudQuote(job.plan?.[billing==="monthly"?"monthly_price_toman":"hourly_price_toman"]):null;
  facts.push([uiText("تعرفهٔ پلن ثبت‌شده"),quote===null?uiText("نامشخص"):new Intl.NumberFormat(uiLocale()==="en"?"en":"fa-IR-u-nu-latn").format(quote)+" "+uiText(billing==="monthly"?"تومان در ماه":"تومان در ساعت")]);
  if(job.name==="paasta.deploy_source"){
    const count=job.source?.fileCount;
    if(Number.isSafeInteger(count)&&count>=0)facts.push([uiText("فایل‌های پیش‌نمایش"),String(count),true]);
  }
  return {title,status,badge:uiText(badge),message:uiText(message),project:job.project,jobId:job.id,facts};
}
export function workbench({onDiagnostics,canOpenDiagnostics,onBudget,onProviderBlock,onCompact,onStreamRecovery,onRestoreProviderDraft,onRetryPreview,onContextPoints,contextCost}={}){
  const $=id=>document.getElementById(id),viewport=$("conversation"),messages=$("messages");
  const fileObservations=new WeakMap(),terminalViews=new WeakMap(),terminalSkeletons=new WeakMap();
  document.addEventListener("selectionchange",()=>{for(const card of messages.querySelectorAll(".tool[data-terminal]"))terminalViews.get(card)?.flush();});
  let following=true,latest=[],lastWidth=viewport.clientWidth,lastHeight=viewport.clientHeight;
  const activityRoot=$("activity"),activityFallback=$("activity-fallback"),activityHost=$("activity-react");
  const thoughtMarker=activityFallback.querySelector(".f-thought-marker");
  let activityMount=null,activityModule=null,activityImport=null,activityProps=null,activitySignature="";
  function paintActivity(props){
    activityProps=props;
    if(!props){
      activityMount?.unmount();activityMount=null;activitySignature="";
      activityFallback.hidden=false;return;
    }
    const show=()=>{
      if(!activityProps||activityRoot.hidden||!activityModule)return;
      const signature=JSON.stringify(activityProps);
      if(signature!==activitySignature){
        activitySignature=signature;
        if(!activityMount)activityMount=activityModule.mountFarsifyActivity(activityHost,activityProps);
        else activityMount.update(activityProps);
      }
      activityFallback.hidden=!!activityMount;
    };
    if(activityModule){show();return;}
    activityImport??=import("./farsify-activity.js").then(mod=>{activityModule=mod;show();}).catch(()=>{});
  }
  function paintThoughtMarker(value){
    const current=thoughtMarker.firstElementChild;
    if(current?.dataset.state!==value)thoughtMarker.replaceChildren(statusMark(value));
  }
  const teamVisible=()=>document.getElementById("agent-team-panel")?.hidden===false;
  const bottom=()=>viewport.scrollHeight-viewport.scrollTop-viewport.clientHeight<80;
  viewport.addEventListener("scroll",()=>{if(teamVisible()){$("follow-output").hidden=true;return;}if(!latest.length){following=true;$("follow-output").hidden=true;return;}if(lastWidth!==viewport.clientWidth||lastHeight!==viewport.clientHeight){lastWidth=viewport.clientWidth;lastHeight=viewport.clientHeight;if(following)follow();return;}following=bottom();$("follow-output").hidden=following;},{passive:true});
  const follow=()=>{if(teamVisible())return;following=true;$("follow-output").hidden=true;viewport.scrollTop=latest.length?viewport.scrollHeight:0;};
  $("follow-output").onclick=follow;
  const overlay=$("chat-float"),main=viewport.closest("main"),footer=main.querySelector(".app-footer");
  let inset=0,foot=0;
  function sizeOverlay(){
    const next=Math.ceil(overlay.getBoundingClientRect().height),nextFoot=Math.ceil(footer.getBoundingClientRect().height);
    if(inset===next&&foot===nextFoot)return;
    inset=next;foot=nextFoot;
    main.style.setProperty("--chat-clearance",next+"px");
    main.style.setProperty("--chat-footer",nextFoot+"px");
    if(following&&!viewport.hidden)follow();
  }
  const overlaySize=new ResizeObserver(sizeOverlay);
  overlaySize.observe(overlay);overlaySize.observe(footer);sizeOverlay();
  const taskPanel=$("agent-checklist"),taskList=$("agent-checklist-list"),taskCount=$("agent-checklist-count");
  let taskReact=null,taskImport=null,taskReactModule=null,taskEntries=[];
  function renderTaskComponent(){
    if(!taskReactModule||taskList.hidden||!taskEntries.length)return;
    try{
      if(taskReact)taskReact.update(taskEntries);
      else{
        taskList.replaceChildren();
        taskReact=taskReactModule.mountFarsifyTasks(taskList,taskEntries);
        taskPanel.classList.add("pc-farsify-task-card");
        taskRows.clear();
      }
    }catch{taskReact?.unmount();taskReact=null;taskReactModule=null;taskSignature="";paintTasks(latest);}
  }
  const taskLabels={pending:"در صف",in_progress:"در حال انجام",completed:"انجام شد",cancelled:"لغو شد"};
  const toggleTasks=document.createElement("button"),taskProgress=document.createElement("progress");
  const taskHeader=taskPanel.querySelector("header"),taskTitle=taskHeader.querySelector("h2");
  const titleLabel=document.createElement("span"),headerIcon=icon("selectAll"),chevron=icon("chevron");
  toggleTasks.type="button";toggleTasks.className="progress-toggle";
  toggleTasks.setAttribute("aria-controls",taskList.id);
  toggleTasks.setAttribute("aria-labelledby","agent-checklist-label");
  toggleTasks.setAttribute("aria-describedby",taskCount.id);
  toggleTasks.setAttribute("aria-expanded","false");
  titleLabel.id="agent-checklist-label";titleLabel.textContent=taskTitle.textContent;
  headerIcon.classList.add("pc-task-heading-icon");
  chevron.classList.add("pc-task-chevron");
  for(const graphic of [headerIcon,chevron,taskProgress])graphic.setAttribute("aria-hidden","true");
  taskProgress.className="pc-task-progress";taskProgress.max=1;taskProgress.value=0;
  taskTitle.replaceChildren(toggleTasks);
  toggleTasks.append(headerIcon,titleLabel,taskProgress,taskCount,chevron);
  taskPanel.classList.add("pc-farsify-task-card");
  taskList.hidden=true;
  const showTaskList=open=>{
    taskList.hidden=!open;
    toggleTasks.setAttribute("aria-expanded",String(open));
  };
  toggleTasks.onclick=()=>{
    showTaskList(taskList.hidden);
    if(!taskList.hidden){
      if(taskReactModule)renderTaskComponent();
      else taskImport??=import("./farsify-activity.js").then(mod=>{
        if(typeof mod.mountFarsifyTasks==="function"){taskReactModule=mod;renderTaskComponent();}
      }).catch(()=>{});
    }
  };
  let taskSignature="",taskRows=new Map();
  function paintTasks(messages){
    const tasks=globalThis.PaastaTasks.todoList(messages),signature=JSON.stringify([uiLocale(),tasks]);
    taskPanel.hidden=!tasks.length;
    if(taskSignature===signature)return;
    taskSignature=signature;taskEntries=tasks;
    const active=tasks.filter(item=>item.status!=="cancelled"),done=active.filter(item=>item.status==="completed").length;
    taskCount.textContent=active.length?(uiLocale()==="en"?`${done} of ${active.length} completed`:`${done} از ${active.length} انجام شد`):(tasks.length?uiText("همه لغو شدند"):"");
    taskProgress.hidden=!active.length;taskProgress.max=active.length||1;taskProgress.value=done;
    if(!tasks.length){
      showTaskList(false);
      if(taskReact){taskReact.unmount();taskReact=null;}
    }
    if(taskReact||taskReactModule&&!taskList.hidden&&tasks.length){renderTaskComponent();return;}
    const next=new Map(),occurrences=new Map();
    for(const entry of tasks){
      const count=occurrences.get(entry.content)||0;
      occurrences.set(entry.content,count+1);
      const key=count+":"+entry.content;
      let row=taskRows.get(key);
      if(!row){
        row=document.createElement("li");
        const label=document.createElement("span"),state=document.createElement("small");
        row.className="pc-task-fallback";label.dir="auto";label.textContent=entry.content;state.className="pc-farsify-task-state";
        row.append(document.createElement("span"),label,state);
      }
      if(row.dataset.status!==entry.status){
        row.dataset.status=entry.status;
        const mark=icon(entry.status==="completed"?"check":entry.status==="cancelled"?"close":entry.status==="in_progress"?"spark":"more");
        mark.setAttribute("aria-hidden","true");row.firstChild.replaceChildren(mark);
        row.lastChild.textContent=uiText(taskLabels[entry.status]);
      }
      next.set(key,row);
    }
    for(const [key,row] of taskRows)if(!next.has(key))row.remove();
    let pointer=taskList.firstChild;
    for(const row of next.values()){
      if(row!==pointer)taskList.insertBefore(row,pointer);
      pointer=row.nextSibling;
    }
    taskRows=next;
  }
  new ResizeObserver(()=>{lastWidth=viewport.clientWidth;lastHeight=viewport.clientHeight;if(following)follow();}).observe(viewport);
  const labels={paasta_workspace_find_references:"جست‌وجوی ارجاع‌های کد",paasta_workspace_source_outline:"ساختار فایل کد",paasta_workspace_change_file:"تغییر فایل پروژه",paasta_workspace_workspace_batch:"اجرای موازی ابزارها",paasta_workspace_read_ranges:"خواندن بخش‌های فایل",paasta_workspace_list_tree:"ساختار پروژه",paasta_workspace_file_overview:"مشخصات فایل‌ها",paasta_workspace_find_text:"جست‌وجو در فایل‌ها",paasta_workspace_project_scripts:"اسکریپت‌های پروژه",paasta_workspace_test_inventory:"فهرست تست‌ها",paasta_workspace_compare_files:"مقایسهٔ فایل‌ها",paasta_workspace_find_project_paths:"جست‌وجوی مسیر فایل",paasta_workspace_text_file_metrics:"اندازه و تعداد خطوط فایل",paasta_workspace_check_json_file:"بررسی اعتبار JSON",paasta_workspace_inspect_text_hygiene:"بررسی نشانه‌های ادغام",paasta_workspace_desktop:"اقدام در مرورگر یا ویندوز",paasta_workspace_code_map:"نقشهٔ کد",paasta_workspace_project_brief:"خلاصهٔ پروژه",paasta_workspace_git_changes:"تغییرات گیت",browser_browser_navigate:"باز کردن صفحه",browser_browser_snapshot:"بررسی اجزای صفحه",browser_browser_click:"کلیک در مرورگر",browser_browser_take_screenshot:"تصویر از صفحه",websearch:"جست‌وجوی وب",codesearch:"جست‌وجوی نمونه‌کد",list:"فهرست پوشه",skill:"بارگیری مهارت",question:"پرسش از شما",read:"خواندن فایل",glob:"جست‌وجوی فایل‌ها",grep:"جست‌وجو در کد",bash:"اجرای دستور",write:"ساخت فایل",edit:"ویرایش فایل",apply_patch:"اعمال تغییرات",task:"بررسی پروژه",webfetch:"خواندن صفحه",todowrite:"به‌روزرسانی برنامه",todoread:"بررسی برنامه"};
  const fileTools=new Set(["paasta_workspace_change_file","read","list","write","edit","multiedit","apply_patch"]),searchTools=new Set(["websearch","codesearch","grep","glob","webfetch"]),
    statusLabels={completed:uiText("انجام شد"),running:uiText("در حال اجرا"),pending:uiText("در انتظار"),error:uiText("ناموفق")};
  const make=(tag,cls,label)=>{
    const node=document.createElement(tag);node.className=cls;if(label!=null)node.textContent=label;return node;
  };
  const resourceURLs=new WeakMap(),renderedMessages=new WeakMap();
  function release(article){
    for(const url of resourceURLs.get(article)||[])URL.revokeObjectURL(url);
    resourceURLs.delete(article);
  }
  function fileCards(files,article){
    const group=make("div","pc-message-files"),urls=[];
    group.setAttribute("role","group");group.setAttribute("aria-label",uiText("پیوست‌های پیام"));
    const ordered=[...files].sort((a,b)=>Number(b.value?.startsWith("data:image/")===true)-Number(a.value?.startsWith("data:image/")===true));
    const extra=[];
    for(const [index,{name,value}] of ordered.entries()){
      const thumb=inlineImageURL(value);
      if(thumb)urls.push(thumb);
      const card=attachmentCard({name,thumb,preview:thumb?value:null});
      if(index>=6){card.hidden=true;extra.push(card);}
      group.append(card);
    }
    if(extra.length){
      const label=extra.length.toLocaleString("fa-IR-u-nu-latn")+" پیوست دیگر",more=make("button","pc-more-attachments",label);
      more.type="button";more.setAttribute("aria-expanded","false");
      more.onclick=()=>{
        const open=more.getAttribute("aria-expanded")!=="true";
        more.setAttribute("aria-expanded",String(open));more.textContent=open?uiText("نمایش کمتر"):label;
        for(const card of extra)card.hidden=!open;
      };
      group.append(more);
    }
    if(urls.length)resourceURLs.set(article,urls);
    return group;
  }
  function directoryTree(content,list,rows){
    if(!customElements.get("pc-directory-tree")){
      let bundle;
      customElements.define("pc-directory-tree",class extends HTMLElement{
        connectedCallback(){
          this.details=this.closest("details");this.sync=()=>this.updateTree();
          this.details?.addEventListener("toggle",this.sync);this.sync();
        }
        disconnectedCallback(){
          this.details?.removeEventListener("toggle",this.sync);
          this.view?.unmount();this.view=null;
        }
        setRows(rows){this.rows=rows;this.updateTree();}
        updateTree(){
          if(!this.isConnected||!this.details?.open||!this.rows?.length){
            this.view?.unmount();this.view=null;this.hidden=true;return;
          }
          if(this.view){this.view.update(this.rows);return;}
          bundle??=import("./farsify-activity.js").catch(()=>null);
          void bundle.then(api=>{
            if(this.view||!this.isConnected||!this.details?.open||!this.rows?.length||!api?.mountFarsifyDirectory)return;
            this.view=api.mountFarsifyDirectory(this,this.rows);this.hidden=false;
          }).catch(()=>{});
        }
      });
    }
    const host=make("pc-directory-tree","pc-directory-tree");
    host.hidden=true;host.dir="ltr";host.setAttribute("aria-hidden","true");list.before(host);
    return count=>host.setRows(rows.slice(0,count));
  }
  // Every copyable tool result uses the genuine Farsify SaveButton when
  // visible, with the same trusted-gesture native fallback underneath.
  function toolResultBar(label,glyph,copyText){
    const row=make("div","pc-tool-output-heading"),heading=make("div","pc-tool-result-label"),symbol=make("span","pc-tool-output-icon");
    symbol.append(icon(glyph));const caption=make("div","tool-body-label",label);heading.append(symbol,caption);row.append(heading);
    if(typeof copyText==="string"&&copyText.length){
      const actions=make("div","pc-tool-result-actions"),copy=make("button","tool-read-copy",uiText("کپی"));
      const feedback=make("span","tool-read-copy-status");
      copy.type="button";copy.append(icon("copy"));copy.setAttribute("aria-label",uiLocale()==="en"?"Copy "+label:"کپی "+label);
      feedback.setAttribute("role","status");
      copy.onclick=async event=>{
        const ok=await writeTranscriptText(copyText,event);
        feedback.dataset.tone=ok?"success":"warning";feedback.textContent=ok?uiText("کپی شد."):uiText("کپی مستقیم ممکن نیست؛ متن را انتخاب کنید.");return ok;
      };
      actions.append(copy);enhanceTranscriptCopy(copy,copy.onclick);row.append(actions,feedback);
    }
    return {row,caption};
  }
  function readBody(view,body,saved){
    const directory=view.type==="directory", rows=directory?view.entries:view.lines;
    const content=make("div","tool-output tool-read-output");
    content.dataset.readType=view.type;content.dir="ltr";content.tabIndex=0;
    content.setAttribute("role","region");content.setAttribute("aria-label",directory?uiText("محتویات پوشه"):uiText("محتوای فایل"));
    const noun=directory?uiText("مورد"):uiText("خط"),text=directory?uiText("محتویات پوشه"):uiText("محتوای فایل");
    const {row:top,caption}=toolResultBar(directory?uiText("فهرست پوشه"):text,directory?"folder":"code",rows.join("\n"));
    top.classList.add("tool-read-caption");
    if(!directory){top.dataset.technical="";content.classList.add("pc-tool-source-panel");}
    const updateLabel=shown=>{
      const amount=shown.toLocaleString("en-US"),total=view.total!==null&&view.total!==shown?view.total.toLocaleString("en-US"):null;
      caption.textContent=uiLocale()==="en"?text+" · "+amount+(total?" of "+total:"")+" "+noun:text+" · "+amount+" "+noun+(total?" از "+total:"");
    };
    body.append(top,content);
    const list=make(directory?"ul":"div",directory?"tool-read-list":"tool-read-code");
    content.append(list);
    const updateTree=directory&&rows.length?directoryTree(content,list,rows):null;
    const more=make("button","tool-read-more",uiText("نمایش موارد بیشتر"));more.type="button";body.append(more);
    let shown=0;
    const renderTo=end=>{
      const fragment=document.createDocumentFragment();
      for(;shown<Math.min(end,rows.length);shown++){
        const raw=rows[shown];
        if(directory){
          const folder=raw.endsWith("/"),entry=make("li","tool-read-entry");
          const name=make("bdi","",folder?raw.slice(0,-1):raw);name.dir="auto";name.title=raw;
          entry.append(icon(folder?"folder":"document"),name);fragment.append(entry);
        }else{
          const line=make("div","tool-read-line");
          const number=make("span","tool-read-number",String(view.start+shown));
          number.setAttribute("aria-hidden","true");
          const code=make("code","");
          globalThis.PaastaReview.highlight(code,raw,view.path?.split(".").pop());
          line.append(number,code);fragment.append(line);
        }
      }
      list.append(fragment);content.dataset.rendered=String(shown);updateLabel(shown);updateTree?.(shown);
      more.hidden=shown>=rows.length;
      more.textContent=directory?uiText("نمایش موارد بیشتر"):uiText("نمایش خطوط بیشتر");
    };
    renderTo(Math.max(saved?.shown||0,160));
    more.onclick=()=>{const old=content.scrollHeight;renderTo(shown+160);content.scrollTop=Math.max(0,old-content.clientHeight);content.focus({preventScroll:true});};
    if(!rows.length)list.append(make("p","tool-read-empty",directory?uiText("در این خروجی موردی نیست."):uiText("در این خروجی خطی نیست.")));
    if(view.partial)body.append(make("div","tool-read-notice",uiLocale()==="en"?(directory?"This shows part of the folder.":"This shows part of the file."):"این خروجی بخشی از "+(directory?"پوشه":"فایل")+" است."));
  }
  function farsifyToolMark(mark){
    // Hidden cards keep the native fallback; visible status badges mount the upstream component.
    if(!customElements.get("pc-farsify-tool-mark")){
      let module;
      const observer=new IntersectionObserver(entries=>{
        for(const entry of entries)entry.target.paint(entry.isIntersecting);
      });
      customElements.define("pc-farsify-tool-mark",class extends HTMLElement{
        connectedCallback(){observer.observe(this);}
        disconnectedCallback(){observer.unobserve(this);this.paint(false);}
        paint(visible){
          this.visible=visible;
          if(!visible){this.source?.unmount();this.source=null;this.querySelector(".pc-tool-react-mark")?.remove();this.firstElementChild?.removeAttribute("hidden");return;}
          if(this.source||this.pending)return;
          this.pending=true;
          module??=import("./farsify-activity.js").catch(()=>null);
          void module.then(api=>{
            this.pending=false;
            if(!this.isConnected||!this.visible||this.source||!api?.mountFarsifyToolMark)return;
            const host=document.createElement("span");host.className="pc-tool-react-mark";
            try{this.append(host);this.source=api.mountFarsifyToolMark(host,this.dataset.mark);this.firstElementChild?.setAttribute("hidden","");}
            catch{host.remove();}
          });
        }
      });
    }
    const host=make("pc-farsify-tool-mark","pc-tool-mark");
    host.setAttribute("aria-hidden","true");host.dataset.mark=mark||"pending";host.append(statusMark(mark));
    return host;
  }
  // Render only SGR colors as fixed classes; all command output remains text.
  function terminalText(value,node){
    const clean=value.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)/g,"");
    const pattern=/\x1b\[([0-9;]*)([ -/]*)([@-~])|[\x00-\x08\x0b-\x1f\x7f]/g;
    let end=0,tone=0,bold=false;const plain=[];
    const append=part=>{
      if(!part)return;plain.push(part);
      if(!node||node.childNodes.length>1200)return;
      if(!tone&&!bold)node.append(document.createTextNode(part));
      else{const span=make("span",(tone?"pc-ansi-"+tone:"")+(bold?" pc-ansi-bold":""),part);node.append(span);}
    };
    for(const token of clean.matchAll(pattern)){
      append(clean.slice(end,token.index));end=token.index+token[0].length;
      if(token[3]!=="m"||token[2])continue;
      const codes=(token[1]||"0").split(";").map(Number);
      for(let j=0;j<codes.length;j++){
        const color=codes[j];
        if(color===0){tone=0;bold=false;}else if(color===1)bold=true;else if(color===22)bold=false;
        else if(color===39)tone=0;else if(color>=30&&color<=37)tone=color-29;
        else if(color>=90&&color<=97)tone=color-89;
        else if(color===38||color===48){j+=codes[j+1]===2?4:codes[j+1]===5?2:0;}
      }
    }
    append(clean.slice(end));return plain.join("");
  }
  function terminalBody(part,details,body,{status,saved}){
    const pre=make("pre","tool-output pc-terminal-output");pre.dir="ltr";pre.tabIndex=0;
    pre.setAttribute("aria-label",uiText("خروجی ترمینال"));pre.setAttribute("aria-live","off");
    const shell=make("div","pc-terminal-frame"),command=make("div","pc-terminal-command");
    const prompt=make("span","pc-terminal-prompt","$");prompt.setAttribute("aria-hidden","true");
    const source=make("code","");
    const raw=typeof part.state?.input?.command==="string"?part.state.input.command:"";
    // Display-only lexical tokens. Do not interpret or run any of the command.
    const lex=/'(?:''|[^'])*'?|"(?:`[^\r\n]|[^"`\r\n])*"?|[^\s'"]+|\s+/gu;
    let first=true;
    for(const [token] of raw.matchAll(lex)){
      const tone=/^\s/u.test(token)?"":/^['"]/u.test(token)?"literal":/^(?:--?[a-z]|\/[a-z][\w-]*(?:[:=]|$))/iu.test(token)?"option":first?"executable":/^\d+(?:\.\d+)?$/u.test(token)?"number":"";
      source.append(tone?make("span","pc-terminal-token-"+tone,token):document.createTextNode(token));
      if(token.trim())first=false;
    }
    command.dir="ltr";command.append(prompt,source);
    command.setAttribute("aria-label",uiText("فرمان اجراشده"));
    const bar=make("div","pc-terminal-toolbar");
    const heading=make("div","pc-terminal-heading"),title=make("div","pc-terminal-label",uiText("خروجی ترمینال"));
    const live=make("span","pc-terminal-live"),dot=make("span","pc-terminal-live-dot");
    dot.setAttribute("aria-hidden","true");const liveText=make("span","");live.append(dot,liveText);
    live.setAttribute("role","status");
    const exitBadge=make("span","pc-terminal-exit");exitBadge.hidden=true;
    const caption=make("p","pc-terminal-caption"),limit=make("p","pc-terminal-caption","برای نمایش سریع‌تر، انتهای خروجی اینجا آمده. کپی شامل متن ثبت‌شده است.");
    limit.hidden=true;
    const copied=make("span","tool-read-copy-status"),copy=make("button","tool-read-copy pc-terminal-copy");
    copied.setAttribute("role","status");copy.type="button";copy.append(icon("copy"),make("span","",uiText("کپی خروجی")));copy.setAttribute("aria-label",uiText("کپی خروجی ترمینال"));
    const actions=make("div","pc-terminal-actions");actions.append(copy);
    let captured=null,painted=null,lastChange=Number.isFinite(saved?.terminalChange)?saved.terminalChange:Date.now(),deferred=false;
    const currentlyRunning=()=>details.dataset.status==="running";
    const textOf=raw=>raw.replace(/\r\n/g,"\n");
    const tick=()=>{
      if(!currentlyRunning())return;
      const active=!!captured?.raw;
      const value=Date.now()-lastChange>=6500?uiText("مدتی بدون خروجی تازه"):active?uiText("خروجی زنده"):uiText("هنوز خروجی نداده");
      if(liveText.textContent!==value)liveText.textContent=value;
    };
    const selectionHere=()=>{
      const selection=getSelection();
      return !!selection&&!selection.isCollapsed&&(pre.contains(selection.anchorNode)||pre.contains(selection.focusNode));
    };
    const paint=()=>{
      if(!captured||painted===captured)return;
      if(selectionHere()){deferred=true;return;}
      deferred=false;
      const position=pre.scrollTop,left=pre.scrollLeft;
      const follow=!painted||pre.scrollHeight-pre.clientHeight-position<18;
      const logged=!!captured.raw,raw=logged?captured.raw:captured.error;
      const content=textOf(raw),visible=content.length>65536?content.slice(-65536):content;
      pre.replaceChildren();
      if(visible)terminalText(visible,pre);else pre.textContent=currentlyRunning()?uiText("هنوز خروجی‌ای دریافت نشده است."):details.dataset.status==="pending"?uiText("دستور هنوز شروع نشده است."):uiText("خروجی‌ای ثبت نشده است.");
      limit.hidden=visible.length===content.length&&pre.childNodes.length<=1200;
      if(follow)pre.scrollTop=pre.scrollHeight;else pre.scrollTop=position;
      pre.scrollLeft=left;painted=captured;
      actions.hidden=copy.hidden=!raw;
      exitBadge.hidden=captured.exit===null;
      if(!exitBadge.hidden)exitBadge.textContent=(uiLocale()==="en"?"Exit: ":"خروج: ")+captured.exit.toLocaleString("en-US");
      caption.hidden=!(captured.timeoutMs!==null||captured.error&&logged);
      if(!caption.hidden){
        if(captured.timeoutMs!==null)caption.textContent=uiLocale()==="en"?("Time limit reached ("+captured.timeoutMs.toLocaleString("en-US")+" ms). Existing output was kept. Check the current state before trying again."):"سقف زمانی دستور رسید ("+captured.timeoutMs.toLocaleString("fa-IR-u-nu-latn")+" میلی‌ثانیه). خروجی ثبت‌شده حفظ شد. پاستاکد خودش این فرمان را تکرار نمی‌کند. قبل از تلاش دوباره وضعیت فایل‌ها را بررسی کن.";
        else caption.textContent=terminalText(textOf(captured.error));
      }
    };
    const update=next=>{
      const record=terminalReport(next);
      if(captured&&captured.raw!==record.raw)lastChange=Date.now();
      if(!captured||Object.keys(record).some(key=>captured[key]!==record[key]))captured=record;
      paint();tick();
    };
    copy.onclick=async event=>{
      if(!captured)return false;
      const ok=await writeTranscriptText(terminalText(textOf(captured.raw||captured.error)),event);
      copied.textContent=ok?uiText("کپی شد."):uiText("کپی مستقیم ممکن نیست؛ متن را انتخاب کنید.");
      return ok;
    };
    enhanceTranscriptCopy(copy,copy.onclick);
    live.hidden=!currentlyRunning();
    heading.append(title,live,exitBadge);bar.append(heading,actions,copied);
    const top=make("div","pc-terminal-top");top.append(command,bar);
    shell.append(top,pre);body.append(shell,caption,limit);
    const views={update,tick,flush:()=>{if(deferred)paint();},get lastChange(){return lastChange;}};
    terminalViews.set(details,views);update(part);
    return terminalReport(part).timeoutMs;
  }
  function browserToolResult(name,state,status){
    const operation=name==="paasta_workspace_desktop"?state.input?.action:
      name==="browser_navigate"?"open":name.slice("browser_".length).split("_").at(-1);
    const titles={open:"باز کردن صفحه",click:"کلیک در مرورگر",layout:"بررسی چیدمان",screenshot:"گرفتن تصویر صفحه",
      html:"بررسی محتوای صفحه",outline:"بررسی ساختار صفحه",scroll:"پیمایش صفحه",login:"ورود خصوصی در مرورگر",
      windows:"بررسی پنجره‌ها",focus:"فعال‌کردن پنجره",maximize:"بزرگ‌کردن پنجره",minimize:"کوچک‌کردن پنجره",restore:"بازگرداندن پنجره"};
    const title=uiText(typeof operation==="string"&&Object.hasOwn(titles,operation)?titles[operation]:"عملیات محیط کار");
    const raw=typeof state.output==="string"?state.output:typeof state.error==="string"?state.error:"";
    let data=null;
    if(raw.length&&raw.length<=250000)try{data=JSON.parse(raw);}catch{/* Unverified strings stay out of chat. */}
    const text=message=>({title,message:uiText(message)});
    if(status==="pending"||status==="running")return text("منتظر نتیجهٔ مرورگر…");
    if(operation==="screenshot"&&data?.ok===true&&data.code==="screenshot-render-evidence"&&data.imageSent===false){
      const local=(fa,en)=>uiLocale()==="en"?en:fa;
      const label=local("سنجش محلی ظاهر","Local visual check"),
        message=local("نما روی این دستگاه سنجیده شد؛ فقط گزارش متنی به مدل رسید.","The viewport was measured on this device. Only the text report reached the model.");
      const layout=data.evidence?.layout,facts=[];
      const bounded=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
      const {width,height}=layout?.viewport||{};
      if(bounded(width,1,16000)&&bounded(height,1,16000))facts.push([local("ابعاد نما","Viewport"),width+" x "+height,true]);
      if(bounded(layout?.horizontalOverflowPx,0,100000000))facts.push([local("سرریز افقی","Horizontal overflow"),String(layout.horizontalOverflowPx)+" px",true]);
      if(Array.isArray(layout?.lowContrastSamples)&&layout.lowContrastSamples.length<=10)facts.push([local("نمونه‌های کم‌کنتراست","Low-contrast samples"),String(layout.lowContrastSamples.length),true]);
      return {title:label,badge:label,message,facts};
    }
    if(operation==="screenshot"&&data?.ok===false&&data.code==="screenshot-text-fallback"&&data.imageSent===false){
      return {...text("تصویر به مدل ارسال نشد. برای ادامه می‌شود چیدمان یا ساختار صفحه را بررسی کرد."),badge:uiText("تصویر ارسال نشد")};
    }
    if(data?.error||status==="error"){
      const error=typeof data?.error==="string"?data.error:raw;
      const messages={
        "Address blocked.":"مرورگر اجازهٔ باز کردن این نشانی را نداد.",
        "Page changed, loading or not visible.":"صفحه عوض شده، هنوز در حال بارگذاری است یا دیده نمی‌شود.",
        "Page changed while preparing the preview. Nothing was shared.":"صفحه وسط بررسی عوض شد؛ چیزی به اشتراک گذاشته نشد.",
        "Choose a unique visible button or link.":"دکمه یا لینک قابل‌مشاهدهٔ یکتا پیدا نشد.",
        "Open an explicit local preview port before checking layout; no target or script is accepted.":"بررسی چیدمان فقط در پیش‌نمایش محلی با پورت مشخص انجام می‌شود.",
        "This viewport contains embedded frames. Use html to inspect the top-level page.":"چون بخش‌های تعبیه‌شده در صفحه دیده می‌شوند، تصویری ثبت نشد.",
        "Page inspection timed out.":"زمان بررسی صفحه به پایان رسید.",
        "The browser did not render a viewport.":"مرورگر نمایی برای ثبت تصویر نمایش نداد.",
        "Use manual login.":"ورود باید دستی انجام شود.",
        "Use the private login handoff. This page was not shared.":"ورود باید دستی انجام شود؛ محتوای صفحه به اشتراک گذاشته نشد."
      };
      return {...text(Object.hasOwn(messages,error)?messages[error]:"مرورگر نتیجهٔ قابل‌نمایش نداد."),error:true};
    }
    if(operation==="open"&&data?.status==="Navigation started. Wait for the page to load."){
      return {...text("باز کردن صفحه شروع شد؛ بارگذاری هنوز تأیید نشده است."),badge:uiText("باز شدن شروع شد")};
    }
    if(operation==="login"&&data?.status==="Private handoff. Stop here until the user finishes sign-in and sends a new message."){
      return {...text("مرورگر منتظر ورود دستی شماست؛ اطلاعات ورود در اینجا نمایش داده نمی‌شود."),badge:uiText("منتظر ورود دستی")};
    }
    if(operation==="click"&&data?.clicked===true)return text("کلیک انجام شد. نتیجهٔ کلیک هنوز بررسی نشده است.");
    if(operation==="scroll"&&data?.scrolled===true)return text("دستور پیمایش به صفحه فرستاده شد.");
    if(operation==="screenshot"&&typeof data?.image==="string"&&data.image.length>4&&data.image.startsWith("/9j/")&&/^[A-Za-z0-9+/]+={0,2}$/.test(data.image)){
      return text("تصویر صفحه در مرورگر ثبت شد؛ پیش‌نمایش تصویر در این کارت نمایش داده نمی‌شود.");
    }
    if(operation==="layout"){
      const measure=value=>Number.isSafeInteger(value)&&value>=0&&value<=100000000?value:null;
      const width=measure(data?.viewport?.width),height=measure(data?.viewport?.height),overflow=measure(data?.horizontalOverflowPx);
      if(width>0&&height>0&&overflow!==null)return {...text("این بررسی فقط اندازه‌ها را می‌سنجد؛ ظاهر صفحه و سلامت کنترل‌ها را تأیید نمی‌کند."),
        facts:[[uiText("اندازهٔ نما"),width+" × "+height, true],[uiText("بیرون‌زدگی افقی برحسب پیکسل"),String(overflow),true]]};
    }
    if(operation==="outline"&&Array.isArray(data))return text("ساختار قابل‌مشاهدهٔ صفحه بررسی شد.");
    if(operation==="html"&&typeof data?.html==="string")return text(data.html?"محتوای قابل‌مشاهدهٔ صفحه بررسی شد.":"متن قابل‌نمایشی برای بررسی پیدا نشد.");
    if(operation==="windows"&&Array.isArray(data?.apps))return text("فهرست پنجره‌ها بررسی شد؛ نام برنامه‌ها در این کارت نمایش داده نمی‌شود.");
    if(["focus","maximize","minimize","restore"].includes(operation)&&typeof data?.success==="boolean"){
      return data.success?text("وضعیت پنجره به‌روزرسانی شد."):{...text("مرورگر تغییر وضعیت پنجره را تأیید نکرد."),error:true};
    }
    return {...text("مرورگر نتیجهٔ قابل‌تأییدی برای نمایش نداد."),unverified:true};
  }
  function renderBrowserTool(body,result){
    const content=make("div","tool-output pc-browser-result");
    content.setAttribute("aria-label",result.title);
    content.append(make("p","pc-browser-message",result.message));
    if(result.facts){
      const facts=make("dl","pc-browser-facts");
      for(const [label,value,ltr] of result.facts){
        const number=make("dd","",value);if(ltr)number.dir="ltr";
        facts.append(make("dt","",label),number);
      }
      content.append(facts);
    }
    if(result.retryPreview&&onRetryPreview){
      const retry=make("button","button secondary",local("تلاش دوبارهٔ پیش‌نمایش","Retry preview"));
      retry.type="button";retry.onclick=e=>{if(e.isTrusted)onRetryPreview();};content.append(retry);
    }
    if(result.auditGroups?.length){
      const audit=make("details","pc-preview-audit");
      audit.append(make("summary","pc-preview-audit-title",local("جزئیات بررسی","Check details")));
      for(const [group,values] of result.auditGroups){
        const rows=make("dl","pc-browser-facts");
        for(const [label,value] of values){
          const number=make("dd","",value);number.dir="ltr";
          rows.append(make("dt","",label),number);
        }
        audit.append(make("h4","",group),rows);
      }
      content.append(audit);
    }
    body.append(toolResultBar(result.title,result.error?"alert":"panel",null).row,content);
  }
  
const local=(fa,en)=>uiLocale()==="en"?en:fa;
const qaVisualTool="paasta_scope_qa_visual_review";
const previewCheckTool="paasta_scope_preview_check";
const backendPreviewTool="paasta_scope_backend_preview";
function backendPreviewView(part){
 const status=part.state?.status??"unverified",data=part.projectionOnly?part.state?.metadata?.backendPreview:null;
 const active=status==="running"||status==="pending",ok=status==="completed"&&data?.code==="backend-preview-visible";
 return {title:local("پیش‌نمایش بک‌اند محلی","Local backend preview"),status:ok?"completed":status==="completed"?"unverified":status,
  badge:ok?local("باز شد","Opened"):active?local("در حال بررسی","Checking"):local("باز نشد","Not opened"),
  message:active?local("در انتظار تأیید و پاسخ بک‌اند محلی…","Waiting for approval and local HTTP readiness…"):
    backendPreviewStatus(data?.code==="backend-preview-visible"&&!ok?"backend-preview-unavailable":data?.code,uiLocale()),
  error:status==="error",
 };
}
const previewAuditLabels=[
 ["چیدمان","Layout",[["verticalOverflowPx","سرریز عمودی","Vertical overflow"],["leftClippedElements","برش لبهٔ چپ","Clipped at left"],["rightClippedElements","برش لبهٔ راست","Clipped at right"],["topClippedElements","برش لبهٔ بالا","Clipped at top"],["bottomClippedElements","برش لبهٔ پایین","Clipped at bottom"],["fixedOrStickyElements","المان ثابت یا چسبان","Fixed or sticky elements"]]],
 ["اسکرول و برش","Scrolling and clipping",[["horizontalScrollContainers","ناحیهٔ اسکرول افقی","Horizontal scroll containers"],["verticalScrollContainers","ناحیهٔ اسکرول عمودی","Vertical scroll containers"],["horizontalClipContainers","ناحیهٔ برش افقی","Horizontal clip containers"],["verticalClipContainers","ناحیهٔ برش عمودی","Vertical clip containers"]]],
 ["کنترل‌های قابل‌مشاهده","Visible controls",[["visibleLinks","پیوند","Links"],["visibleButtons","دکمه","Buttons"],["visibleInputs","ورودی","Inputs"],["visibleSelects","جعبهٔ انتخاب","Selects"],["visibleTextareas","ورودی چندخطی","Text areas"]]],
 ["دسترس‌پذیری پایه","Accessibility indicators",[["smallTargets","کنترل کوچک‌تر از 24 px","Targets under 24 px"],["untitledLinks","پیوند بدون نام قابل‌تشخیص","Links without a detected name"],["untitledButtons","دکمه بدون نام قابل‌تشخیص","Buttons without a detected name"],["unlabelledFields","فیلد بدون برچسب قابل‌تشخیص","Fields without a detected label"],["untitledImages","تصویر بدون متن جایگزین","Images without alt text"],["emptyHeadings","تیتر خالی","Empty headings"],["headingLevelSkips","پرش سطح تیتر","Heading level skips"],["missingDocumentLanguage","زبان سند مشخص نشده","Missing document language"]]],
 ["ساختار قابل‌مشاهده","Visible structure",[["visibleHeadings","تیتر","Headings"],["visibleMainLandmarks","ناحیهٔ محتوای اصلی","Main landmarks"],["visibleNavigationLandmarks","ناحیهٔ ناوبری","Navigation landmarks"],["visibleForms","فرم","Forms"]]],
 ["بارگیری و پوشش","Loading and coverage",[["brokenImages","تصویر ناموفق","Broken images"],["pendingImages","تصویر در حال بارگیری","Pending images"],["sampleLimitReached","سقف نمونه‌گیری فعال شد","Sample limit reached"]]]
];
function structuralAuditGroups(audit){
 if(!audit||typeof audit!=="object"||Array.isArray(audit)||Object.keys(audit).length!==30)return null;
 const groups=[];
 for(const [fa,en,items] of previewAuditLabels){
  const values=[];
  for(const [key,faLabel,enLabel] of items){
   const value=audit[key],binary=key==="sampleLimitReached"||key==="missingDocumentLanguage";
   if(!Object.hasOwn(audit,key)||!Number.isInteger(value)||value<0||value>(binary?1:key==="verticalOverflowPx"?65535:600))return null;
   values.push([local(faLabel,enLabel),binary?(value?local("بله","Yes"):local("نه","No")):String(value)+(key==="verticalOverflowPx"?" px":"")]);
  }
  groups.push([local(fa,en),values]);
 }
 return groups;
}
function workspaceActionView(part){
 const state=part.state??{},data=part.projectionOnly?state.metadata?.workspaceAction:null;
 if(!data)return null;
 const phase=state.status, active=phase==="pending"||phase==="running", skipped=data.code==="workspace-action-skipped";
 const title=data.action==="backend_status"?local("وضعیت بک‌اند محلی","Local backend status"):data.action==="browser_layout"?local("چیدمان پیش‌نمایش","Preview layout"):local("ابزار فضای کار","Workspace tool");
 const labels={
  "backend-preview-no-active":local("پیش‌نمایش فعالی برای این گفتگو ثبت نشده.","No active preview was registered for this conversation."),
  "backend-preview-healthy":local("بک‌اند محلی پاسخ داد.","The local backend responded."),
  "backend-preview-degraded":local("بک‌اند محلی آماده پاسخ‌گویی نبود.","The local backend was not ready."),
  "browser-layout-ok":local("چیدمان پیش‌نمایش اندازه‌گیری شد.","Preview layout was measured."),
  "browser-layout-no-preview":local("پیش‌نمایش آماده پیدا نشد.","No ready preview was found."),
 };
 return {title,status:phase,badge:skipped?local("اجرا نشد","Not run"):active?local("در حال بررسی","Checking"):phase==="error"?local("ناموفق","Failed"):local("وضعیت ثبت شد","Status recorded"),
  message:skipped?local("مدل چند اقدام فرستاد. این اقدام در همین نوبت اجرا نشد.","The model sent multiple actions. This action was not run in this turn."):
   active?local("در حال بررسی ابزار…","Checking the tool…"):labels[data.code]??local("نتیجهٔ قابل‌تأییدی برای این اقدام ثبت نشد.","No verified result was recorded for this action."),
  retryPreview:!active&&data.action==="browser_layout"&&(skipped||data.code!=="browser-layout-ok"),error:phase==="error"};
}
function structuralPreviewView(part){
 const title=local("بررسی ساختار پیش‌نمایش","Preview structure check"),data=part.projectionOnly?part.state?.metadata?.previewCheck:null;
 const status=part.state?.status??"unverified",complete=status==="completed"&&data?.code==="preview-check-ok";
 const facts=[];
 if(data?.attempts>1)facts.push([local("تعداد تلاش‌ها","Attempts"),String(data.attempts),true]);
 if(complete){
   facts.push([local("اندازهٔ نما","Viewport"),data.viewport.width+" × "+data.viewport.height,false]);
   facts.push([local("بیرون‌زدگی افقی","Horizontal overflow"),String(data.horizontalOverflowPx)+" px",false]);
   facts.push([local("عناصر قابل‌مشاهده","Visible elements"),String(data.visibleElements),false]);
   facts.push([local("کنترل‌های قابل فوکوس","Visible focusable controls"),String(data.visibleControls),false]);
   facts.push([local("عنوان سند","Document title"),data.titled?local("دارد","Present"):local("ندارد","Missing"),false]);
 }
 const text=complete?local("اندازه‌گیری همین نما، با نمونه‌گیری تا 600 عنصر و بدون ارسال عکس یا متن صفحه. این تست کارکرد کامل صفحه نیست.","Measured this viewport, sampling up to 600 elements without sharing an image or page text. This is not a functional test."):
   ["running","pending"].includes(status)?local("در حال بررسی پیش‌نمایش محلی…","Checking the local preview…"):
   data?.code==="preview-check-no-preview"?local("پیش‌نمایش محلیِ آماده و باز پیدا نشد.","No opened and ready local preview was found."):
   data?.code==="preview-check-timeout"?local("پیش‌نمایش به‌موقع پاسخ نداد.","The preview did not respond in time."):
   data?.code==="preview-check-busy"?local("ابزار مرورگر هنوز مشغول است.","The browser tool is still busy."):
   local("نتیجهٔ ساختاری ثبت نشد.","No structural result was recorded.");
 return {title,status,badge:complete?local("انجام شد","Completed"):["running","pending"].includes(status)?local("در جریان","In progress"):local("بدون نتیجه","No result"),message:text,facts,retryPreview:!complete&&["completed","error"].includes(status)&&(!data||["preview-check-no-preview","preview-check-unavailable","preview-check-busy","preview-check-timeout"].includes(data.code)),auditGroups:complete?structuralAuditGroups(data.audit):null,error:status==="error"};
}
const worksheetReadTool="paasta_scope_workspace_read";
function scopedReadView(part){
 const title=local("خواندن بازهٔ فایل","Read a source range"),status=part.state?.status??"unverified",data=part.projectionOnly?part.state?.metadata?.workspaceRead:null;
 const completed=status==="completed"&&Number.isInteger(data?.lineCount);
 const facts=completed?[[local("بازهٔ مجاز","Approved range"),data.start+"–"+data.end,true],[local("خط‌های خوانده‌شده","Lines read"),String(data.lineCount),true]]:[];
 const message=completed?local(data.truncated?"بخشی از بازه خوانده شد؛ متن خام اینجا نمایش داده نمی‌شود.":"بازهٔ مجاز خوانده شد؛ متن خام اینجا نمایش داده نمی‌شود.",data.truncated?"Part of the approved range was read. Source text is not shown here.":"The approved range was read. Source text is not shown here."):
   ["pending","running"].includes(status)?local("در حال خواندن فایل…","Reading the approved file…"):local("نتیجهٔ معتبر خواندن در این گفتگو ثبت نشد.","No verified read result is available for this turn.");
 return {title,status,badge:completed?local("انجام شد","Completed"):["pending","running"].includes(status)?local("در جریان","In progress"):local("بدون نتیجه","No result"),message,facts,error:status==="error"};
}
const syntaxTool="paasta_scope_syntax_check";
function scopedSyntaxView(part){
 const title=local("بررسی نحو جاوااسکریپت","JavaScript syntax check"),status=part.state?.status??"unverified",result=part.projectionOnly?part.state?.metadata?.syntaxCheck:null;
 const valid=status==="completed"&&result?.valid===true,invalid=status==="error"&&result?.valid===false;
 const active=status==="running"||status==="pending",facts=[];
 if(valid||invalid)facts.push([local("کد خروج","Exit code"),String(result.exitCode),true]);
 if(invalid&&Number.isInteger(result.line))facts.push([local("خط","Line"),String(result.line),true]);
 const message=valid?local("نحو فایل معتبر است. کد اجرا نشد.","Syntax is valid. The code was not executed."):
   invalid?local("خطای نحو پیدا شد. کد اجرا نشد.","A syntax error was found. The code was not executed."):
   active?local("در حال بررسی نحو فایل…","Checking file syntax…"):
   local("نتیجهٔ معتبر بررسی نحو ثبت نشده است.","No verified syntax result was recorded.");
 return {title,status,badge:valid?local("معتبر","Valid"):invalid?local("خطای نحو","Syntax error"):
   active?local("در جریان","In progress"):status==="error"?local("ناموفق","Failed"):local("بدون نتیجه","No result"),message,facts,error:status==="error"};
}
const developerChecksTool="paasta_scope_developer_checks";
function developerChecksView(part){
 const title=local("بررسی محیط توسعه","Developer environment check"),status=part.state?.status??"unverified",r=part.projectionOnly?part.state?.metadata?.developerChecks:null;
 const complete=status==="completed",active=status==="running"||status==="pending",facts=[];
 const absent=row=>row?.reason==="missing"?local("در پروژه نیست","Not present"):
   row?.reason==="not-strict-json"||row?.reason==="not-json-object"?local("قابل خواندن نیست","Unreadable"):local("در دسترس نیست","Unavailable");
 if(r?.node&&r?.package&&r?.typescript){
   facts.push(["Node.js",r.node.available?r.node.version:absent(r.node),true]);
   facts.push(["package.json",r.package.available?local(r.package.dependencies+" وابستگی، "+r.package.devDependencies+" وابستگی توسعه، "+r.package.scripts+" اسکریپت",r.package.dependencies+" dependencies, "+r.package.devDependencies+" dev dependencies, "+r.package.scripts+" scripts"):absent(r.package),false]);
   facts.push(["tsconfig.json",r.typescript.available?local(r.typescript.compilerOptionCount+" گزینهٔ کامپایلر",r.typescript.compilerOptionCount+" compiler options"):absent(r.typescript),false]);
 }
 return {title,status,badge:complete?local("بررسی شد","Checked"):active?local("در جریان","In progress"):status==="error"?local("ناموفق","Failed"):local("بدون نتیجه","No result"),
   message:complete?local("نسخه و تنظیمات پایه بررسی شد؛ هیچ اسکریپت پروژه‌ای اجرا نشد.","Basic metadata was checked. No project scripts were run."):
   active?local("در حال بررسی تنظیمات پایه…","Checking basic settings…"):local("نتیجهٔ معتبر ثبت نشده است.","No verified result was recorded."),facts,error:status==="error"};
}
const inventoryTool="paasta_scope_workspace_inventory",inspectionTool="paasta_scope_project_inspection";
function workspaceSummaryView(part){
 const isInventory=part.tool===inventoryTool,r=part.projectionOnly?part.state?.metadata?.workspaceSummary:null,status=part.state?.status??"unverified",active=status==="running"||status==="pending";
 const names={read_ranges:["خواندن چند بازه","Read multiple ranges"],find_text:["جست‌وجوی متن","Find text"],source_imports:["واردات کد","Source imports"],source_outline:["ساختار کد","Source outline"],file_overview:["مشخصات فایل","File details"],dependency_inventory:["وابستگی‌ها","Dependencies"],diagnose_build_log:["بررسی لاگ بیلد","Build log review"]};
 const title=isInventory?local("فهرست فایل‌های پروژه","Project file inventory"):Object.hasOwn(names,r?.operation)?local(...names[r.operation]):local("بررسی فایل‌های پروژه","Inspect project files");
 const facts=[];
 let partial=false;
 if(isInventory&&Number.isInteger(r?.files)&&Number.isInteger(r?.directories)){
   facts.push([local("فایل‌ها","Files"),String(r.files),true],[local("پوشه‌ها","Folders"),String(r.directories),true]);
   partial=r.limited===true;
 }else if(!isInventory&&Number.isInteger(r?.checked)&&Number.isInteger(r?.failed)){
   facts.push([local("موارد بررسی‌شده","Checked"),String(r.checked),true]);
   if(r.failed>0)facts.push([local("موارد بدون نتیجه","Unavailable"),String(r.failed),true]);
   partial=r.failed>0&&r.checked>0;
 }
 const message=partial&&isInventory?local("فهرست محدود است؛ نبودن نام یک فایل در این فهرست، نبودن آن در پروژه را ثابت نمی‌کند.","This inventory is limited. An omitted name does not prove a file is absent."):
   partial?local("بعضی فایل‌ها بررسی نشدند. نتیجهٔ موارد موفق باقی مانده است.","Some files could not be inspected. Completed results were kept."):
   active?local("بررسی در جریان است…","Inspection in progress…"):
   status==="completed"?local("نتیجهٔ ثبت‌شده فقط به محدودهٔ این فراخوان مربوط است.","This result covers only the scope of this call."):
   local("نتیجهٔ قابل‌استفاده‌ای ثبت نشد.","No usable result was recorded.");
 return {title,status,badge:active?local("در جریان","In progress"):status==="completed"?partial?local("محدود","Partial"):local("انجام شد","Completed"):status==="error"?local("ناموفق","Failed"):local("بدون نتیجه","No result"),message,facts,error:status==="error"};
}
function qaVisualView(part){
  const local=(fa,en)=>uiLocale()==="en"?en:fa;
  const title=local("بازبینی بصری QA","Visual QA review"),state=part.state??{};
  const data=part.projectionOnly===true?state.metadata?.qaVision:null;
  const states={
    "qa-vision-pending":["pending","در انتظار","Pending","بازبینی بصری هنوز آغاز نشده است.","Visual review has not started yet."],
    "qa-vision-running":["running","در جریان","In progress","بازبینی بصری در جریان است. اشتراک تصویر فقط پس از تأیید شما انجام می‌شود.","Visual review is in progress. A screenshot is shared only after your approval."],
    "qa-vision-ok":["completed","انجام شد","Completed","یافته‌های ساختاریافتهٔ بازبینی در پایین آمده‌اند.","Structured review findings are shown below."],
    "qa-vision-unavailable":["unverified","بازبینی انجام نشد","Review not performed","ابزار در این نوبت علت دقیق در دسترس نبودن را گزارش نکرد؛ نتیجهٔ تصویری ثبت نشده است.","The tool did not report why it was unavailable. No visual result was recorded."],
    "qa-vision-catalogue-unavailable":["unverified","فهرست مدل‌ها تأیید نشد","Model catalogue unverified","قابلیت تصویری مدل از حساب فعلی تأیید نشد. کمی بعد دوباره امتحان کنید.","The active account’s vision capability could not be verified. Try again shortly."],
    "qa-vision-offer-changed":["unverified","شرایط بازبینی تغییر کرد","Review offer changed","مدل یا تعرفهٔ بازبینی تغییر کرد؛ برای پیشنهاد تازه دوباره درخواست بدهید.","The model or rate changed. Request a new review offer."],
    "qa-vision-subscription-required":["unverified","اشتراک لازم است","Subscription required","این بازبینی تصویری فقط با اشتراک فعال انجام می‌شود.","This visual review requires an active subscription."],
    "qa-vision-preview-invalid":["unverified","نشانی پیش‌نمایش نامعتبر است","Invalid preview URL","نشانی دقیق صفحهٔ محلی پروژه را در پیام بنویسید.","Provide the exact local preview URL in your message."],
    "qa-vision-state-unavailable":["unverified","وضعیت بازبینی برقرار نشد","Review state unavailable","ارتباط این نوبت با ابزار بازبینی برقرار نشد. دوباره درخواست بدهید.","This turn could not establish the review session. Try again."],
    "qa-vision-session-required":["unverified","گفتگو در دسترس نیست","Conversation unavailable","گفتگوی فعال را باز کنید و دوباره درخواست بدهید.","Open the active conversation and retry."],
    "qa-vision-denied":["unverified","رد شد","Declined","درخواست بازبینی تصویری تأیید نشد.","The visual review request was not approved."],
    "qa-vision-capture-failed":["unverified","گرفتن تصویر ناموفق بود","Capture failed","پیش‌نمایش محلی باز بود، اما گرفتن تصویر کامل نشد.","The local preview was open, but capture could not complete."],
  "qa-vision-expired":["unverified","منقضی شد","Expired","زمان تأیید بازبینی تصویری به پایان رسید.","The visual review approval expired."],
    "qa-vision-no-preview":["unverified","بدون پیش‌نمایش","No preview","پیش‌نمایش محلی مناسب برای بازبینی باز نبود.","No eligible local preview was open for review."],
    "qa-vision-cancelled":["unverified","لغو شد","Cancelled","بازبینی تصویری لغو شد.","Visual review was cancelled."],
    "qa-vision-interrupted":["error","ناقص","Interrupted","بازبینی تصویری کامل نشد. بررسی متنی همچنان ممکن است.","Visual review did not finish. Text-based QA can still continue."],
    "qa-vision-error":["error","خطا","Failed","بازبینی تصویری کامل نشد. بررسی متنی همچنان ممکن است.","Visual review did not finish. Text-based QA can still continue."],
    "qa-vision-desktop-required":["unverified","نیاز به دسکتاپ","Desktop required","بازبینی تصویری را در برنامهٔ دسکتاپ انجام دهید.","Use the desktop app for visual review."],
    "qa-vision-preview-ambiguous":["unverified","چند خروجی بیلد پیدا شد","Multiple builds found","QA یک بیلد مشخص لازم دارد؛ برای جلوگیری از بررسی فایل اشتباه، پیش‌نمایش باز نشد.","QA needs one exact build. No preview was opened to avoid reviewing the wrong one."],
    "qa-vision-preview-start-failed":["error","پیش‌نمایش باز نشد","Preview did not open","آماده‌سازی بیلد پروژه کامل نشد. هیچ نتیجهٔ بصری ثبت نشد.","The project build preview could not be prepared. No visual result was recorded."],
    "qa-vision-preview-required":["unverified","نیاز به پیش‌نمایش","Preview required","نشانی دقیق پیش‌نمایش محلی پروژه را در پیام بفرستید؛ پاستاکد خودش آن را باز می‌کند.","Provide the exact local preview URL. PaastaCode will open it."],
    "qa-vision-busy":["unverified","در حال بررسی","Busy","یک بازبینی دیگر در جریان است. کمی بعد دوباره امتحان کنید.","Another review is in progress. Try again shortly."],
    "qa-vision-no-model":["unverified","مدل تصویری در دسترس نیست","No vision model","حساب فعلی مدل مناسب برای بازبینی تصویر ندارد. بررسی متنی قابل ادامه است.","This account has no eligible vision model. Text-based QA can still continue."],
    "qa-vision-timeout":["error","زمان پایان یافت","Timed out","بازبینی تصویری در مهلت مقرر کامل نشد.","The visual review timed out."],
    "qa-vision-provider-http-error":["error","سرویس درخواست را نپذیرفت","Request rejected","مدل تصویری پاسخ موفق نداد. کد HTTP و شناسه، اگر موجود باشند، در گزارش فنی ثبت می‌شوند.","The vision service returned an HTTP error. Status and an available request ID are in the technical report."],
    "qa-vision-provider-connect-error":["error","ارتباط با سرویس برقرار نشد","Connection failed","درخواست تصویری پاسخ قابل خواندن نگرفت؛ نمی‌شود از این وضعیت نتیجه گرفت که هزینه‌ای ثبت شده یا نه.","The vision request had no readable response. This does not establish whether usage was charged."],
    "qa-vision-provider-response-shape":["error","پاسخ مدل قابل خواندن نبود","Invalid review response","مدل پاسخ داد، اما نتیجهٔ ساختاریافته‌ای که ابزار بتواند نمایش دهد دریافت نشد.","The model answered but did not produce findings the tool could display."],
    "qa-vision-provider-output-limit":["error","پاسخ مدل ناقص ماند","Output limit reached","پاسخ مدل تصویری قبل از ثبت نتیجهٔ کامل به سقف خروجی رسید.","The vision model reached its output limit before complete findings were returned."],
    "qa-vision-provider-failed":["error","خطای مدل تصویری","Vision model failed","مدل تصویری نتیجهٔ قابل استفاده برنگرداند.","The vision model did not return a usable result."],
    "qa-vision-unrecorded":["unverified","بدون نتیجهٔ ثبت‌شده","No recorded result","برای این فراخوان نتیجهٔ قابل نمایش ثبت نشده است.","There is no displayable result recorded for this visual review."],
  };
  const entry=Object.hasOwn(states,data?.code)?states[data.code]:
    states[{running:"qa-vision-running",pending:"qa-vision-pending",error:"qa-vision-interrupted"}[state.status]??"qa-vision-unrecorded"];
  const [status,faBadge,enBadge,faMessage,enMessage]=entry;
  const facts=[];
  if(status==="completed"&&Array.isArray(data?.observations)){
    if(data.staticPreview===true)facts.push([local("نوع پیش‌نمایش","Preview type"),local("بیلد فرانت؛ بک‌اند و API تست نشدند","Built UI only; backend and API were not tested"),false]);
    const kinds={overflow:["بیرون‌زدگی","Overflow"],clipping:["بریده‌شدن","Clipping"],overlap:["هم‌پوشانی","Overlap"],
      misalignment:["ناهم‌ترازی","Misalignment"],spacing:["فاصله‌گذاری","Spacing"],contrast:["کنتراست","Contrast"],
      legibility:["خوانایی","Legibility"],interaction_visibility:["نمایانی عناصر تعاملی","Visibility of controls"],
      visual_inconsistency:["ناهماهنگی بصری","Visual inconsistency"],blank_viewport:["صفحهٔ خالی","Blank viewport"]};
    const regions={whole:["کل نما","Whole viewport"],top_left:["بالا چپ","Top left"],top_center:["بالا وسط","Top center"],top_right:["بالا راست","Top right"],
      middle_left:["وسط چپ","Middle left"],center:["مرکز","Center"],middle_right:["وسط راست","Middle right"],
      bottom_left:["پایین چپ","Bottom left"],bottom_center:["پایین وسط","Bottom center"],bottom_right:["پایین راست","Bottom right"]};
    const severities={minor:["جزئی","Minor"],moderate:["متوسط","Moderate"],major:["جدی","Major"]};
    for(const item of data.observations.slice(0,6)){
      if(!Object.hasOwn(kinds,item?.kind)||!Object.hasOwn(regions,item?.region)||!Object.hasOwn(severities,item?.severity))continue;
      facts.push([local(...kinds[item.kind]),local(...regions[item.region])+" · "+local(...severities[item.severity]),false]);
    }
  }
  const message=status==="completed"&&!facts.length?
    local("در این بازبینی مشکل بصری مشخصی گزارش نشد.","This review did not report a specific visual issue."):local(faMessage,enMessage);
  return {title,status,badge:local(faBadge,enBadge),message,facts,error:status==="error"};
}

  function toolCard(part, key, saved){
    const name=part.tool, isNote=part.type==="reasoning", state=part.state??{}, input=state.input??{},
      isSearch=searchTools.has(name), isFile=fileTools.has(name);
    const isLayout=name==="paasta_scope_browser_layout",isOwnDesktop=name==="paasta_scope_desktop_show";
    const localControl=(isLayout||isOwnDesktop)&&part.projectionOnly===true?state.metadata?.localControl:null;
    const local=(fa,en)=>uiLocale()==="en"?en:fa;
    const localView=localControl?{
      title:isLayout?local("چیدمان مرورگر محلی","Local browser layout"):local("نمایش پنجره پاستاکد","Show PaastaCode window"),
      status:state.status,badge:local(state.status==="completed"?"انجام شد":state.status==="running"?"در جریان":"ثبت نشد",
        state.status==="completed"?"Completed":state.status==="running"?"In progress":"Not recorded"),
      message:state.status==="completed"?(isLayout?local("فقط اندازه‌های پیش‌نمایش خوانده شد.","Only preview geometry was read."):local("پنجره همین گفتگو نمایان شد.","The PaastaCode window was shown.")):
        local("برای این اقدام نتیجهٔ تأییدشده‌ای ثبت نشد.","No verified result was recorded for this action."),
      facts:isLayout&&Number.isInteger(localControl.width)&&Number.isInteger(localControl.height)?
        [[local("اندازه نما","Viewport"),localControl.width+" × "+localControl.height,true],[local("بیرون‌زدگی افقی","Horizontal overflow"),String(localControl.overflow),true]]:[],
      error:state.status==="error"
    }:null;
    const skipped=part.projectionOnly&&state.metadata?.scopedSkipped===true?{title:local("ابزار فضای کار","Workspace tool"),status:"unverified",badge:local("اجرا نشد","Not run"),message:local("مدل چند فراخوانی هم‌زمان فرستاد. این اقدام در همین نوبت اجرا نشد.","The model sent multiple calls. This action was not run in this turn."),error:false}:null;
    const qa=skipped??(name===qaVisualTool?qaVisualView(part):name===previewCheckTool?structuralPreviewView(part):name==="paasta_scope_workspace_action"?workspaceActionView(part):name===backendPreviewTool?backendPreviewView(part):name===worksheetReadTool?scopedReadView(part):name===syntaxTool?scopedSyntaxView(part):name===developerChecksTool?developerChecksView(part):name===inventoryTool||name===inspectionTool?workspaceSummaryView(part):localView);
    const category=isNote?"note":qa?"browser":isSearch?"search":isFile?"file":name==="bash"?"command":name==="question"?"question":name==="paasta_workspace_desktop"||typeof name==="string"&&name.startsWith("browser_")?"browser":name==="skill"?"skill":"action";
    const argsIssue=toolArgumentIssue(part),interruption=argsIssue?null:toolInterruption(part);
    const interruptionText=interruption?.effect==="read-only"
      ?uiText("اجرای این ابزار قطع شد. نتایج ثبت‌شدهٔ قبلی در گفتگو باقی می‌مانند.")
      :uiText("اجرای ابزار قطع شد و اثر نهایی تأیید نشد. قبل از تلاش دوباره وضعیت فایل‌ها و تغییرات را بررسی کن.");
    const terminal=category==="command"&&!argsIssue,commandTimeout=terminal&&!interruption?terminalReport(part).timeoutMs:null;
    const coding=argsIssue?null:codingToolView(part);
    const baseStatus=globalThis.PaastaTasks.toolStatus(part);
    const browser=qa??(category==="browser"&&!argsIssue&&!interruption?browserToolResult(name,state,baseStatus):null);
    const deployment=deploymentToolView(part);
    const status=argsIssue||interruption||commandTimeout!==null||coding?.error||browser?.error?"error":isNote?"note":qa?.status??(browser?.unverified?"unverified":deployment?.status||baseStatus);
    const pending=["running","pending"].includes(status);
    const malformedMessage=argsIssue==="tool-args-incomplete"
      ?"ورودی ابزار نیمه‌کاره رسید و همین فراخوان اجرا نشد. علت می‌تواند سقف خروجی یا قطع پاسخ باشد. وضعیت فایل را بررسی کن و فقط تغییر باقی‌مانده را در یک یا چند ویرایش کوچک ادامه بده."
      :"ساختار ورودی ابزار معتبر نبود و همین فراخوان اجرا نشد. وضعیت فایل را بررسی کن و در صورت نیاز کار باقی‌مانده را با ورودی کوچک‌تر ادامه بده.";
    const rawOutput=deployment?"":argsIssue?malformedMessage:interruption?interruptionText:coding?"":isNote?part.text:
      [state.metadata?.diff,status==="error"?state.error:null,state.output,state.metadata?.output,state.error].find(value=>typeof value==="string"&&value.length)||"";
    const output=rawOutput||(pending?uiText("هنوز خروجی‌ای دریافت نشده است."):uiText("برای این اجرا خروجی‌ای ثبت نشده است."));
    const changeNames={create:uiText("ایجاد فایل"),replace:uiText("ویرایش فایل"),copy:uiText("کپی فایل"),move:uiText("جابه‌جایی فایل"),remove:uiText("حذف فایل")};
    const changeTitle=name==="paasta_workspace_change_file"&&Object.hasOwn(changeNames,input.action)?changeNames[input.action]:null;
    const fileOperation=changeTitle?(input.action==="replace"?"edit":input.action==="create"?"create":""):name==="write"?(state.metadata?.exists===true?"edit":"create"):["edit","multiedit","apply_patch"].includes(name)?"edit":name==="read"?"read":"";
    const read=name==="read"&&status==="completed"?readPresentation(output,state.metadata?.display):null;
    const title=argsIssue?uiText("ورودی نامعتبر ابزار"):isNote?uiText("روند بررسی"):name==="write"&&state.metadata?.exists===true?uiText("بازنویسی فایل"):read?.type==="directory"?uiText("خواندن پوشه"):deployment?.title||browser?.title||coding?.title||(Object.hasOwn(labels,name)?uiText(labels[name]):name)||uiText("اجرای ابزار");
    const observation=argsIssue||interruption?null:coding?.change?{id:part.callID||part.id||null,...coding.change}:observedFileChange(part);
    const path=read?.path||(observation?.files.length===1?observation.files[0].path:"")||input.filePath||input.path||input.directory;
    const value=deployment?deployment.project:argsIssue||category==="browser"?"":coding?coding.hint:(isSearch&&(input.query||input.pattern||input.url))||input.command||path||input.description||state.title;
    const hint=typeof value==="string"&&value.trim()!==title?value.trim():"";
    const details=make("details","tool pc-farsify-tool pc-activity-row"),summary=make("summary","tool-summary");
    if(fileOperation)details.dataset.fileOperation=fileOperation;
    details.dataset.tool=key;details.dataset.status=status;details.dataset.kind=category;
    details.dataset.activity=name==="websearch"||name==="webfetch"?"web":category;
    if(coding){details.dataset.codingCard=coding.kind;if(coding.partial)details.dataset.codingPartial="";}
    if(browser?.badge)details.dataset.browserDispatch="";
    if(name===syntaxTool)details.dataset.syntaxCheck="";
    else if(name===developerChecksTool)details.dataset.developerChecks="";
    else if(name===inventoryTool||name===inspectionTool)details.dataset.workspaceSummary="";
    else if(name===backendPreviewTool)details.dataset.backendPreview="";
    else if(qa)details.dataset.qaVisualReview="";
    if(deployment)details.dataset.deploymentCard="";
    if(terminal){details.dataset.terminal="";if(commandTimeout!==null)details.dataset.terminalTimeout="";}
    if(interruption)details.dataset.interrupted="";
    if(reportedBatchRead(part))details.dataset.terminalBatchRead="";
    details.open=!!saved?.open;
    if(saved?.manual)details.dataset.disclosure="manual";
    summary.addEventListener("click",()=>{details.dataset.disclosure="manual";});
    if(name==="question")details.dataset.agentQuestion="";
    const badge=make("span","tool-status",interruption?uiText("قطع شد"):deployment?.badge||browser?.badge||(status==="unverified"?uiText("تأیید نشده"):coding?.partial?uiText("بخشی بی‌نتیجه"):uiText(statusLabels[status])??(isNote?"":uiText("ثبت شد"))));
    badge.title=badge.textContent;
    if(isNote)badge.hidden=true;
    else {
      const phrase=make("span","tool-status-text",badge.textContent);
      const mark=status==="error"?"failed":coding?.partial||browser?.badge&&!qa?"pending":{completed:"done",error:"failed",running:"running",pending:"pending",unverified:"pending"}[status];
      badge.replaceChildren(farsifyToolMark(mark),phrase);
    }
    const actionIcon=icon((name===inventoryTool?"folder":name===inspectionTool?"document":(name===syntaxTool||name===developerChecksTool)?"terminal":deployment?"deploy":coding?.glyph)||({note:"spark",search:"search",file:name==="list"||read?.type==="directory"?"folder":name==="read"?"document":name==="write"?"plus":"edit",command:"terminal",question:"chat",browser:"panel",skill:"book",action:"toolbox"}[category]));
    const symbol=make("span","tool-glyph");symbol.append(actionIcon);
    const heading=make("span","tool-heading");heading.append(make("span","tool-title",terminal&&status==="completed"?uiText("دستور اجرا شد"):title));
    if(hint){
      const target=make("bdi","tool-target",hint),isIdentifier=!!deployment||!!coding||[input.command,input.url,path].some(identifier=>typeof identifier==="string"&&identifier.trim()===hint);
      target.dir=isIdentifier?"ltr":"auto";
      if(isIdentifier)target.dataset.mono="";
      target.title=hint;heading.append(target);
    }
    const chevron=make("span","tool-chevron");chevron.append(icon("chevron"));
    const stats=observation?byChangedFile([observation]):null;
    const delta=stats&&lineBadge(stats.total,{complete:stats.complete,unknownLabel:true});
    if(observation)fileObservations.set(details,observation);
    if(delta)badge.prepend(delta);
    summary.append(symbol,heading,badge,chevron);
    if(hint)summary.dataset.hasTarget="";
    const body=make("div","tool-body pc-tool-panel");
    if(read)readBody(read,body,saved);
    else if(terminal)terminalBody(interruption?{...part,state:{...state,error:interruptionText}}:part,details,body,{status,saved});
    else if(deployment){
      renderBrowserTool(body,{...deployment,error:status==="error"});
      if(!deployment.isQuote){
        const control=make("button","button",uiText("باز کردن پنل انتشار"));
        control.type="button";
        control.addEventListener("click",()=>{
          const id=deployment.jobId;
          if(id&&!document.dispatchEvent(new CustomEvent("paastacode:deployment-review",{detail:{id},cancelable:true})))return;
          document.getElementById("deploy-open")?.click();
        });
        body.querySelector(".pc-browser-result").append(control);
      }
    }
    else if(browser)renderBrowserTool(body,browser);
    else if(coding&&!interruption)renderCodingTool(body,coding,make,toolResultBar);
    else{
      const pre=make("pre","tool-output",output);
      const diff=isFile&&status==="completed"&&output===state.metadata?.diff&&/^@@ /m.test(output)&&output.length<64000;
      const extension=typeof path==="string"?/\.([a-z0-9]+)$/i.exec(path)?.[1]:undefined;
      const prose=isNote||isSearch||status==="error"||!rawOutput;
      if(diff){
        globalThis.PaastaReview.chatDiff(pre,output,extension);pre.classList.add("diff-code","pc-file-diff","pc-tool-source-panel");
      }else if(!prose&&output.length<64000&&(isFile||state.metadata?.diff)){
        pre.replaceChildren();globalThis.PaastaReview.highlight(pre,output,extension);
        pre.classList.add("tool-source","pc-tool-source-panel");
      }
      pre.dir=prose?"auto":"ltr";if(prose)pre.dataset.prose="";
      if(!rawOutput)pre.dataset.toolEmpty="";
      pre.tabIndex=0;
      const outputLabel=diff?uiText("تغییرات فایل"):isNote?uiText("جزئیات بررسی"):status==="error"?uiText("جزئیات خطا"):isSearch?uiText("نتیجهٔ جست‌وجو"):uiText("خروجی ابزار");
      pre.setAttribute("aria-label",outputLabel);
      const bar=toolResultBar(outputLabel,diff?"edit":isNote?"spark":isSearch?"search":status==="error"?"alert":"document",
        !pending&&!interruption&&rawOutput?rawOutput:null).row;
      if(pre.classList.contains("pc-tool-source-panel"))bar.dataset.technical="";
      body.append(bar,pre);
    }
    if(status==="running"&&(!deployment||state.status==="running")&&Number.isFinite(state.time?.start))details.dataset.started=String(state.time.start);
    details.append(summary,body);
    return details;
  }
  let latestMode={};
  function render(list,{preserveAnchor=false,incomplete=false,loadHistory}={}){
    latestMode={incomplete,loadHistory};
    const viewportTop=viewport.getBoundingClientRect().top;
    const anchor=preserveAnchor?[...messages.children].find(row=>!row.hidden&&row.getBoundingClientRect().bottom>=viewportTop):null;
    const anchorTop=anchor?.getBoundingClientRect().top,oldHeight=preserveAnchor?viewport.scrollHeight:0,oldTop=viewport.scrollTop;
    latest=list;paintTasks(list);const shouldFollow=!preserveAnchor&&following;
    if(preserveAnchor)following=false;
    const existing=new Map([...messages.children].map(el=>[el.dataset.message,el])),keep=new Set();
    let cursor=messages.firstElementChild;
    $("empty").hidden=list.some(m=>m.info?.error||m.parts.some(p=>p.type==="tool"||p.type==="file"||(p.type==="text"&&!p.synthetic&&p.text?.trim())||(p.type==="reasoning"&&p.text?.trim())));
    const compactions=new Map(list.flatMap(message=>{
      const part=message.info?.role==="user"&&message.parts?.find(part=>part.type==="compaction");
      return part?[[message.info.id,part]]:[];
    }));
    function summarizeUsage(info){
      const tokens=info.tokens??{},valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
      const cachedInputTokens=tokens.cache?.read,cachedWriteTokens=tokens.cache?.write;
      const input=valid(tokens.input)?tokens.input+(cachedInputTokens||0)+(cachedWriteTokens||0):null;
      const output=valid(tokens.output)?tokens.output+(valid(tokens.reasoning)?tokens.reasoning:0):null;
      const reported=input!==null&&output!==null&&input+output>0;
      return {model:info.modelID,inputTokens:reported?input:null,outputTokens:reported?output:null,cachedInputTokens,cachedWriteTokens};
    }
    for(const [index,message] of list.entries()){
      if(compactions.has(message.info?.id))continue;
      const isSummary=message.info.role==="assistant"&&message.info.summary===true;
      const {files,other}=previewParts(message);
      const hasQA=other.some(part=>part.type==="tool"&&part.tool===qaVisualTool);
      const parts=other.filter(p=>(!hasQA||p.type!=="reasoning")&&(p.type==="file"||p.type==="tool"&&!globalThis.PaastaTasks.quietTodo(p)||(p.type==="text"&&!p.synthetic&&p.text?.trim())||(p.type==="reasoning"&&p.text?.trim())));
      if(!parts.length&&!files.length&&!message.info.error&&message.info.finish!=="length"&&!isSummary)continue;
      const id=message.info.id||String(index);
      const recovery=Boolean(message.info.error)&&index===list.length-1;
      const serialized=JSON.stringify([uiLocale(),isSummary?[message,contextCost?.(summarizeUsage(message.info))]:recovery?[message,incomplete]:message]);keep.add(id);
      let article=existing.get(id);
      if(!article){article=document.createElement("article");article.dataset.message=id;if(index===list.length-1&&!matchMedia("(prefers-reduced-motion: reduce)").matches){article.classList.add("pc-chat-new");article.addEventListener("animationend",()=>article.classList.remove("pc-chat-new"),{once:true});}}
      if(article!==cursor)messages.insertBefore(article,cursor);
      cursor=article.nextElementSibling;
      if(renderedMessages.get(article)===serialized)continue;
      const skeleton=terminalSkeleton(message);
      if(skeleton&&terminalSkeletons.get(article)===skeleton){
        const nodes=new Map(Array.from(article.querySelectorAll(":scope > .tool[data-terminal]"),card=>[card.dataset.tool,card]));
        for(const [partIndex,part] of parts.entries())if(terminalKind(part))terminalViews.get(nodes.get(part.callID||part.id||String(partIndex)))?.update(part);
        renderedMessages.set(article,serialized);continue;
      }
      terminalSkeletons.set(article,skeleton);
      const expanded=new Map([...article.querySelectorAll(".tool")].map(el=>{
        const pre=el.querySelector(".tool-output"),terminal=terminalViews.get(el);
        return [el.dataset.tool,{open:el.open,manual:el.dataset.disclosure==="manual",top:pre?.scrollTop??0,left:pre?.scrollLeft??0,
          tail:!!pre&&pre.scrollHeight-pre.clientHeight-pre.scrollTop<18,shown:Number(pre?.dataset.rendered)||0,terminalChange:terminal?.lastChange}];
      }));
      const active=document.activeElement,focusedCard=article.contains(active)?active.closest(".tool"):null;
      const toolFocus=focusedCard?{key:focusedCard.dataset.tool,target:active.matches(".tool-output")?".tool-output":active.matches(".tool-read-copy,pc-farsify-copy button")?".tool-read-copy":"summary"}:null;
      const codeViews=new Map([...article.querySelectorAll('.chat-code-box')].map(box=>{
        const pre=box.querySelector('pre');return [box.dataset.codeKey,{wrap:box.dataset.wrap==='true',expanded:box.dataset.expandTouched?box.dataset.expanded==='true':undefined,left:pre.scrollLeft,top:pre.scrollTop}];
      }));
      const summaryExpanded=isSummary&&article.querySelector(":scope > details")?.open;
      release(article);article.replaceChildren();renderedMessages.set(article,serialized);article.dataset.rendered=String((Number(article.dataset.rendered)||0)+1);const entering=article.classList.contains("pc-chat-new");article.className="message "+message.info.role+(entering?" pc-chat-new":"");
      const header=document.createElement("header");
      const folded=isSummary?document.createElement("details"):null;
      if(folded){
        article.classList.add("pa-context-bubble");
        const card=make("div","pa-context-message pc-support-card"),title=make("strong",""),block=make("div","");
        const completed=Boolean(message.info.time?.completed),marker=compactions.get(message.info.parentID);
        title.textContent=message.info.error?uiText("خلاصه‌سازی کامل نشد"):!completed?uiText("در حال خلاصه‌سازی زمینه…"):marker?.auto===true?uiText("زمینه خودکار خلاصه شد"):uiText("زمینه خلاصه شد");
        title.prepend(statusMark(message.info.error?"failed":completed?"done":"running"));block.append(title);
        if(completed&&!message.info.error){
          const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn"),usage=summarizeUsage(message.info);
          if(usage.inputTokens!==null&&usage.outputTokens!==null)block.append(make("p","pa-context-helper",fmt.format(usage.inputTokens)+" ورودی · "+fmt.format(usage.outputTokens)+" خروجی"));
          const price=contextCost?.(usage);if(price)block.append(make("p","pa-context-helper",price));
          if(onContextPoints){const open=make("button","pa-context-action",uiText("نقاط بازگشت"));open.type="button";open.onclick=onContextPoints;card.append(block,open);}
        }
        if(!card.contains(block))card.prepend(block);
        const label=make("summary","",uiText("دیدن متن خلاصه"));
        folded.append(label);folded.open=!!summaryExpanded;
        article.append(card);
        if(parts.length)article.append(folded);
      }else{
        header.textContent=message.info.role==="user"?uiText("شما"):uiText("پاستاکد");
        article.append(header);
      }
      for(const [partIndex,part] of parts.entries()){
        if(part.type==="text"){
          content(folded||article,part.text,{views:codeViews,partKey:part.id||String(partIndex)})
        }
        else if(part.type==="file")files.push({name:part.filename||"فایل پیوست",value:part.url});
        else {
          const key=part.callID||part.id||String(partIndex),saved=expanded.get(key),card=toolCard(part,key,saved);
          article.append(card);
          const pre=card.querySelector(".tool-output");
          if(saved?.open&&pre)pre.scrollTo(saved.left,card.hasAttribute("data-terminal")&&saved.tail?pre.scrollHeight:saved.top);
          if(toolFocus?.key===key){const target=card.querySelector(toolFocus.target);(target?.hidden?card.querySelector("summary"):target)?.focus({preventScroll:true});}
        }
      }
      if(files.length)article.append(fileCards(files,article));
      if(message.info.error||message.info.finish==="length"){
        const issue=modelIssue(message.info.error)||(message.info.finish==="length"?"output-limit":null);
        const titleText=issue==="local-dispatch"?local("پاستاکد ادامهٔ فراخوانی ابزار را متوقف کرد","PaastaCode stopped the tool follow-up"):issue==="model-unavailable"?local("مدل در مسیر پاستا در دسترس نبود","Model unavailable on Paasta"):issue==="provider-unavailable"?local("سرویس مدل پاسخ معتبر نداد","Model service unavailable"):issue==="reservation"?uiText("سهمیه برای این درخواست کافی نیست"):issue==="unsupported"?uiText("این درخواست در مسیر اشتراک پاستا پذیرفته نشد"):issue==="rejected"?uiText("سرویس مدل ادامهٔ درخواست را نپذیرفت"):issue==="large"?uiText("درخواست برای مدل بزرگ است"):issue==="duplicate-request"?uiText("این شناسهٔ درخواست قبلاً ثبت شده"):issue==="budget"?"سقف داخلی قدیمی مانع ادامه شد":issue==="stream"?uiText("جریان پاسخ مدل کامل نشد"):issue==="output-limit"?uiText("پاسخ به سقف خروجی رسید"):issue==="tool-args-incomplete"?uiText("ورودی ابزار کامل نرسید"):issue==="tool-args-invalid"?uiText("ساختار ورودی ابزار نامعتبر بود"):uiText("پاسخ کامل نشد");
        const error=make("section","message-error chat-surface pc-support-card"),title=make("strong","",titleText),actions=make("div","pc-chat-actions");
        error.dataset.kind=issue||"generic";
        const warning=make("span","pc-chat-card-glyph"),caption=make("span","pc-chat-card-caption"),
          state=make("span","pc-support-state"),header=make("header","pc-support-header");
        warning.append(icon(issue==="output-limit"?"document":issue==="budget"?"wallet":"alert"));
        caption.append(make("span","pc-support-kicker",issue==="stream"?"جریان پاسخ":uiText("وضعیت درخواست")),title);
        state.append(farsifyToolMark("failed"),make("span","",issue==="stream"?uiText("قطع‌شده"):uiText("کامل نشد")));
        header.append(warning,caption,state);error.append(header);
        const archived=message.info.error?.name==="ArchivedTurnError",silent=message.info.error?.name==="NoVisibleOutput";
        const detail=silent&&uiLocale()==="en"?"The model finished but returned no visible final answer. This does not by itself mean the connection or a tool failed.":archived?(uiLocale()==="en"?"The conversation history does not contain the exact cause. Check this conversation’s technical report.":message.info.error?.data?.message):message.info.error?.data?.message;
        const explanation=issue==="local-dispatch"?local("رد شدن ادامه در خود برنامه ثبت شد، نه از طرف ارائه‌دهنده. نتیجه‌های ثبت‌شدهٔ ابزار را در همین گفتگو ببین.","The local app rejected the follow-up, not the provider. See the tool results already recorded in this conversation."):issue==="model-unavailable"?local("پاستا برای مدل انتخاب‌شده خطای 404 برگرداند. می‌توانی بعداً دوباره امتحان کنی یا خودت مدل دیگری انتخاب کنی. مدل و روش پرداخت عوض نشده‌اند.","Paasta returned HTTP 404 for this model. Try again later or choose another model. Your model and payment settings have not changed."):issue==="provider-unavailable"?local("پاستا خطای موقت سرویس مدل برگرداند. جزئیات در گزارش فنی ثبت شد. مدل و روش پرداخت خودکار تغییر نمی‌کنند.","Paasta returned a temporary service error. See the technical report; the app did not switch models."):issue==="reservation"?"بخشی از سهمیه باقی است، ولی برای اندازهٔ این درخواست کافی نیست. با پاسخ کوتاه‌تر یا یک مدل کم‌مصرف‌تر ادامه بده.":issue==="unsupported"?uiText("پاستا اعلام کرد این درخواست با اشتراک پشتیبانی نمی‌شود، اما شرط دقیق را مشخص نکرد. این پیام به معنی تمام‌شدن سهمیه یا خرابی مدل نیست. نتیجهٔ ابزارهای تکمیل‌شده در گفتگو باقی می‌ماند."):issue==="rejected"?"پاستا مشخص نکرد کدام پارامتر رد شد. کاری که مدل تا اینجا انجام داده در همین گفتگو می‌ماند؛ با مدل دیگری ادامه بده.":issue==="large"?"تعداد فایل‌ها محدود نشده، اما حجم محتوای ارسالی از ظرفیت درخواست مدل بیشتر است. پیوست‌ها را در چند پیام جدا بفرست.":issue==="duplicate-request"?uiText("پیش از ارسال دوباره، گزارش درخواست قبلی را بررسی کن. این خطا نتیجه یا هزینهٔ درخواست اول را مشخص نمی‌کند."):issue==="budget"?"این گفتگو قبلاً سقف داخلی داشت. می‌توانی بدون آن ادامه بدهی؛ سهمیهٔ پاستا پابرجاست.":issue==="stream"?"پاسخ این مرحله کامل نرسید. نتیجهٔ ابزارهای تکمیل‌شده باقی است؛ از این خطا نمی‌شود فهمید آخرین ابزار تغییری داده یا نه. وضعیت فایل را بررسی کن. مبلغ قطعی این مرحله از پیام خطا مشخص نیست.":issue==="output-limit"?"این مرحله ناقص ماند. کارهای قبلی محفوظ‌اند؛ پس از بررسی فایل، فقط باقی‌مانده را در ویرایش‌های کوچک ادامه بده.":issue==="tool-args-incomplete"||issue==="tool-args-invalid"?"این فراخوان به‌خاطر ورودی نامعتبر اجرا نشد. ابزارهایی که قبلاً کامل شده‌اند مستقل‌اند؛ قبل از ادامه وضعیت فایل‌ها را بررسی کن.":detail;
        if(explanation){
          const detail=make("details","pc-support-detail"),toggle=make("summary","",uiText("جزئیات خطا"));
          toggle.prepend(icon("chevron"));detail.append(toggle,make("p","pc-support-explanation",explanation));error.append(detail);
        }
        if(index===list.length-1&&(issue==="budget"&&onBudget||["unsupported","reservation","rejected"].includes(issue)&&onProviderBlock)){
          if(incomplete&&loadHistory){
            const load=make("button","budget-resume","دریافت تاریخچه برای ادامه");
            load.type="button";load.prepend(icon("book"));load.onclick=loadHistory;actions.append(load);
          }else{
          const blocked=issue!=="budget";
          const manage=make("button","budget-resume",blocked?uiText("ادامه با مدل دیگر"):uiText("ادامه بدون سقف داخلی"));
          manage.type="button";manage.prepend(icon(blocked?"spark":"wallet"));
          const original=recoveryInput(list.slice(0,index));
          manage.onclick=()=>blocked?onProviderBlock(inputModalities(original),message.info.modelID):onBudget(inputModalities(original));
          if(issue==="reservation"&&onCompact){
            const compact=make("button","budget-resume",uiText("ادامه با پاسخ کوتاه‌تر"));
            compact.type="button";compact.prepend(icon("spark"));
            compact.onclick=()=>onCompact(inputModalities(original));actions.append(compact);
          }
          actions.append(manage);
          }
        }
        if(!incomplete&&index===list.length-1&&issue==="provider-unavailable"&&onRestoreProviderDraft&&
          unsentProviderDraft(list,message.info.id)){
          const restore=make("button","budget-resume",local("برگرداندن درخواست به کادر پیام","Restore request to composer"));
          restore.type="button";restore.prepend(icon("document"));
          restore.onclick=()=>onRestoreProviderDraft(message.info.id);actions.append(restore);
        }
        if(recovery&&issue==="stream"&&typeof message.info.id==="string"&&onStreamRecovery){
          const resume=make("button","budget-resume",uiText("ادامه از آخرین وضعیت"));
          resume.type="button";resume.prepend(icon("spark"));resume.onclick=()=>onStreamRecovery(message.info.id);actions.append(resume);
        }
        if((archived||silent||["local-dispatch","unsupported","rejected","model-unavailable","provider-unavailable","duplicate-request","stream","output-limit","tool-args-incomplete","tool-args-invalid"].includes(issue))&&onDiagnostics&&canOpenDiagnostics?.()){
          const diagnostics=make("button","budget-resume",uiText("گزارش فنی درخواست"));diagnostics.type="button";diagnostics.onclick=onDiagnostics;
          diagnostics.prepend(icon("document"));diagnostics.classList.add("pc-chat-secondary");actions.append(diagnostics);
        }
        if(actions.children.length)error.append(actions);
        article.append(error);
      }
    }
    for(const [id,element] of existing)if(!keep.has(id)){release(element);element.remove();}
    compactRuns(messages);
    paintChangeSummaries();
    paintTerminalRecovery();
    if(preserveAnchor){
      if(anchor?.isConnected&&!anchor.hidden)viewport.scrollTop+=anchor.getBoundingClientRect().top-anchorTop;
      else viewport.scrollTop=oldTop+viewport.scrollHeight-oldHeight;
    }
    if(shouldFollow)follow();else $("follow-output").hidden=false;
  }
  function paintTerminalRecovery(){
    let commands=[];
    for(const article of messages.children){
      if(article.classList.contains("user")){commands=[];continue;}
      for(const tool of article.querySelectorAll(":scope>.tool[data-terminal-timeout],:scope>.tool[data-terminal-batch-read]")){
        if(tool.hasAttribute("data-terminal-timeout")){
          commands.push(tool);
          const old=tool.querySelector(".pc-terminal-batch-link");if(old)old.hidden=true;
          continue;
        }
        for(const command of commands){
          let link=command.querySelector(".pc-terminal-batch-link");
          if(!link){link=make("button","pa-context-action pc-terminal-batch-link",uiText("دیدن بررسی فایل‌ها"));link.type="button";command.querySelector(".pc-tool-panel").append(link);}
          link.hidden=false;
          link.onclick=()=>{
            if(!tool.isConnected)return;
            let previous=tool.closest("article");
            while(previous?.hidden)previous=previous.previousElementSibling;
            if(previous?.classList.contains("compact-run"))previous.querySelector(".run-toggle")?.click();
            if(tool.hidden)inlineActivityToggles.get(tool)?.click();
            tool.open=true;tool.dataset.disclosure="manual";tool.querySelector("summary")?.focus({preventScroll:true});tool.scrollIntoView({block:"nearest"});
          };
        }
        commands=[];
      }
    }
  }
  function changeCount(value){
    const wrapper=make("span","pc-change-count");
    const count=make("span","pc-change-number",value.toLocaleString("fa-IR-u-nu-latn"));
    count.setAttribute("aria-hidden","true");wrapper.setAttribute("aria-label",value.toLocaleString("fa-IR-u-nu-latn")+" فایل");
    wrapper.append(count,make("span","","فایل"));
    if(!customElements.get("pc-change-counter")){
      let bundle;
      const observer=new IntersectionObserver(entries=>{for(const entry of entries)entry.target.paint(entry.isIntersecting);});
      customElements.define("pc-change-counter",class extends HTMLElement{
        connectedCallback(){observer.observe(this);}
        disconnectedCallback(){observer.unobserve(this);this.visible=false;this.view?.unmount();this.view=null;this.previousElementSibling?.removeAttribute("hidden");delete this.dataset.ready;}
        paint(visible){
          this.visible=visible;
          if(!visible||this.view||this.pending)return;
          this.pending=true;bundle??=import("./farsify-activity.js").catch(()=>null);
          void bundle.then(api=>{
            this.pending=false;
            if(this.visible&&this.isConnected&&api?.mountFarsifyAttachmentCount){
              this.view=api.mountFarsifyAttachmentCount(this,Number(this.dataset.value));
              this.previousElementSibling.hidden=true;this.dataset.ready="true";
            }
          }).catch(()=>{});
        }
      });
    }
    const host=make("pc-change-counter","pc-change-number");
    host.setAttribute("aria-hidden","true");host.dataset.value=String(value);wrapper.insertBefore(host,count.nextSibling);
    return wrapper;
  }
  const changeTargets=new WeakMap();
  function revealChangedTool(tool){
    if(!tool?.isConnected)return;
    let first=tool.closest("article");
    while(first?.hidden)first=first.previousElementSibling;
    if(first?.classList.contains("compact-run"))first.querySelector(".run-toggle")?.click();
    if(tool.hidden)inlineActivityToggles.get(tool)?.click();
    if(tool.hidden||tool.closest("article")?.hidden)return;
    tool.open=true;tool.dataset.disclosure="manual";
    tool.querySelector("summary")?.focus({preventScroll:true});tool.scrollIntoView({block:"nearest"});
  }
  function paintChangeSummaries(){
    const keep=new Set();let turn=[];
    function flush(){
      if(!turn.length)return;
      const group=turn;turn=[];
      const changes=group.flatMap(article=>Array.from(article.querySelectorAll(":scope > .tool"),node=>({node,observation:fileObservations.get(node)}))).filter(entry=>entry.observation);
      const operations=changes.map(entry=>entry.observation);
      if(!operations.length)return;
      const report=byChangedFile(operations);
      if(!report.files.length)return;
      const anchor=group.findLast(article=>!article.hidden);
      if(!anchor)return;
      let card=anchor.querySelector(":scope > .pc-change-summary");
      if(!card){card=make("details","pc-change-summary chat-surface");anchor.append(card);}
      keep.add(card);
      changeTargets.set(card,new Map(changes.flatMap(({node,observation})=>observation.files.filter(row=>row.path).map(row=>[pathKey(row.path),node]))));
      const gitAvailable=Boolean($("git-open")&&!$("git-open").disabled);
      const signature=JSON.stringify([report,gitAvailable]);
      if(signature===card.dataset.metrics)return;
      card.dataset.metrics=signature;
      const refocus=card.querySelector("summary")===document.activeElement;
      const head=make("summary","pc-change-summary-title"),name=make("strong","",uiText("تغییرهای ثبت‌شده")),
        heading=make("span","pc-change-heading"),glyph=make("span","pc-chat-card-glyph"),metrics=make("span","pc-change-metrics");
      head.dir="ltr";glyph.append(icon("branch"));heading.dir="rtl";heading.append(name);
      const total=lineBadge(report.total,{complete:report.complete});
      metrics.append(changeCount(report.files.length));if(total)metrics.append(total);
      const arrow=icon("chevron");arrow.classList.add("pc-change-chevron");head.append(glyph,heading,metrics,arrow);
      if(gitAvailable){
        const review=make("button","pc-change-review","بررسی Git");review.type="button";review.dir="rtl";
        review.title="نمایش تغییر خالص Git در کل پروژه";review.prepend(icon("document"));
        review.onclick=event=>{event.preventDefault();event.stopPropagation();$("git-open")?.click();};
        head.append(review);
      }
      const list=make("ul","pc-change-list");list.dir="ltr";
      for(const row of report.files.slice(0,120)){
        const item=make("li",""),file=make("button","pc-change-file"),labels=make("span","pc-change-paths");file.type="button";file.dir="ltr";
        const split=Math.max(row.path.lastIndexOf("/"),row.path.lastIndexOf("\\"));
        const path=make("bdi","pc-change-name",row.path.slice(split+1)||row.path);
        path.dir="ltr";path.title=row.path;labels.append(path);file.title=row.path;
        if(split>0){
          const folder=make("bdi","pc-change-folder",row.path.slice(0,split));
          folder.dir="ltr";folder.title=row.path;labels.append(folder);
        }
        const ext=path.textContent.split(".").pop().toLowerCase();
        file.append(icon(/^(?:sh|ps1|cmd|bat|zsh)$/.test(ext)?"terminal":/^(?:js|jsx|ts|tsx|py|rb|php|json|go|rs|css|html|java|cpp|cs|yaml|yml)$/.test(ext)?"code":"document"),labels);
        file.onclick=()=>revealChangedTool(changeTargets.get(card)?.get(pathKey(row.path)));
        const stats=lineBadge(row.counts,{complete:row.complete,unknownLabel:true});if(!row.counts)stats.dir="rtl";
        item.append(file,stats);list.append(item);
      }
      const body=make("div","pc-change-body"),note=make("p","pc-change-limit");
      note.append(icon("alert"),make("span","","جمع عملیات این پاسخ، نه تغییر خالص Git."+(!report.complete?" بعضی تعدادها گزارش نشده‌اند.":"")));
      body.append(list,note);
      if(report.files.length>120)body.append(make("small","pc-change-limit","نمایش به 120 فایل محدود شده است."));
      card.replaceChildren(head,body);if(refocus)head.focus({preventScroll:true});
    }
    for(const article of messages.children){
      if(article.classList.contains("user")){flush();continue;}
      if(article.classList.contains("assistant"))turn.push(article);
    }
    flush();
    for(const old of messages.querySelectorAll(".pc-change-summary"))if(!keep.has(old))old.remove();
  }
  function activity(busy,{approval=false,question=false,status,phase}={}){
    if(question)approval=false;
    activityRoot.hidden=!busy&&!approval&&!question;activityRoot.classList.toggle("waiting",approval||question);
    const tool=latest.findLast(m=>m.info?.role==="user"||m.parts?.length)?.parts.findLast(p=>p.type==="tool"&&["running","pending"].includes(p.state?.status));
    paintThoughtMarker(approval||question?"waiting":busy?"running":"pending");
    const last=latest.at(-1),part=last?.info?.role==="assistant"?last.parts?.findLast(p=>["tool","text","reasoning"].includes(p.type)):null;
    const waiting=!tool&&status?.type==="retry"&&Number(status.next)>Date.now();
    const label=question?uiText("منتظر پاسخ شما"):approval?uiText("در انتظار تأیید شما"):tool?uiText("اجرای ابزار…"):waiting?uiText("در انتظار تلاش دوباره…"):
      part?.type==="reasoning"?uiText("در حال فکر کردن…"):part?.type==="text"&&part.text?.trim()?uiText("در حال نوشتن پاسخ…"):phase==="plan"?uiText("در حال برنامه‌ریزی…"):uiText("در انتظار پاسخ مدل…");
    $("activity-label").textContent=label;
    paintActivity(activityRoot.hidden?null:{label,waiting:approval||question||waiting,starting:busy&&!approval&&!question&&!waiting&&!tool&&!part&&phase!=="plan"});
    $("thread-state").hidden=!activityRoot.hidden;
    $("thread-state").textContent=uiText("آماده");$("thread-state").dataset.busy=String(busy||approval||question);

    if(following&&busy)follow();
  }
  setInterval(()=>{for(const tool of messages.querySelectorAll('.tool[data-status="running"]')){terminalViews.get(tool)?.tick();if(!tool.dataset.started)continue;const seconds=Math.max(0,Math.floor((Date.now()-Number(tool.dataset.started))/1000));const badge=tool.querySelector('.tool-status-text'),text=uiLocale()==="en"?("Running · "+seconds.toLocaleString("en-US")+" s"):"در حال اجرا · "+seconds.toLocaleString("fa-IR-u-nu-latn")+" ثانیه";if(badge&&badge.textContent!==text)badge.textContent=text;}},1000);
  addEventListener("paastacode:locale",()=>{if(latest.length)render(latest,{...latestMode,preserveAnchor:true});});
  return {render,activity,follow,reset(){latest=[];paintTasks([]);for(const article of messages.children)release(article);messages.replaceChildren();activity(false);follow();}};
}

const inlineActivityState=new WeakMap(),inlineActivityToggles=new WeakMap();
const finishedActivity=el=>el.matches('.tool[data-status="completed"]:not([data-coding-partial]):not([data-agent-question])');
const activityFormat=new Intl.NumberFormat("fa-IR-u-nu-latn");
function activityHeading(button,cards){
  const kinds={command:[uiText("دستور اجرا شد"),"terminal"],web:[uiText("جست‌وجوی وب"),"search"],
    file:[uiText("عملیات فایل"),"document"],search:[uiText("جست‌وجوی کد"),"search"],skill:[uiText("مهارت خوانده شد"),"book"],
    browser:[uiText("بررسی صفحه"),"panel"],action:[uiText("عملیات ابزار"),"toolbox"]};
  const counts=new Map();
  for(const card of cards){
    const type=Object.hasOwn(kinds,card.dataset.activity)?card.dataset.activity:"action";
    counts.set(type,(counts.get(type)||0)+1);
  }
  const parts=[...counts].sort((a,b)=>b[1]-a[1]);
  const limited=parts.slice(0,3);
  const title=limited.map(([type,count])=>activityFormat.format(count)+" "+kinds[type][0]).join(" · ")+
    (parts.length>3?" · "+activityFormat.format(parts.slice(3).reduce((n,[,v])=>n+v,0))+" فعالیت دیگر":"");
  if(button.dataset.activityLabel===title)return;
  button.dataset.activityLabel=title;button.title=title;
  const label=document.createElement("span");label.className="pc-run-title";label.textContent=title;
  const glyph=icon(parts.length===1?kinds[parts[0][0]][1]:"toolbox");glyph.classList.add("pc-run-glyph");
  const chevron=icon("chevron");chevron.classList.add("pc-run-chevron");
  const done=statusMark("done");done.classList.add("pc-run-status");
  button.setAttribute("aria-label",title+" · "+uiText("انجام شد"));
  button.replaceChildren(glyph,label,done,chevron);
}
function inlineActivityRuns(article){
  if(!article.classList.contains("assistant"))return;
  let state=inlineActivityState.get(article);
  if(!state){state=new Map();inlineActivityState.set(article,state);}
  const buttons=new Map([...article.querySelectorAll(":scope > .pc-inline-tools")].map(b=>[b.dataset.anchor,b])),keep=new Set();
  const children=[...article.children].filter(el=>!el.matches(".pc-inline-tools,.pc-vaso-host"));
  if(!children.some(el=>!el.matches("header,.tool,.run-toggle,.pc-change-summary")))return;
  let run=[];
  function flush(){
    const cards=run;run=[];
    if(cards.length<2){for(const row of cards){row.hidden=false;row.classList.remove("pc-activity-member");}return;}
    const key=cards[0].dataset.tool;
    let button=buttons.get(key);
    if(!button){
      button=document.createElement("button");button.type="button";button.className="run-toggle pc-tool-run pc-inline-tools";
      button.dataset.anchor=key;cards[0].before(button);
    }
    keep.add(button);activityHeading(button,cards);
    const show=open=>{
      state.set(key,open);
      button.setAttribute("aria-expanded",String(open));
      for(const row of cards){inlineActivityToggles.set(row,button);row.hidden=!open;row.classList.add("pc-activity-member");}
    };
    button.onclick=()=>show(button.getAttribute("aria-expanded")!=="true");
    show(state.get(key)??cards.some(card=>card.open));
  }
  for(const child of children){
    if(finishedActivity(child)){run.push(child);continue;}
    flush();
    if(child.classList.contains("tool")){child.hidden=false;child.classList.remove("pc-activity-member");}
  }
  flush();
  for(const [key,button] of buttons)if(!keep.has(button)){button.remove();state.delete(key);}
}

function compactRuns(messages){
  let group=[];
  function flush(){
    if(!group.length)return;
    const rows=group;group=[];
    const first=rows[0],cards=rows.flatMap(row=>[...row.querySelectorAll(":scope > .tool")]);
    let button=first.querySelector(":scope > .pc-tool-run:not(.pc-inline-tools)");
    if(cards.length<2){
      button?.remove();
      for(const row of rows){row.hidden=false;row.classList.remove("compact-run");}
      for(const card of cards)card.classList.remove("pc-activity-member");
      return;
    }
    const expanded=first.dataset.showSteps==="true"||!first.dataset.showSteps&&cards.some(card=>card.open);
    if(!button){
      button=document.createElement("button");button.type="button";button.className="run-toggle pc-tool-run";
      first.prepend(button);
    }
    activityHeading(button,cards);
    for(const card of cards)card.classList.add("pc-activity-member");
    function show(value){
      first.dataset.showSteps=String(value);first.hidden=false;
      first.classList.toggle("compact-run",!value);button.setAttribute("aria-expanded",String(value));
      for(const row of rows.slice(1)){
        row.hidden=!value;row.classList.remove("compact-run");
        row.querySelector(":scope > .pc-tool-run:not(.pc-inline-tools)")?.remove();
      }
    }
    button.onclick=()=>show(button.getAttribute("aria-expanded")!=="true");
    show(expanded);
  }
  for(const article of messages.children){
    const cards=[...article.querySelectorAll(":scope > .tool")];
    if(cards.length&&[...article.children].every(child=>child.matches("header,.run-toggle,.tool,.pc-change-summary,.pc-vaso-host"))&&cards.every(finishedActivity)){
      group.push(article);continue;
    }
    flush();
    article.hidden=false;article.classList.remove("compact-run");
    article.querySelector(":scope > .pc-tool-run:not(.pc-inline-tools)")?.remove();
    inlineActivityRuns(article);
  }
  flush();
}
