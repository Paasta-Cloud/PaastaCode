import {parseQaCommand,qaPreviewUrl} from "./qa-preview-url.js";
export const qaIntent=text=>!!parseQaCommand(text)||/^(?:لطفاً\s+|لطفا\s+)?از\s+ابزار\s+QA\s+(?:برای|استفاده)/iu.test(text)||/^use (?:the )?qa tool\b/i.test(text);
const statuses={
 "qa-vision-desktop-required":["بازبینی تصویری به پاستاکد دسکتاپ نیاز دارد.","Visual QA requires PaastaCode Desktop."],
 "qa-vision-preview-start-failed":["پیش‌نمایش نسخهٔ ساخته‌شدهٔ پروژه آماده نشد. اگر ساخت قبلی ناقص است، اول بیلد را کامل کنید.","The built project preview could not start. If the build is incomplete, finish it first."],
 "qa-vision-preview-ambiguous":["چند خروجی بیلد پیدا شد. برنامه به‌جای حدس، پیش‌نمایش را باز نکرد.","Multiple builds were found. No preview was opened rather than guessing."],
 "qa-vision-preview-start-denied":["پیش‌نمایش محلی راه نیفتاد. تصویری فرستاده نشد.","The local preview was not started. No image was sent."],
 "qa-vision-no-preview":["پیش‌نمایش در نشانی داده‌شده بارگذاری نشد. نشانی را بررسی کنید.","The preview did not load at that address. Check the URL."],
 "qa-vision-no-model":["مدل تصویری سازگار در اشتراک فعلی تأیید نشد.","No compatible vision model was verified for this subscription."],
 "qa-vision-subscription-required":["برای بررسی تصویری، اشتراک فعال پاستا لازم است. از کیف پول استفاده نمی‌شود.","Visual QA requires an active Paasta subscription. It does not use your wallet."],
 "qa-vision-catalogue-unavailable":["فهرست مدل‌های اشتراک خوانده نشد. فعلاً تصویری ارسال نمی‌شود.","The subscription model catalogue could not be verified. No image was sent."],
 "qa-vision-offer-changed":["مدل یا تعرفه پس از تأیید تغییر کرد. بررسی را دوباره شروع کنید.","The reviewer model or rate changed after approval. Start a new review."],
 "qa-vision-state-unavailable":["وضعیت ایجنت بررسی نشد. کمی بعد دوباره امتحان کنید.","The agent status could not be verified. Try again shortly."],
 "qa-vision-session-required":["این بررسی برای گفتگوی فعلی در دسترس نیست. از گفتگوی اصلی پروژه اجرا کنید.","Start visual QA from the main project chat."],
 "qa-vision-busy":["یک کار دیگر هنوز در حال اجراست. پس از پایانش دوباره امتحان کن.","Another action is running. Try again after it completes."],
 "qa-vision-denied":["ارسال تصویر تأیید نشد. هیچ تصویری ارسال نشد.","Image sharing was not approved. No image was sent."],
 "qa-vision-expired":["زمان تأیید گذشت. اگر هنوز می‌خواهی، دوباره /qa را اجرا کن.","Approval expired. Run /qa again if you still want the review."],
 "qa-vision-timeout":["در مهلت مقرر تأیید یا پاسخ نگرفتیم. نتیجه‌ای ثبت نشد.","The review timed out. No result was recorded."],
 "qa-vision-cancelled":["پیش‌نمایش تغییر کرد و بازبینی لغو شد.","The preview changed; the review was cancelled."],
 "qa-vision-capture-failed":["گرفتن تصویر انجام نشد. پیش‌نمایش را دوباره باز کن و تلاش کن.","The preview could not be captured. Reopen it and try again."],
 "qa-vision-provider-http-error":["مدل تصویری پاسخ موفق نداد. کد HTTP و شناسه، اگر موجود باشند، در گزارش فنی ثبت می‌شوند.","The vision service returned an HTTP error. Status and an available request ID are in the technical report."],
 "qa-vision-provider-connect-error":["درخواست تصویری پاسخ قابل خواندن نگرفت؛ نمی‌شود از این وضعیت نتیجه گرفت که هزینه‌ای ثبت شده یا نه.","The vision request had no readable response. This does not establish whether usage was charged."],
 "qa-vision-provider-response-shape":["مدل پاسخ داد، اما نتیجهٔ ساختاریافته‌ای که ابزار بتواند نمایش دهد دریافت نشد.","The model answered but did not produce findings the tool could display."],
 "qa-vision-provider-output-limit":["پاسخ مدل تصویری قبل از ثبت نتیجهٔ کامل به سقف خروجی رسید.","The vision model reached its output limit before complete findings were returned."],
 "qa-vision-provider-failed":["مدل تصویری نتیجهٔ معتبر نداد. گزارش آماده نشد.","The vision service did not return valid observations."],
 "qa-vision-unavailable":["بازبینی تصویری در این گفتگو در دسترس نیست.","Visual QA is not available in this chat."],
};
statuses["qa-vision-preview-required"]=["نسخهٔ ساخته‌شدهٔ قابل پیش‌نمایش پیدا نشد. اگر بیلد ندارید، ابتدا از ایجنت بخواهید آن را آماده کند. برای پیش‌نمایش آماده می‌توانید نشانی لوکال را هم وارد کنید.","No built preview was found. Ask the agent to prepare a build first, or enter an existing local preview URL."];
statuses["qa-vision-preview-invalid"]=["یک نشانی لوکال همراه با درگاه وارد کنید.","Enter a local URL with a port."];
const terms={
 kind:{overflow:["بیرون‌زدگی","Overflow"],clipping:["بریدگی","Clipping"],overlap:["هم‌پوشانی","Overlap"],misalignment:["ناهماهنگی تراز","Misalignment"],spacing:["فاصله‌گذاری","Spacing"],contrast:["کنتراست","Contrast"],legibility:["خوانایی","Legibility"],interaction_visibility:["نمایش کنترل","Control visibility"],visual_inconsistency:["ناهماهنگی بصری","Visual inconsistency"],blank_viewport:["صفحهٔ خالی","Blank viewport"]},
 region:{whole:["کل صفحه","whole page"],top_left:["بالا چپ","top left"],top_center:["بالا وسط","top center"],top_right:["بالا راست","top right"],middle_left:["وسط چپ","middle left"],center:["مرکز","center"],middle_right:["وسط راست","middle right"],bottom_left:["پایین چپ","bottom left"],bottom_center:["پایین وسط","bottom center"],bottom_right:["پایین راست","bottom right"]},
 severity:{minor:["جزئی","minor"],moderate:["متوسط","moderate"],major:["جدی","major"]},
};
export function openQaVisualCommand({api,id,model,language="fa",current,labelDialog,addToDraft,onClosed,previewUrl,invalidPreview=false}){
 if(document.getElementById("qa-current-review"))return false;
 const en=language==="en"?1:0,t=(fa,english)=>en?english:fa;
 const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const dialog=el("dialog");dialog.id="qa-current-review";dialog.className="picker simple-picker";
 const heading=el("h2",t("بازبینی تصویری","Visual QA")),status=el("p");
 const list=el("ul"),close=el("button",t("بستن","Close"));
 close.type="button";close.onclick=()=>dialog.close();
 const targetForm=el("form"),urlLabel=el("label",t("نشانی پیش‌نمایش محلی","Local preview URL")),targetInput=el("input");
 const go=el("button",t("بازکردن پیش‌نمایش","Open preview"));
 targetInput.type="url";targetInput.dir="ltr";targetInput.maxLength=240;targetInput.autocomplete="off";
 targetInput.placeholder="http://127.0.0.1:3000/";
 urlLabel.append(targetInput);go.type="submit";targetForm.append(urlLabel,go);targetForm.hidden=true;
 status.setAttribute("role","status");dialog.append(heading,status,list,targetForm,close);document.body.append(dialog);labelDialog(dialog);
 let pending=null,sessionId=null;
 const cancel=()=>{pending?.abort();dialog.remove();onClosed?.();};
 dialog.addEventListener("close",cancel,{once:true});
 dialog.showModal();
 const ask=(code,url)=>{
  status.textContent=statuses[code][en];targetForm.hidden=false;
  targetInput.value=url||"";targetInput.focus({preventScroll:true});
 };
 targetForm.onsubmit=event=>{
  event.preventDefault();
  if(!event.isTrusted||pending)return;
  const url=qaPreviewUrl(targetInput.value.trim());
  if(!url){ask("qa-vision-preview-invalid",targetInput.value);return;}
  void start(url);
 };
 async function start(url){
  if(pending||!dialog.open)return;
  const controller=new AbortController();pending=controller;
  targetForm.hidden=true;list.replaceChildren();dialog.dataset.qaBackground="";
  status.textContent=t("پیش‌نمایش آماده می‌شود. هیچ تصویری بدون تأیید شما ارسال نمی‌شود.","Preparing the preview. No image is shared without your approval.");
  try{
   sessionId??=await id();
   if(!sessionId||!current()||controller.signal.aborted)throw Error();
   const result=await api("v2/qa/review","POST",{id:sessionId,model,...(url?{previewUrl:url}:{})},{signal:controller.signal});
   if(!current()||controller.signal.aborted||!dialog.open)return;
   if(result?.code!=="qa-vision-ok"){
    const code=Object.hasOwn(statuses,result?.code)?result.code:"qa-vision-unavailable";
    if(["qa-vision-preview-required","qa-vision-no-preview","qa-vision-preview-invalid","qa-vision-preview-ambiguous"].includes(code))ask(code,url);
    else status.textContent=statuses[code][en];
    return;
   }
   const rows=(Array.isArray(result.observations)?result.observations:[]).slice(0,6).flatMap(o=>{
    const values=["kind","region","severity"].map(k=>Object.hasOwn(terms[k],o?.[k])?terms[k][o[k]][en]:null);
    return values.every(Boolean)?[values.join(" · ")]:[];
   });
   status.textContent=rows.length?t("یافته‌های همین پیش‌نمایش:","Observations from the current preview:"):t("در این تصویر مشکل مشخصی پیدا نشد. این نتیجه همهٔ صفحه‌ها را تأیید نمی‌کند.","No clear issue was found in this screenshot. This does not verify every page.");
   const boundary=result.staticPreview===true?t("فقط ظاهر بیلد بررسی شد؛ بک‌اند و API تست نشدند.","Only the built UI was reviewed; backend and API were not tested."):"";
   if(boundary)status.textContent+=" "+boundary;
   for(const row of rows)list.append(el("li",row));
   if(rows.length){
    const add=el("button",t("افزودن نتیجه به پیام","Add result to message"));add.type="button";
    add.onclick=event=>{if(!event.isTrusted||!current())return;addToDraft(t("یافته‌های بررسی تصویری پیش‌نمایش:","Current visual QA observations:")+"\n"+(boundary?boundary+"\n":"")+rows.join("\n"));dialog.close();};
    close.before(add);
   }
  }catch(error){if(dialog.open&&!controller.signal.aborted){const code=Object.hasOwn(statuses,error?.code)?error.code:"qa-vision-unavailable";status.textContent=statuses[code][en];}}
  finally{
   if(pending===controller)pending=null;
   delete dialog.dataset.qaBackground;
   if(dialog.open&&targetForm.hidden)close.focus({preventScroll:true});
  }
 }
 if(invalidPreview)ask("qa-vision-preview-invalid",previewUrl);
 else void start(previewUrl);
 return true;
}
