import {labelDialog,icon} from "./components.js";
import {paintServiceStatus} from "./service-panels.js";
const $=id=>document.getElementById(id);
const money=value=>Number(value).toLocaleString("fa-IR-u-nu-latn",{maximumFractionDigits:4})+" تومان";
const states={review:"در انتظار بررسی",deploying:"در حال انتشار",ready:"آماده",complete:"انجام شد",failed:"ناموفق",rejected:"لغو شد",expired:"پیش‌نمایش منقضی شد"};
const signals={review:"waiting",deploying:"running",ready:"done",complete:"done",failed:"failed",rejected:"cancelled",expired:"cancelled"};
function paintStatus(node,job,includeError=false){
  node.classList.add("f-status-line");
  const text=(states[job.status]||job.status)+(includeError&&job.error?" · "+job.error:"");
  paintServiceStatus(node,text,signals[job.status]||"pending");
}
export function deploymentUI({api,run,notice,getState}){
  let connected=false,polling=false,jobs=[],current,loginTimer,choices,renderedJobs;
  const number=value=>Number.isFinite(value)?value.toLocaleString("fa-IR-u-nu-latn"):"";
  const price=value=>value!==null&&value!==""&&Number.isFinite(Number(value))?money(value):"";
  const date=value=>value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString("fa-IR-u-nu-latn"):"";
  const details=(id,title,container,anchor)=>{
    const section=document.createElement("section");section.className="deployment-facts";section.id=id;
    const heading=document.createElement("h3");heading.textContent=title;
    const facts=document.createElement("dl");section.append(heading,facts);
    if(anchor)container.insertBefore(section,anchor);else container.append(section);
    return facts;
  };
  const form=$("deploy-form"),reviewBox=$("deploy-review");
  const selection=details("deploy-selection-details","برآورد انتخاب فعلی",form,$("deploy-preview"));
  const build=details("deploy-build-details","جزئیات انتشار",reviewBox,$("deploy-result"));
  const next=document.createElement("p");next.className="deployment-next";next.setAttribute("role","status");$("deploy-result").after(next);
  const empty=document.createElement("p");empty.className="muted";empty.textContent="هنوز درخواست انتشاری برای این نشست ثبت نشده."; $("deploy-jobs").before(empty);
  const history=document.createElement("header"),historyTitle=document.createElement("h3"),historyCount=document.createElement("small");
  history.className="pc-deploy-history";historyTitle.textContent="سوابق انتشار";history.append(historyTitle,historyCount);
  empty.before(history);$("deploy-jobs").setAttribute("aria-label",historyTitle.textContent);
  function paint(list,rows){
    list.replaceChildren();
    for(const [label,value] of rows){
      if(value===undefined||value===null||value==="")continue;
      const key=document.createElement("dt"),item=document.createElement("dd");key.textContent=label;item.textContent=value;item.dir="auto";
      list.append(key,item);
    }
  }
  function selected(){
    const plan=choices?.plans?.find(item=>item.id===$("deploy-plan").value);
    const region=choices?.clusters?.find(item=>item.id===$("deploy-region").value);
    const monthly=$("deploy-billing").value==="monthly";
    paint(selection,[["نام پروژه",$("deploy-name").value],["پلن",plan?.name],["ناحیه",region?.name],
      ["هزینهٔ پلن",plan?price(monthly?plan.monthly_price_toman:plan.hourly_price_toman):""],
      ["دورهٔ پرداخت",monthly?"ماهانه":"ساعتی"],["مرحلهٔ بعد","پیش‌نمایش، قبل از هر انتشار یا هزینه"]]);
  }
  form.addEventListener("input",selected);
  form.addEventListener("change",selected);
  labelDialog($("deployment-dialog"));
  const mountDeploymentChoices=()=>void import("./farsify-billing-select.js").then(({mountBillingSelect})=>Promise.all(["deploy-plan","deploy-region","deploy-billing"].map(id=>mountBillingSelect($(id))))).catch(()=>{});
  const hideReview=()=>{$("deploy-review").hidden=true;current=null;};
  async function context(){
    const result=await api("deployment/context");choices=result;
    for(const [id,items] of [["deploy-plan",result.plans],["deploy-region",result.clusters]])$(id).replaceChildren(...items.map(item=>{
      const option=document.createElement("option");option.value=item.id;option.textContent=item.name+(id==="deploy-plan"?" · "+money(item.monthly_price_toman)+" در ماه":"");return option;
    }));
    $("deploy-name").value=getState().workspace?.toLowerCase().replace(/[^a-z0-9-]/g,"-").slice(0,63)||"";selected();
  }
  function review(job){
    current=job;$("deploy-review").hidden=false;$("deploy-form").hidden=true;
    for(const row of $("deploy-jobs").children)row.setAttribute("aria-current",String(row.dataset.job===job.id));
    $("deploy-target").textContent=job.project;
    $("deploy-summary").textContent=(job.name==="paasta.restart_project"?"راه‌اندازی دوبارهٔ سرویس":job.name==="paasta.redeploy_git"?"انتشار از مخزن متصل به پاستا":"انتشار سورس همین فضای کاری")+" · "+job.region.name+" · "+job.plan.name;
    $("deploy-cost").textContent=(job.billing==="monthly"?"تعرفهٔ ماهانهٔ پلن: "+money(job.plan.monthly_price_toman):"تعرفهٔ ساعتی پلن: "+money(job.plan.hourly_price_toman))+"؛ مبلغ نهایی به نوع عملیات و مصرف بستگی دارد.";
    $("deploy-files").textContent=job.source?(job.source.files.length.toLocaleString("fa-IR-u-nu-latn")+" فایل · "+Number(job.source.bytes).toLocaleString("fa-IR-u-nu-latn")+" بایت\n"+job.source.files.map(file=>file.path).join("\n")):"سورس محلی فرستاده نمی‌شود.";
    paintStatus($("deploy-result"),job,true);
    paint(build,[["پروژه",job.project],["ناحیه",job.region?.name],["پلن",job.plan?.name],["زمان درخواست",date(job.createdAt)],
      ["مهلت تأیید",job.status==="review"?date(job.expires):""],["فایل‌های منبع",number(job.source?.files?.length)],
      ["حجم بسته",Number.isFinite(job.source?.bytes)?number(job.source.bytes)+" بایت":""],
      ["شناسهٔ انتشار",job.deployId],["وضعیت ساخت در پاستا",job.result?.status]]);
    next.textContent=({
      review:"فهرست فایل‌ها، ناحیه و هزینه را بررسی کن. فقط پس از تأیید، انتشار شروع می‌شود.",
      deploying:"ساخت یا استقرار در جریان است. این صفحه وضعیت به‌روز را نشان می‌دهد.",
      ready:"سرویس آماده است. اگر دامنه اعلام شده، از لینک زیر بازش کن.",
      complete:"درخواست انجام شده است. جزئیات سرویس را در پاستاکلود بررسی کن.",
      failed:"انتشار انجام نشد. گزارش ساخت را بررسی کن و پس از رفع خطا دوباره پیش‌نمایش بگیر.",
      rejected:"درخواست رد شد؛ چیزی منتشر نشده است.",
      expired:"مهلت تأیید گذشت. پیش‌نمایش تازه بگیر."
    })[job.status]||"";
    $("deploy-logs").textContent=job.result?.logs||"هنوز گزارشی دریافت نشده است.";
    const link=$("deploy-url");link.hidden=true;link.removeAttribute("href");
    if(job.status==="ready"&&job.result?.domain)try{const url=new URL(job.result.domain.startsWith("https://")?job.result.domain:"https://"+job.result.domain);if(url.protocol==="https:"&&!url.username&&!url.password){link.href=url.href;link.textContent=url.hostname;link.hidden=false;}}catch{}
    $("deploy-confirm").disabled=job.status!=="review";$("deploy-reject").disabled=job.status!=="review";
  }
  function renderJobs(){
    empty.hidden=jobs.length>0;historyCount.textContent=number(jobs.length)+" درخواست";
    const pending=jobs.filter(job=>job.status==="review").length;
    const signature=JSON.stringify(jobs.map(job=>[job.id,job.project,job.status,job.createdAt,job.plan?.name,job.region?.name]));
    if(signature===renderedJobs){if(current){const job=jobs.find(job=>job.id===current.id);if(job)review(job);}return;}
    renderedJobs=signature;
    const focused=$("deploy-jobs").contains(document.activeElement)?document.activeElement?.dataset.job:null;
    $("deploy-jobs").replaceChildren();
    $("deploy-open").replaceChildren(icon("deploy"),document.createTextNode("انتشار روی پاستا"+(pending?" · "+pending.toLocaleString("fa-IR-u-nu-latn")+" درخواست":"")));
    for(const job of jobs.slice().reverse()){
      const button=document.createElement("button");button.type="button";button.className="deploy-job";button.dataset.job=job.id;
      button.setAttribute("aria-current",String(current?.id===job.id));
      const title=document.createElement("bdi");title.dir="ltr";title.textContent=job.project;
      const status=document.createElement("span");paintStatus(status,job);button.append(title,status);
      const meta=document.createElement("small");meta.textContent=[job.plan?.name,job.region?.name,date(job.createdAt)].filter(Boolean).join(" · ");button.append(meta);
      button.onclick=()=>{const latest=jobs.find(item=>item.id===button.dataset.job);if(!latest)return;review(latest);$("deployment-dialog").showModal();};$("deploy-jobs").append(button);
    }
    if(current){const job=jobs.find(job=>job.id===current.id);if(job)review(job);}
    if(focused)[...$("deploy-jobs").children].find(row=>row.dataset.job===focused)?.focus({preventScroll:true});
  }
  async function refresh(){
    if(!getState().connected||polling)return;polling=true;
    try{
      const result=await api("deployment/state");connected=result.connected;jobs=result.jobs;
      $("deploy-access").hidden=connected;$("deploy-form").hidden=!connected||!!current;$("deploy-disconnect").hidden=!connected;
      for(const job of jobs.filter(job=>job.status==="deploying")){
        const updated=await api("deployment/job?id="+encodeURIComponent(job.id));jobs=jobs.map(job=>job.id===updated.id?updated:job);
        if(current?.id===updated.id)paintStatus($("deploy-result"),updated,true);
      }
      renderJobs();
    }catch(error){if(!error.stale&&$("deployment-dialog").open)notice(error.message,true);}finally{polling=false;}
  }
  $("deploy-open").onclick=()=>run($("deploy-open"),async()=>{hideReview();await refresh();if(connected)await context();$("deployment-dialog").showModal();mountDeploymentChoices();});
  document.addEventListener("paastacode:deployment-review",event=>{
    const id=event.detail?.id;
    if(!getState().connected||typeof id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return;
    event.preventDefault();
    void run($("deploy-open"),async()=>{
      const job=await api("deployment/job?id="+encodeURIComponent(id));
      if(job?.id!==id)throw Error("درخواست پیدا نشد.");
      review(job);
      if(!$("deployment-dialog").open)$("deployment-dialog").showModal();
      mountDeploymentChoices();
    });
  });
  $("deploy-close").onclick=()=>$("deployment-dialog").close();
  $("deploy-connect").onclick=()=>run($("deploy-connect"),async()=>{
    const result=await api("deployment/login","POST");$("deploy-device").hidden=false;$("deploy-code").textContent=result.code;$("deploy-link").href=result.url;
    clearInterval(loginTimer);loginTimer=setInterval(async()=>{
      try{const result=await api("deployment/login/poll","POST");if(!result.pending){clearInterval(loginTimer);$("deploy-device").hidden=true;await refresh();await context();notice("اتصال انتشار و MCP پاستا تأیید شد.");}}
      catch(error){clearInterval(loginTimer);notice(error.message,true);}
    },3500);
  });
  $("deploy-form").onsubmit=event=>{event.preventDefault();run($("deploy-preview"),async()=>{
    const job=await api("deployment/request","POST",{name:"paasta.deploy_source",arguments:{name:$("deploy-name").value,plan:$("deploy-plan").value,region:$("deploy-region").value,billing:$("deploy-billing").value}});review(job);await refresh();
  });};
  $("deploy-confirm").onclick=()=>run($("deploy-confirm"),async()=>{const job=await api("deployment/approve","POST",{id:current.id});review(job);await refresh();}).finally(()=>{$("deploy-confirm").disabled=current?.status!=="review";});
  $("deploy-reject").onclick=()=>run($("deploy-reject"),async()=>{await api("deployment/reject","POST",{id:current.id});hideReview();await refresh();}).finally(()=>{$("deploy-reject").disabled=current?.status!=="review";});
  $("deploy-disconnect").onclick=()=>run($("deploy-disconnect"),async()=>{await api("deployment/disconnect","POST");hideReview();await refresh();});
  setInterval(refresh,3500);
  return {updateBase(state){$("deploy-open").disabled=!state.connected;if(!state.connected){clearInterval(loginTimer);jobs=[];current=null;$("deployment-dialog").close();$("deploy-device").hidden=true;$("deploy-link").removeAttribute("href");$("deploy-code").textContent="";renderJobs();}else void refresh();}};
}
