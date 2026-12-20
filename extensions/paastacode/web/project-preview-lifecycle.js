export function openProjectPreviewLifecycle({raw,api,ensureSession,current,language,labelDialog,onClose}){
 const en=language==="en",t=(fa,eng)=>en?eng:fa,match=/^\/qa-preview(?:[ \t]+(start|show|stop|restart|check|audit))?$/i.exec(raw);
 if(!match||document.getElementById("qa-preview-lifecycle"))return false;
 const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const dialog=el("dialog");dialog.id="qa-preview-lifecycle";dialog.className="chat-surface";
 dialog.style.cssText="max-width:min(36rem,92vw);padding:20px;overflow:auto";
 const title=el("h3",t("پیش‌نمایش پروژه","Project preview"));
 const note=el("p",t("فقط خروجیِ ساخته‌شدهٔ رابط پروژه باز می‌شود. هیچ فرمان، سرور API، درخواست مدل یا تصویری ارسال نمی‌شود.","Opens only the built frontend. No commands, backend, model request, or screenshot."));
 const picker=el("select");picker.setAttribute("aria-label",t("عملیات پیش‌نمایش","Preview action"));
 for(const [key,fa,english] of [["start","آماده‌سازی و نمایش","Start and show"],["show","نمایش دوباره","Show existing"],["restart","راه‌اندازی دوباره","Restart"],["stop","توقف پیش‌نمایش","Stop"],["check","بررسی ساختاری محلی","Local structural audit"]]){
   const option=el("option",t(fa,english));option.value=key;picker.append(option);
 }
 picker.value=match[1]?.toLowerCase()==="audit"?"check":match[1]?.toLowerCase()??"start";
 const status=el("p");status.setAttribute("role","status");let previousMeasures;
 const apply=el("button",t("انجام","Confirm")),cancel=el("button",t("بستن","Close"));
 for(const button of [apply,cancel]){button.type="button";button.className="button secondary";}
 cancel.onclick=()=>dialog.close();dialog.onclose=()=>{dialog.remove();onClose?.();};
 dialog.append(title,note,picker,status,apply,cancel);
 apply.onclick=async event=>{
   if(!event.isTrusted||apply.disabled||!current())return;
   previousMeasures?.remove();previousMeasures=undefined;
   apply.disabled=picker.disabled=true;status.textContent=t("در حال آماده‌سازی…","Working…");
   try{
     const id=await ensureSession();if(!id||!current())return;
     const outcome=await api("v2/qa-preview/lifecycle","POST",{id,action:picker.value,confirmed:true});
     if(!dialog.open||!current())return;
     const labels={
       "project-preview-started":t("پیش‌نمایش باز شد.","Preview opened."),
       "project-preview-shown":t("پیش‌نمایش نمایش داده شد.","Existing preview is visible."),
       "project-preview-restarted":t("نسخهٔ فعلی خروجی دوباره باز شد.","The current built output was reopened."),
       "project-preview-stopped":t("پیش‌نمایش بسته شد.","Preview stopped.")
     };
     if(outcome.code==="preview-check-ok"){
       const {width,height}=outcome.viewport;
       status.textContent=t("بررسی محلی بدون عکس: ","Local structural audit without screenshot: ")+width+" × "+height+
         t("؛ بیرون‌زدگی افقی: ","; horizontal overflow: ")+outcome.horizontalOverflowPx+
         t("؛ کنترل قابل‌مشاهده: ","; visible controls: ")+outcome.visibleControls;
       if(outcome.audit&&typeof outcome.audit==="object"){
         const measures=el("dl");for(const [key,value] of Object.entries(outcome.audit)){
           if(!Number.isSafeInteger(value)||!/^[a-z][A-Za-z0-9]{0,40}$/.test(key))continue;
           measures.append(el("dt",key.replace(/[A-Z]/g,c=>" "+c.toLowerCase())),el("dd",String(value)));
         }
         measures.dir="ltr";previousMeasures=measures;status.after(measures);
       }
     }else status.textContent=labels[outcome.code]||t("پیش‌نمایش آماده یا قابل‌نمایش نبود. وجود یک خروجیِ ساخته‌شده را بررسی کنید.","Preview is unavailable. Check that the project has one built frontend output.");
   }catch(error){
     const errors={
       "project-preview-no-active":t("برای این گفتگو پیش‌نمایشی باز نیست.","This conversation has no active preview."),
       "project-preview-busy":t("یک پیش‌نمایش دیگر یا یک بررسی فعال است.","Another preview or review is active."),
       "project-preview-unavailable":t("خروجی ساخته‌شده پیدا نشد.","No built frontend was found."),
       "project-preview-ambiguous":t("بیش از یک خروجی ساخته‌شده پیدا شد.","More than one built frontend was found."),
       "project-preview-desktop-required":t("نسخهٔ دسکتاپ و فضای کار را باز نگه دارید.","Keep the desktop app and workspace open."),
       "project-preview-tab-unavailable":t("تب ایزوله آماده نشد یا بازبینی در حال انجام است.","The isolated tab was not ready or another review is active."),
       "project-preview-cancelled":t("این عملیات لغو شد.","The action was cancelled.")
     };
     if(dialog.open&&current())status.textContent=errors[error?.code]||t("عملیات کامل نشد.","The action was not completed.");
   }
   finally{apply.disabled=picker.disabled=false;}
 };
 document.body.append(dialog);labelDialog?.(dialog);dialog.showModal();return true;
}
