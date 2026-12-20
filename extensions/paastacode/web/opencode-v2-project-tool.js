export const projectToolOperations=Object.freeze({
  "text.trim-lines":["Trim whitespace on each line","پاک‌کردن فاصله‌های ابتدا و انتهای هر خط"],
  "text.unique-lines":["Remove duplicate lines","حذف خط‌های تکراری"],
  "text.sort-lines":["Sort lines","مرتب‌سازی خط‌ها"],
  "json.pretty":["Format JSON","مرتب‌سازی ظاهر JSON"],
  "json.select":["Select a JSON value","انتخاب یک مقدار از JSON"],
});
const maxInput=16_384,maxOutput=32_768,bytes=value=>new TextEncoder().encode(value).length;
export function parseProjectToolCommand(value){
 const found=/^\/tool-draft(?=\s|$)\s*([\s\S]*)$/i.exec(String(value??"").trim());
 return found?{brief:found[1].trim(),invalid:found[1].length>1000}:null;
}
function proposal(value){
 if(!value||typeof value!=="object"||!Object.hasOwn(projectToolOperations,value.operation)||
    typeof value.name!=="string"||!/^[a-z][a-z0-9-]{1,39}$/.test(value.name)||
    typeof value.description!=="string"||value.description.length>160)return null;
 const options=value.options;
 if(!options||typeof options!=="object"||Array.isArray(options))return null;
 let detail="";
 if(value.operation==="text.sort-lines"){
  if(Object.keys(options).length!==1||!["asc","desc"].includes(options.order))return null;
  detail=options.order;
 }else if(value.operation==="json.select"){
  if(Object.keys(options).length!==1||!Array.isArray(options.path)||options.path.length<1||options.path.length>8||
     options.path.some(x=>!(typeof x==="string"&&/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(x)&&!["__proto__","constructor","prototype"].includes(x)||Number.isSafeInteger(x)&&x>=0&&x<=9999)))return null;
  detail=JSON.stringify(options.path);
 }else if(Object.keys(options).length)return null;
 return {name:value.name,description:value.description,operation:value.operation,detail};
}
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9._:-]{1,120}$/.test(value);
const reviewId=value=>typeof value==="string"&&/^draft_[a-f0-9]{32}$/.test(value);
const savedId=value=>typeof value==="string"&&/^tool_[a-f0-9]{32}$/.test(value);
export function openProjectTool({api,ensureSession,isCurrent,model="",brief="",language="fa",modelUse=false,document=globalThis.document}={}){
 if(typeof api!=="function"||typeof ensureSession!=="function"||typeof isCurrent!=="function"||!isCurrent())return false;
 const en=language==="en",t=(english,persian)=>en?english:persian;
 const el=(tag,text,className)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;};
 const button=(label)=>{const node=el("button",label,"f-button");node.type="button";return node;};
 const dialog=el("dialog","","pa-context-dialog pa-project-tool");dialog.dir=en?"ltr":"rtl";
 const head=el("header","","pa-context-head"),title=el("h2",t("Project tools","ابزارهای پروژه")),close=button(t("Close","بستن"));
 title.id="pa-project-tool-heading";dialog.setAttribute("aria-labelledby",title.id);head.append(title,close);
 const body=el("div","","pa-project-tool-body");
 const helper=el("p",t("Saved for this project only. Running is local: no model, commands, network, or file changes.","ابزار فقط در همین پروژه ذخیره می‌شود. اجرای آن محلی است و از مدل، دستور، شبکه یا تغییر فایل استفاده نمی‌کند."),"muted");
 const briefLabel=el("label",t("Describe a text or JSON operation","کار موردنظر روی متن یا JSON را توضیح بده"));
 const briefBox=el("textarea");briefBox.rows=3;briefBox.maxLength=1000;briefBox.value=brief;briefLabel.append(briefBox);
 const propose=button(t("Ask model for a proposal","درخواست پیشنهاد از مدل"));
 const modelNote=el("p",t("A model request may use credits. Nothing is saved until you review it.","درخواست پیشنهاد ممکن است اعتبار مصرف کند. تا تأیید شما چیزی ذخیره نمی‌شود."),"muted");
 const stage=el("section","","pa-project-tool-stage"),list=el("section","","pa-project-tool-list");
 const status=el("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 body.append(helper,briefLabel,modelNote,propose,status,stage,list);dialog.append(head,body);
 let alive=true,active=false,revision=0,id,sessionPending,toolView;
 const allowed=()=>alive&&dialog.open&&isCurrent();
 const update=()=>{propose.disabled=active||!model||!briefBox.value.trim();};
 const known=()=>{if(!allowed()){status.textContent=t("The open project or chat changed. Reopen this panel.","پروژه یا گفت‌وگو عوض شد. پنجره را دوباره باز کن.");return false;}return true;};
 const request=async(path,payload={})=>{
   if(!known())throw new Error();
   if(!id){
     sessionPending??=Promise.resolve().then(ensureSession).finally(()=>{sessionPending=undefined;});
     id=await sessionPending;
   }
   if(!validId(id)||!known())throw new Error();
   const response=await api("v2/tool-draft/"+path,"POST",{id,...payload});
   if(!known())throw new Error();return response;
 };
 const failure=()=>{if(allowed())status.textContent=t("This step could not be completed. No action will retry automatically.","این مرحله کامل نشد. هیچ اقدامی خودکار تکرار نمی‌شود.");};
 function describe(draft){
   const descriptor=el("div","","pa-project-tool-description");
   const op=el("p",projectToolOperations[draft.operation][en?0:1],"muted");
   descriptor.append(el("strong",draft.name),op,el("p",draft.description));
   if(draft.detail){const detail=el("code",draft.detail);detail.dir="ltr";descriptor.append(detail);}
   return descriptor;
 }
 function showTool(record){
  const draft=proposal(record);if(!draft||!savedId(record.id))return;
  const pending=++revision;stage.replaceChildren(describe(draft));toolView=record.id;
  const label=el("label",t("Input (processed locally)","ورودی (پردازش محلی)")),input=el("textarea");input.rows=4;input.maxLength=maxInput;input.dir="auto";label.append(input);
  const run=button(t("Run locally","اجرای محلی")),result=el("pre");result.hidden=true;result.dir="auto";result.tabIndex=0;
  stage.append(label,run,result);
  if(modelUse===true&&model){
   const preview=button(t("Review use with model","بازبینی برای استفاده با مدل"));
   const share=el("section","","pa-project-tool-stage"),labelText=t("Review the exact output before sending","خروجی دقیق را قبل از ارسال بررسی کن");
   stage.append(preview,share);
   let attempt=0,previewPending=false,dispatching=false;
   const refreshPreview=()=>{
    preview.disabled=previewPending||dispatching||!input.value||bytes(input.value)>maxInput;
   };
   refreshPreview();
   input.addEventListener("input",()=>{
    if(!dispatching){attempt++;share.replaceChildren();}
    refreshPreview();
   });
   preview.onclick=async event=>{
    if(!event.isTrusted||preview.disabled||!known()||revision!==pending)return;
    const selection=++attempt;
    const exactInput=input.value;
    previewPending=true;refreshPreview();share.replaceChildren();
    status.textContent=t("Preparing local preview…","در حال آماده‌سازی پیش‌نمایش محلی…");
    try{
     const reply=await request("preview-use",{model,toolId:record.id,input:exactInput});
     if(revision!==pending||selection!==attempt)return;
     if(typeof reply?.ticket!=="string"||!/^use_[a-f0-9]{32}$/.test(reply.ticket)||
        reply.toolName!=="paasta_scope_project_data_transform"||
        typeof reply.output!=="string"||bytes(reply.output)>maxOutput||
        !Number.isFinite(reply.expiresAt)||reply.expiresAt<=Date.now())throw new Error();
     const heading=el("h3",labelText),target=el("bdi",model);target.dir="ltr";
     const disclosure=el("p",t("The selected model can receive the exact output below only if it calls the approved tool. This turn may make up to two requests at the selected model and account rate: one to choose whether to use the tool, then one to summarize the approved output. Raw input and chat history are not sent. Do not share sensitive output.","مدل انتخاب‌شده فقط با فراخوانی ابزار تأییدشده همین خروجی را دریافت می‌کند. این نوبت حداکثر دو درخواست با تعرفهٔ مدل و حساب انتخاب‌شده دارد: تصمیم دربارهٔ استفاده از ابزار و سپس خلاصه‌کردن خروجی تأییدشده. ورودی خام و تاریخچهٔ گفت‌وگو ارسال نمی‌شود. خروجی حساس را نفرست."),"muted");
     const output=el("pre");output.textContent=reply.output;output.dir="auto";output.tabIndex=0;
     const use=button(t("Approve and use with model","تأیید و استفاده با مدل"));
     const cancel=button(t("Cancel review","انصراف از ارسال"));
     status.textContent="";
     share.replaceChildren(heading,target,disclosure,output,use,cancel);use.focus();
     cancel.onclick=click=>{if(click.isTrusted&&!dispatching){attempt++;share.replaceChildren();preview.focus();}};
     use.onclick=async click=>{
      if(!click.isTrusted||use.disabled||dispatching||!known()||
         revision!==pending||selection!==attempt||input.value!==exactInput)return;
      if(reply.expiresAt<=Date.now()){
       use.disabled=true;status.textContent=t("Preview expired. Review it again.","مهلت پیش‌نمایش تمام شد؛ دوباره بازبینی کن.");return;
      }
      dispatching=true;use.disabled=true;cancel.disabled=true;input.disabled=true;refreshPreview();
      try{
       status.textContent=t("Waiting for the selected model…","در انتظار مدل انتخاب‌شده…");
       const result=await request("use",{model,toolId:record.id,ticket:reply.ticket,approved:true});
       if(typeof result?.used!=="boolean"||typeof result.summary!=="string"||bytes(result.summary)>maxOutput)throw new Error();
       if(!allowed()||revision!==pending)return;
       const outcome=el("h3",result.used?t("Model tool result","نتیجهٔ ابزار در مدل"):t("Tool not used","ابزار استفاده نشد"));
       const report=el("pre");report.textContent=result.summary;report.dir="auto";report.tabIndex=0;
       share.replaceChildren(outcome,target,report);
       status.textContent=result.used?t("Model used the approved output.","مدل از خروجی تأییدشده استفاده کرد."):t("No tool output was delivered to the model.","خروجی ابزار به مدل ارسال نشد.");
       report.focus();
      }catch{if(allowed())failure();}
      finally{
       dispatching=false;input.disabled=false;refreshPreview();
       // An uncertain response never enables reusing the same ticket.
      }
     };
    }catch{if(allowed()&&revision===pending&&selection===attempt)failure();}
    finally{previewPending=false;if(allowed()&&revision===pending)refreshPreview();}
   };
  }
  let busy=false;
  input.addEventListener("input",()=>{const oversized=bytes(input.value)>maxInput;run.disabled=busy||oversized; if(oversized)status.textContent=t("Input is over 16 KB.","ورودی بیشتر از 16 KB است.");});
  run.onclick=async event=>{
   if(!event.isTrusted||run.disabled||!known()||toolView!==record.id||bytes(input.value)>maxInput)return;
   const supplied=input.value,started=performance.now();busy=true;run.disabled=true;result.hidden=true;status.textContent=t("Running…","در حال اجرا…");
   try{
    const reply=await request("run",{toolId:record.id,input:supplied,approved:true});
    if(revision!==pending)return;
    if(typeof reply?.output!=="string"||bytes(reply.output)>maxOutput)throw new Error();
    result.textContent=reply.output;result.hidden=false;
    const milliseconds=Math.round(performance.now()-started);
    status.textContent=t("Completed in "+milliseconds+" ms · Includes app overhead, no model request.","انجام شد در "+milliseconds+" ms · همراه با زمان برنامه و بدون درخواست مدل.");
   }catch{if(revision===pending)failure();}
   finally{busy=false;if(allowed()&&revision===pending)run.disabled=bytes(input.value)>maxInput;}
  };
 }
 async function refresh(){
  const reply=await request("list");
  list.replaceChildren(el("h3",t("Saved in this project","ذخیره‌شده در این پروژه")));
  const entries=Array.isArray(reply?.tools)?reply.tools.slice(0,30).filter(row=>savedId(row?.id)&&proposal(row)):[];
  if(!entries.length)list.append(el("p",t("No tools yet.","هنوز ابزاری ذخیره نشده."),"muted"));
  for(const record of entries){
   const pick=button(record.name);pick.onclick=event=>{if(event.isTrusted&&known())showTool(record);};list.append(pick);
  }
 }
 propose.onclick=async event=>{
  if(!event.isTrusted||!known()||propose.disabled)return;
  const exact=briefBox.value.trim();if(!exact||exact.length>1000)return;
  const pending=++revision;active=true;update();stage.replaceChildren();status.textContent=t("Waiting for the proposal…","در انتظار پیشنهاد مدل…");
  try{
   const {review}=await request("propose",{model,brief:exact,approved:true});
   const draft=proposal(review?.draft);
   if(revision!==pending)return;
   if(!draft||!reviewId(review.id)||!Number.isFinite(review.expiresAt)||review.expiresAt<=Date.now())throw new Error();
   const save=button(t("Save to this project","ذخیره در همین پروژه"));
   stage.replaceChildren(describe(draft),save);
   status.textContent=t("Review the exact operation before saving.","عملیات دقیق را پیش از ذخیره بررسی کن.");
   save.onclick=async click=>{
    if(!click.isTrusted||save.disabled||!known()||revision!==pending)return;
    if(review.expiresAt<=Date.now()){save.disabled=true;status.textContent=t("Proposal expired.","مهلت پیشنهاد تمام شد.");return;}
    save.disabled=true;
    try{
     const reply=await request("save",{reviewId:review.id,approved:true});
     if(revision!==pending)return;
     if(!savedId(reply?.tool?.id)||!proposal(reply.tool))throw new Error();
     showTool(reply.tool);status.textContent=t("Saved in this project.","در همین پروژه ذخیره شد.");
     await refresh();
    }catch{failure();}
   };
  }catch{failure();}finally{active=false;update();}
 };
 const opener=document.activeElement;
 close.onclick=()=>dialog.close();
 dialog.addEventListener("close",()=>{alive=false;revision++;dialog.remove();if(opener?.isConnected)opener.focus();},{once:true});
 briefBox.addEventListener("input",update);update();document.body.append(dialog);dialog.showModal();briefBox.focus();
 if(!brief)void refresh().catch(failure);
 return true;
}