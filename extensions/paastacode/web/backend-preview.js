const command=/^\/qa-backend(?=\s|$)\s*([\s\S]*)$/i;
const backend=/بک\s*ا[ن‌]د|بک‌اند|بکند|سرور\s*(?:محلی|پروژه|برنامه)|(?:\bbackend\b|\b(?:local|dev)\s+server\b)/iu;
const browser=/مروگر|مرورگر|پیش\s*نمایش|(?:\bbrowser\b|\bpreview\b)/iu;
const imperative=/بالا\s*(?:بیار|بیاری|بیارید|بیاور|بیاوری)|(?:بیار|بیاری|بیاریش|بیارید|بیاور|بیاوری)\s*(?:\S+\s+){0,4}بالا|راه\s*انداز(?:ی)?\s*(?:کن|کنی)|(?:اجرا|باز)(?:ش)?\s*(?:کن|کنی|بکن)|\b(?:bring|start|launch|open)\b/iu;
const explanatory=/چرا|چطور|چجور|چگونه|توضیح|به\s*من\s*بگو|(?:^|\s)روشِ?(?:\s|$)|(?:این|اون)\s+جمله|ترجمه|نکن(?:ید)?|نیار|نیاری|اجرا\s+نشه|(?:\bwhy\b|\bhow\b|\bexplain\b|\bexample\b|\btranslate\b|\b(?:don['’]t|do not|never)\b)/iu;
function canonical(value){return value.normalize("NFKC").replace(/[\u200c\u200d]/g," ").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/\s+/g," ").trim().toLowerCase();}
export function parseBackendPreviewIntent(input,{allowFollowUp=false}={}){
 const raw=typeof input==="string"?input.trim():"";
 const exact=command.exec(raw);
 if(exact)return {matched:true,invalid:exact[1].length!==0,kind:"command"};
 if(!raw||raw.length>450||/https?:\/\//i.test(raw)||/^\s*[>\u00ab"“'\x60]/u.test(raw)||/\x60{3}/.test(raw))return null;
 const value=canonical(raw);
 if(explanatory.test(value)||!imperative.test(value))return null;
 if(backend.test(value)&&browser.test(value)||/\b(?:start|launch)\s+(?:the\s+)?(?:backend|local dev server)\b/i.test(value)||/بک\s*اند(?:ش|و)?(?:\s+\S+){0,3}\s+بالا\s*بیار/u.test(value))return {matched:true,invalid:false,kind:"natural"};
 if(allowFollowUp&&/(?:بیارش|بیاریش|بیاورش|خودت|دسترسی\s*(?:کامل|فول)|(?:\bgo ahead\b|\bfull access\b))/iu.test(value))return {matched:true,invalid:false,kind:"follow-up"};
 return null;
}
const operations=new Set(["start","show","stop"]);
export function parseBackendPreviewCommand(value){
 const found=command.exec(typeof value==="string"?value.trim():"");
 if(!found)return null;
 const action=found[1].trim().toLowerCase()||"start";
 return {action,invalid:!operations.has(action)};
}
export function backendPreviewStatus(code,language="fa"){
 const labels={
 "backend-preview-visible":["بک‌اند به بررسی HTTP پاسخ داد و پیش‌نمایش در مرورگر برنامه باز شد.","Backend answered the HTTP readiness check and opened in the app browser."],
 "backend-preview-stopped":["اجرای محلی متوقف شد.","Local preview stopped."],
 "backend-preview-desktop-required":["برای پیش‌نمایش باید برنامهٔ ویندوز و فضای کار باز باشند.","Keep the Windows app and workspace open to use this preview."],
 "backend-preview-unavailable":["پیش‌نمایش بک‌اند برای این پروژه در دسترس نیست.","The backend preview is unavailable for this project."],
 "backend-preview-denied":["اجرای بک‌اند تأیید نشد.","Backend execution was not approved."],
 "backend-preview-scope-changed":["پروژه یا گفت‌وگو تغییر کرد.","The project or conversation changed."],
 "backend-preview-unsupported":["این نوع اجرای محلی در این پروژه پشتیبانی نمی‌شود.","This local preview recipe is not supported."],
 "backend-preview-recipe-unavailable":["ورودی ASGI یا محیط Python پروژه پیدا نشد.","The ASGI entry point or project Python environment could not be verified."],
 "backend-preview-recipe-changed":["تنظیمات اجرا عوض شده‌اند. دوباره بازبینی کن.","The verified recipe changed. Review it again."],
 "backend-preview-approval-required":["برای اجرا باید دستور ثابت محلی را تأیید کنی.","The fixed local recipe needs your approval."],
 "backend-preview-review-unavailable":["پیشنهاد اجرا منقضی یا استفاده شده است. دوباره بازبینی کن.","The review expired or was used. Review it again."],
 "backend-preview-dependency-unavailable":["وابستگی‌های اجرای برنامه در محیط محلی آماده نیستند. چیزی نصب نشد.","The project environment is missing a runtime dependency. Nothing was installed."],
 "backend-preview-process-failed":["فرایند محلی به‌درستی اجرا نشد.","The local process did not start successfully."],
 "backend-preview-not-ready":["بک‌اند به‌موقع به بررسی HTTP پاسخ سالم نداد.","The backend did not confirm HTTP readiness in time."],
 "backend-preview-tab-unavailable":["بک‌اند آماده شد، ولی نمایش در مرورگر داخلی تأیید نشد.","The backend was ready, but the app could not confirm a visible internal tab."],
 "backend-preview-no-active":["برای این گفت‌وگو بک‌اند فعالی پیدا نشد.","This conversation has no active backend preview."],
 "backend-preview-stop-failed":["توقف پیش‌نمایش تأیید نشد.","The app could not verify that the preview stopped."],
 "backend-preview-busy":["یک کار دیگر برای همین پیش‌نمایش در حال انجام است.","Another action is already running for this preview."],
 "backend-preview-cancelled":["پیش‌نمایش لغو شد؛ چیزی دوباره اجرا نشد.","The preview was cancelled. No retry was started."],
 };
 return labels[code]?.[language==="en"?1:0]??(language==="en"?"The backend preview action was not completed.":"کار پیش‌نمایش بک‌اند کامل نشد.");
}
export function openBackendPreview({action,api,ensureSession,current,language,labelDialog,onClose,document=globalThis.document}={}){
 if(!operations.has(action)||document.getElementById("qa-backend-preview")||!current())return false;
 const en=language==="en",t=(fa,eng)=>en?eng:fa;
 const make=(tag,label)=>{const node=document.createElement(tag);if(label)node.textContent=label;return node;};
 const dialog=make("dialog");dialog.id="qa-backend-preview";dialog.className="pa-context-dialog pa-project-tool";dialog.dir=en?"ltr":"rtl";
 const head=make("header");head.className="pa-context-head";
 const title=make("h2",t("پیش‌نمایش بک‌اند محلی","Local backend preview"));title.id="qa-backend-preview-title";
 dialog.setAttribute("aria-labelledby",title.id);
 const body=make("section");body.className="pa-project-tool-body";
 const note=make("p",action==="stop"?t("فقط فرایندی متوقف می‌شود که پاستاکد برای همین گفت‌وگو راه انداخته است.","Only the process started by PaastaCode for this conversation can be stopped."):
  action==="show"?t("فقط پیش‌نمایش موجود باز می‌شود؛ فرایند تازه‌ای اجرا نمی‌شود.","Show this conversation’s existing preview without starting a new process."):
  t("کد ورودی ASGI و محیط Python همین پروژه با مجوزهای حساب ویندوزت اجرا می‌شوند. برنامه متغیرهای محیطی را محدود می‌کند، اما این اجرا سندباکس نیست. پاستاکد چیزی نصب نمی‌کند و درخواستی به مدل نمی‌فرستد.","The project’s ASGI code runs with your Windows account’s permissions. The app limits the launch environment, but this is not a sandbox. PaastaCode installs nothing and makes no model request."));
 const plan=make("dl");plan.className="pc-browser-facts";plan.hidden=true;
 const status=make("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");status.tabIndex=-1;
 const buttons=make("div");buttons.className="pa-project-tool-list";
 const apply=make("button",action==="stop"?t("توقف پیش‌نمایش","Stop preview"):action==="show"?t("نمایش پیش‌نمایش","Show preview"):t("تأیید و اجرای بک‌اند","Approve and start backend"));
 const close=make("button",t("بستن","Close"));
 for(const button of [apply,close]){button.type="button";button.className="button secondary";}
 let scope,review,active=true;const alive=()=>dialog.open&&current();
 if(action==="start")apply.disabled=true;
 close.onclick=()=>dialog.close();
 dialog.addEventListener("close",()=>{active=false;dialog.remove();onClose?.();},{once:true});
 head.append(title);buttons.append(apply,close);body.append(note,plan,status,buttons);dialog.append(head,body);
 const setStatus=code=>{if(alive())status.textContent=backendPreviewStatus(code,language);};
 async function send(operation,payload={}){
  if(!active||!alive())return null;
  scope??=await ensureSession();if(!scope||!alive())return null;
  return api("v2/backend-preview/"+operation,"POST",{id:scope,...payload});
 }
 apply.onclick=async event=>{
  if(!event.isTrusted||apply.disabled||!alive())return;
  if(action==="start"&&(!review||review.expiresAt<=Date.now())){apply.disabled=true;return setStatus("backend-preview-review-unavailable");}
  apply.disabled=true;
  status.textContent=action==="start"?t("در انتظار آمادگی HTTP و باز شدن مرورگر…","Waiting for HTTP readiness and the app browser…"):t("در حال بررسی پیش‌نمایش…","Updating the preview…");
  try{
   const result=await send(action,action==="start"?{ticket:review.ticket,confirmed:true}:{confirmed:true});
   if(result)setStatus(result.code);
  }catch(error){setStatus(error?.code);}
 };
 document.body.append(dialog);labelDialog?.(dialog);dialog.showModal();
 if(action==="start"){
  status.textContent=t("در حال بررسی ورودی بک‌اند و محیط محلی…","Checking the local backend and Python environment…");
  void send("preview").then(result=>{
   if(!result||!alive())return;
   if(result.code!=="backend-preview-review"){setStatus(result.code);return;}
   if(result.recipe!=="windows-venv-asgi-server"||result.entry!=="server.py:app"||
      typeof result.ticket!=="string"||!/^backend_[a-f0-9]{32}$/.test(result.ticket)||!Number.isFinite(result.expiresAt)||result.expiresAt<=Date.now()){
    setStatus("backend-preview-review-unavailable");return;
   }
   review={ticket:result.ticket,expiresAt:result.expiresAt};
   for(const [key,value] of [
    [t("محیط اجرا","Interpreter"),t("محیط مجازی Python همین پروژه","This project’s Python virtual environment")],
    [t("ورودی ASGI","ASGI entry"),"server.py:app"],
    [t("روش اجرا","Launcher"),"Python -I -B · PaastaCode Uvicorn"] ,
    [t("اتصال","Bind"),"127.0.0.1"],
    [t("بررسی سلامت","Readiness"),"GET /api/status → ok: true"],
   ]){
    const valueNode=make("dd",value);valueNode.dir="auto";plan.append(make("dt",key),valueNode);
   }
   plan.hidden=false;status.textContent=t("دستور اجرای ثابت پاستاکد آمادهٔ تأیید است.","The fixed local launch recipe is ready for approval.");apply.disabled=false;
  }).catch(error=>setStatus(error?.code));
 }
 return true;
}
