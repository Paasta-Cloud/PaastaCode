const idPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const reviewID=/^edit_[a-f0-9]{32}$/;
const hash=/^[a-f0-9]{64}$/;
function sourcePath(path){
 return path.length<=260&&/^[\p{L}\p{N}_. /-]+$/u.test(path)&&path.split("/").every(p=>
   /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(p)&&!/[. ]$/.test(p)&&
   !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)&&
   !/(?:^|[_. -])(?:secrets?|credentials?|tokens?|passwords?|private[-_]?key)(?:[_. -]|$)/i.test(p));
}
export function parseOpenCodeV2EditTargets(value){
 if(typeof value!=="string"||value.length>1500)return null;
 const rows=value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean), seen=new Set(), files=[];
 if(rows.length<2||rows.length>4)return null;
 for(const row of rows){
   const match=/^([^:]+):([1-9]\d{0,6})$/.exec(row);
   if(!match)return null;
   const path=match[1].trim(),key=path.normalize("NFC").toLowerCase(),line=Number(match[2]);
   if(!sourcePath(path)||seen.has(key))return null;
   seen.add(key);files.push({path,line});
 }
 return files;
}
function exactReview(review,id,files){
 if(!review||!reviewID.test(review.reviewId??"")||!hash.test(review.patchHash??"")||
    review.sessionID!==id||!Number.isSafeInteger(review.expires)||review.expires<=Date.now()||
    !Array.isArray(review.edits)||review.edits.length!==files.length)return null;
 const edits=[];
 for(const file of files){
   const rows=review.edits.filter(edit=>edit?.path===file.path);
   const item=rows[0];
   if(rows.length!==1||typeof item.before!=="string"||typeof item.after!=="string"||
      item.before.length>24576||item.after.length>24576||item.before===item.after)return null;
   edits.push({path:file.path,line:file.line,before:item.before,after:item.after});
 }
 return {id:review.reviewId,hash:review.patchHash,expires:review.expires,edits};
}

export function openOpenCodeV2EditTeamReview({brief,model,api,isCurrent,ensureSession,language="fa",defaultParallel=true,allowParallel=true,allowWallet=false}={}){
 if(typeof brief!=="string"||!brief.trim()||brief.length>2500||
    typeof model!=="string"||!model||[api,isCurrent,ensureSession].some(fn=>typeof fn!=="function"))return null;
 const prior=document.getElementById("v2-edit-team-review");
 if(prior?.open)return null;
 prior?.remove();
 const t=(fa,en)=>language==="en"?en:fa;
 const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const button=(id,text)=>{const b=el("button",text);b.id=id;b.type="button";b.className="button secondary";return b;};
 const dialog=el("dialog");dialog.id="v2-edit-team-review";dialog.className="chat-surface";
 dialog.style.cssText="max-inline-size:min(46rem,94vw);max-block-size:85vh;overflow:auto";
 const heading=el("h3",t("بازبینی ویرایش تیمی","Review team edits"));
 const directions=el("p",t("۲ تا ۴ مسیر نسبی در همین پروژه وارد کنید؛ در پایان هر خط، شمارهٔ خط دقیق را بنویسید.",
  "Enter 2 to 4 relative paths in this project, one per row, each with its exact line number."));
 const requested=el("p",brief);requested.style.overflowWrap="anywhere";
 const modelLabel=el("p");modelLabel.append(t("مدل: ","Model: "),el("bdi",model));
 const paths=el("textarea");paths.id="v2-edit-team-files";paths.placeholder="src/app.js:12\nsrc/view.js:8";paths.dir="ltr";paths.rows=4;paths.maxLength=1500;
 paths.setAttribute("aria-label",t("مسیر نسبی و شمارهٔ خط","Relative paths and line numbers"));
 const scheduling=el("select");scheduling.id="v2-edit-team-scheduling";
 const parallel=el("option",t("موازی (تا دو نویسنده)","Parallel (up to two writers)"));parallel.value="parallel";
 const sequential=el("option",t("ترتیبی (یک نویسنده در هر نوبت)","Sequential (one writer at a time)"));sequential.value="sequential";
 scheduling.append(parallel,sequential);parallel.disabled=!allowParallel;scheduling.value=defaultParallel&&allowParallel?"parallel":"sequential";
 if(!allowParallel){scheduling.disabled=true;scheduling.title=t("در اشتراک فقط یک درخواست هم‌زمان فعال است.","On the subscription, only one request can be active at a time.");}
 const schedulingLabel=el("label",t("نحوه اجرا","Scheduling"));schedulingLabel.append(scheduling);
 const funding=el("select");funding.id="v2-edit-team-funding";
 const regular=el("option",t("روش پرداخت حساب","Current account billing"));regular.value="account";
 const wallet=el("option",t("کیف پول فقط برای این اجرا","Wallet for this run only"));wallet.value="wallet";
 funding.append(regular,wallet);
 const fundsLabel=el("label",t("هزینهٔ این اجرا","Funding for this run"));fundsLabel.append(funding);fundsLabel.hidden=!allowWallet;
 const walletOptions=el("section");walletOptions.hidden=true;
 const keyLabel=el("label",t("کلید API عادی با سقف جداگانه (نه کلید اشتراک)","Separate capped API key (not a subscription key)"));
 const walletKey=el("input");walletKey.id="v2-edit-team-wallet-key";walletKey.type="password";walletKey.autocomplete="off";
 walletKey.spellcheck=false;walletKey.maxLength=512;walletKey.setAttribute("autocapitalize","off");
 keyLabel.append(walletKey);
 const keysLink=el("a",t("ساخت کلید در پاستا","Create a key in Paasta"));keysLink.href="https://console.paasta.cloud/ai/keys";keysLink.target="_blank";keysLink.rel="noopener noreferrer";
 const estimate=button("v2-edit-team-wallet-quote",t("بررسی سقف هزینه","Check cost ceiling"));
 const quoted=el("p");quoted.id="v2-edit-team-wallet-ceiling";quoted.setAttribute("aria-live","polite");
 walletOptions.append(keyLabel,el("p",t("در پنل پاستا برای این کلید سقف روزانه یا ماهانه بگذار. این تغییر فقط برای همین اجراست و سقف برآوردی، حد قطعی برداشت نیست.","Set daily or monthly caps for this key in Paasta. This choice applies only to this run; the estimate is not a hard spending cap.")),keysLink,estimate,quoted);
 const disclosure=el("p");disclosure.id="v2-edit-team-count";
 const confirm=el("input");confirm.type="checkbox";confirm.id="v2-edit-team-consent";
 const consent=el("label");
 const consentText=el("span");consent.append(confirm,consentText);
 const propose=button("v2-edit-team-propose",t("گرفتن پیش‌نمایش","Get a preview"));
 const apply=button("v2-edit-team-apply",t("اعمال دقیق تغییرات بازبینی‌شده","Apply exactly these reviewed changes"));
 const close=button("v2-edit-team-close",t("بستن","Close"));
 const status=el("p");status.setAttribute("role","status");
 const report=el("div");report.id="v2-edit-team-preview";report.hidden=true;
 const buttons=el("div");buttons.className="pc-chat-actions";buttons.append(close,propose,apply);
 dialog.append(heading,directions,requested,modelLabel,paths,fundsLabel,walletOptions,schedulingLabel,disclosure,consent,status,report,buttons);
 apply.disabled=true;apply.hidden=true;
 let phase="initial",review=null,activeID=null,quote=null,quoteRevision=0,quoteTimer=null,lastFunding="account";
 const opsCurrent=()=>dialog.open&&isCurrent()===true;
 const stale=()=>new Error(t("گفتگو، مدل یا پیش‌نمایش عوض شده است؛ دوباره از ابتدا بازبینی کنید.",
  "The chat, model, or review changed. Start a fresh review."));
 const useWallet=()=>allowWallet&&funding.value==="wallet";
 const pendingQuote=()=>quote&&quote.expiresAt>Date.now();
 const money=value=>new Intl.NumberFormat(language==="en"?"en-US":"fa-IR-u-nu-latn").format(value);
 const fundingName=kind=>kind==="wallet"?t("کیف پول این اجرا","One-run wallet"):t("پرداخت حساب","Account billing");
 const lock=busy=>{
   close.disabled=busy;paths.disabled=funding.disabled=confirm.disabled=walletKey.disabled=estimate.disabled=busy||phase==="reviewed"||phase==="done";
   scheduling.disabled=paths.disabled||useWallet()||!allowParallel;
 };
 const refresh=()=>{
   const files=parseOpenCodeV2EditTargets(paths.value);
   consentText.textContent=useWallet()?t("با ارسال این درخواست‌ها از کیف پول همین اجرا موافقم. هنوز هیچ فایلی تغییر نمی‌کند.","I approve these requests from the one-run wallet. This step does not change files."):
     t("با هزینهٔ این درخواست‌ها طبق تعرفهٔ حساب موافقم. هنوز هیچ فایلی تغییر نمی‌کند.","I approve these requests at my account rate. This step does not change files.");
   disclosure.textContent=files?t("حداکثر "+(files.length+1)+" درخواست مدل؛ یک برنامه‌ریز، سپس "+(scheduling.value==="parallel"?"تا دو بررسی همزمان.":"هر بار یک بررسی."),
      "At most "+(files.length+1)+" model requests: one planner, then "+(scheduling.value==="parallel"?"up to two file reviews at a time.":"one file review at a time.")):
      t("شمارهٔ خط دقیق دو تا چهار فایل را وارد کن.","Enter an exact line in two to four files.");
   propose.disabled=phase!=="initial"||!confirm.checked||!files||useWallet()&&!pendingQuote();
   estimate.disabled=phase!=="initial"||!walletKey.value.trim();
 };
 const dropQuote=()=>{
   quoteRevision++;quote=null;clearTimeout(quoteTimer);quoteTimer=null;
   quoted.textContent="";
 };
 const clear=()=>{confirm.checked=false;refresh();};
 paths.addEventListener("input",clear);scheduling.addEventListener("change",clear);confirm.addEventListener("change",refresh);
 walletKey.addEventListener("input",()=>{dropQuote();clear();});
 funding.addEventListener("change",()=>{
   walletKey.value="";dropQuote();walletOptions.hidden=!useWallet();
   parallel.disabled=!(allowParallel||useWallet());scheduling.value=parallel.disabled?"sequential":defaultParallel||useWallet()?"parallel":"sequential";
   scheduling.title=parallel.disabled?t("در اشتراک، تنها یک درخواست در لحظه اجرا می‌شود.","On the subscription, only one request can be active at a time."):"";
   lock(false);clear();
 });
 estimate.onclick=async e=>{
   if(!e.isTrusted||!useWallet()||phase!=="initial"||!opsCurrent()||!walletKey.value.trim())return;
   dropQuote();const rev=quoteRevision;
   const payload={model,walletKey:walletKey.value.trim()};
   walletKey.value="";clear();quoted.textContent=t("در حال بررسی سقف هزینه…","Checking the cost ceiling…");
   try{
     const result=await api("v2/edit/wallet/quote","POST",payload);
     if(!opsCurrent()||rev!==quoteRevision||!useWallet())return;
     if(typeof result?.ticket!=="string"||!/^[a-f0-9]{48}$/.test(result.ticket)||result.model!==model||
        !Number.isSafeInteger(result.estimatedCeilingToman)||result.estimatedCeilingToman<0||
        !Number.isSafeInteger(result.expiresAt)||result.expiresAt<=Date.now())throw stale();
     quote={ticket:result.ticket,ceiling:result.estimatedCeilingToman,expiresAt:result.expiresAt};
     quoted.textContent=t("سقف برآوردی این اجرا: ","Estimated ceiling for this run: ")+money(quote.ceiling)+t(" تومان. هزینهٔ قطعی نیست."," toman. This is not a final charge.");
     quoteTimer=setTimeout(()=>{dropQuote();clear();quoted.textContent=t("بررسی سقف منقضی شد؛ دوباره بررسی کن.","The quote expired. Check the ceiling again.");},Math.min(2**31-1,quote.expiresAt-Date.now()));
   }catch{if(opsCurrent()&&rev===quoteRevision)quoted.textContent=t("بررسی سقف مقدور نبود. کلید و دسترسی مدل را بررسی کن.","Could not verify the ceiling. Check the key and model access.");}
   finally{clear();}
 };
 refresh();
 close.onclick=()=>dialog.close();
 dialog.addEventListener("cancel",e=>{if(phase==="proposing"||phase==="applying")e.preventDefault();});
 dialog.addEventListener("close",()=>{review=null;walletKey.value="";dropQuote();dialog.remove();},{once:true});
 propose.onclick=async e=>{
   if(!e.isTrusted||phase!=="initial"||!confirm.checked)return;
   const files=parseOpenCodeV2EditTargets(paths.value),walletRun=useWallet(),useParallel=walletRun||allowParallel&&scheduling.value==="parallel";
   if(!files||walletRun&&!pendingQuote())return;
   if(!opsCurrent()){status.textContent=stale().message;return;}
   const approvedQuote=walletRun?quote:null;lastFunding=walletRun?"wallet":"account";
   walletKey.value="";dropQuote();
   phase="proposing";confirm.checked=false;refresh();lock(true);
   status.textContent=t("در حال آماده‌سازی پیش‌نمایش؛ هنوز هیچ فایلی تغییر نکرده است.","Preparing the preview; no file has changed.");
   try{
     const id=await ensureSession();
     if(!idPattern.test(id??"")||!opsCurrent())throw stale();
     const result=await api("v2/edit/batch/propose","POST",{id,model,brief:brief.trim(),files,confirmed:true,approvedCount:files.length+1,parallel:useParallel,...(approvedQuote?{walletTicket:approvedQuote.ticket}:{})});
     if(!opsCurrent())throw stale();
     const exact=exactReview(result?.review,id,files);
     if(!exact)throw new Error(t("پیش‌نمایش کامل و مطابق فایل‌های انتخابی نیست؛ چیزی اعمال نشد.",
       "The preview did not match all selected files. Nothing was applied."));
     activeID=id;review=exact;phase="reviewed";report.hidden=false;
     if(approvedQuote)report.append(el("p",fundingName(lastFunding)+" · "+money(approvedQuote.ceiling)+t(" تومان سقف برآوردی."," toman estimated ceiling.")));
     for(const change of exact.edits){
       const item=el("section");
       const title=el("h4",change.path+":"+change.line);title.dir="ltr";
       const before=el("pre",change.before),after=el("pre",change.after);before.dir=after.dir="auto";
       item.append(title,el("p",t("پیش از تغییر","Before")),before,el("p",t("پس از تغییر","After")),after);report.append(item);
     }
     status.textContent=t("پیش‌نمایش آماده است. برای تغییر فایل‌ها دوباره تأیید کنید.","Preview ready. Confirm separately to change the files.");
     apply.hidden=false;apply.disabled=false;
   }catch(error){status.textContent=walletRun?t("پیش‌نمایش کیف پول انجام نشد. برای تلاش دوباره، سقف را مجدداً بررسی کن.","The wallet run failed. Check a fresh quote before trying again."):error?.message||t("پیش‌نمایش ناموفق بود.","The preview failed.");if(useParallel&&!walletRun)status.textContent+=t(" اگر اشتراک درخواست هم‌زمان را نپذیرفت، حالت ترتیبی را انتخاب و دوباره تأیید کن. هیچ فایلی اعمال نشده است."," If your plan rejects concurrent requests, select sequential and confirm again. No files were applied.");phase="initial";}
   finally{lock(false);refresh();}
 };
 apply.onclick=async e=>{
   if(!e.isTrusted||phase!=="reviewed"||!review)return;
   const exact=review;review=null;apply.disabled=true;phase="applying";lock(true);
   try{
     if(!opsCurrent()||exact.expires<=Date.now())throw stale();
     const result=await api("v2/edit/batch/apply","POST",{sessionID:activeID,reviewId:exact.id,patchHash:exact.hash,consent:"approve-exact-edit-once"});
     if(!opsCurrent())throw stale();
     const rows=Array.isArray(result?.files)?result.files.slice(0,4):[];
     const files=rows.flatMap(row=>exact.edits.some(item=>item.path===row?.path)&&typeof row.state==="string"?[row.path+": "+row.state.slice(0,80)]:[]);
     status.textContent=[result?.ok===true?t("تغییرات بازبینی‌شده اعمال شدند.","Reviewed changes applied."):
       t("همهٔ تغییرات اعمال نشدند؛ وضعیت هر فایل را بررسی کنید.","Not all changes were applied. Check each file."),...files].join("\n");
   }catch(error){status.textContent=error?.message||t("اعمال تغییرات کامل نشد.","Applying the changes did not complete.");}
   finally{phase="done";lock(false);refresh();}
 };
 document.body.append(dialog);dialog.showModal();close.focus();
 return dialog;
}
