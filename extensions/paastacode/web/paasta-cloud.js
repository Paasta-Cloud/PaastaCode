const copy={
 title:["پاستاکلود","Paasta Cloud"],tag:["مدیریت سرویس ابری","Cloud services"],
 intro:["وضعیت پروژه‌ها و سرویس‌های حساب انتشار را یک‌جا ببینید.","See projects and services for your deployment account."],
 projects:["پروژه‌ها","Projects"],data:["داده و ذخیره‌سازی","Data and storage"],network:["دامنه و شبکه","Domains and network"],guides:["راهنماها","Guides"],deploy:["انتشار پروژه","Deploy project"],account:["اشتراک و مصرف","Billing and usage"],
 hosted:["فضاهای کار ابری","Cloud workspaces"],history:["سوابق انتشار","Deployment history"],reload:["تازه‌سازی","Refresh"],close:["بستن","Close"],back:["بازگشت","Back"],loading:["در حال دریافت فهرست…","Loading inventory…"],
 unavailable:["دریافت اطلاعات ممکن نشد.","Could not load inventory."],disconnected:["ابتدا حساب انتشار را متصل کنید.","Connect a deployment account first."],
 empty:["موردی پیدا نشد.","No items found."],guide:["راهنمای رسمی","Official guide"],guideOnly:["فقط راهنما؛ در پاستاکد متصل نیست","Guide only; not connected in PaastaCode"],
 forbidden:["مجوز مشاهدهٔ این بخش را ندارید.","You do not have permission to view this section."],truncated:["بخشی از فهرست نمایش داده می‌شود.","Showing part of this inventory."],connected:["حساب متصل","Account connected"],readonly:["فقط مشاهده","Read only"]
};
const extraGuides=[
 ["ai-api","هوش مصنوعی و استودیو","AI services and Studio"],["ai-api/audio","صدا و موسیقی","Audio and music"],
 ["ai-api/embeddings","Embedding و RAG","Embeddings and RAG"],["git-deployments","انتشار از Git","Git deployments"],
 ["environments","محیط آزمایشی","Preview environments"],["processes","Worker و زمان‌بندی","Workers and scheduled jobs"],
 ["observe","پایش و لاگ اجرا","Monitoring and runtime logs"],["templates","قالب‌های آماده","App templates"],
 ["notifications","اعلان‌ها","Notifications"],["team","تیم میزبانی","Hosting team"],["support","پشتیبانی","Support"]
];
const guides=[
 ["storage","ذخیره‌سازی و آبجکت‌استوریج","Storage and object storage"],
 ["databases","پایگاه دادهٔ مدیریت‌شده","Managed databases"],
 ["managed-sql-server","SQL Server مدیریت‌شده","Managed SQL Server"],
 ["backups","بکاپ و بازیابی","Backups and recovery"],
 ["domain-registration","دامنه و ثبت","Domains and registration"],
 ["cdn","CDN و DNS","CDN and DNS"],
 ["email","ایمیل و SMTP","Email and SMTP"],
 ["managed-wordpress-workspace","وردپرس مدیریت‌شده","Managed WordPress"]
];
export function mountPaastaCloud({api,icon,uiText=identity,openDeployment,openAccount,openReview,isAccountConnected=()=>true,getScope=()=>null}){
 const english=()=>document.documentElement.lang?.toLowerCase().startsWith("en");
 const tr=(fa,en)=>english()?en:uiText(fa);
 const t=key=>tr(...copy[key]);
 const node=(tag,cls="",label)=>{const el=document.createElement(tag);el.className=cls;if(label!=null)el.textContent=label;return el;};
 const safe=x=>typeof x==="string"?x.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,"").slice(0,120):"";
 const action=(iconName,label,fn)=>{const b=node("button","pc-cloud-action");b.type="button";if(iconName&&icon)b.append(icon(iconName));b.append(node("span","",label));b.onclick=fn;return b;};
 const dialog=node("dialog","pc-paasta-cloud");dialog.id="paasta-cloud-page";dialog.setAttribute("aria-label",t("title"));dialog.dir=english()?"ltr":"rtl";
 const head=node("header","pc-cloud-head"),heading=node("div","pc-cloud-heading");
 heading.append(node("small","",t("tag")),node("h2","",t("title")),node("p","",t("intro")));
 const closer=action("back",t("back"),()=>dialog.close());closer.classList.add("pc-cloud-close");closer.setAttribute("aria-label",t("back"));
 head.append(heading,closer);dialog.append(head);
 const tools=node("div","pc-cloud-actions"), status=node("p","pc-cloud-status");
 status.setAttribute("role","status");
 const dispatch=fn=>{if(typeof fn==="function")fn();};
 const deploy=action("deploy",t("deploy"),()=>dispatch(openDeployment));
 const refresh=action("update",t("reload"),()=>void load());
 const connection=node("section","pc-cloud-connection");
 const renewAccess=action("cloud","",()=>void startConnection(true));renewAccess.hidden=true;
 tools.append(status,refresh,renewAccess);dialog.append(tools,connection);
 const nav=node("nav","pc-cloud-tabs"),subnav=node("nav","pc-cloud-services");
 const primaryTabs=[["projects","folder"],["data","code"],["network","cloud"],["guides","book"]]
   .map(([key,glyph])=>[key,action(glyph,t(key),()=>show(key))]);
 nav.setAttribute("aria-label",t("title"));nav.append(...primaryTabs.map(([,button])=>button));
 dialog.append(nav,subnav);
 const body=node("div","pc-cloud-content");dialog.append(body);
 const pageHost=document.querySelector(".workspace > main");
 const registered=typeof window.paastaSidebarPage==="function"&&!!pageHost;
 if(registered)window.paastaSidebarPage(dialog,"paasta-cloud-open");
 else if(pageHost){dialog.classList.add("sidebar-page");pageHost.append(dialog);}
 else document.body.append(dialog);
 let tab="projects",data=null,loading=false,error=false,revision=0,previous=null,scope=getScope();
 const histories=new Map();
 let approval=null,authBusy=false,authFailed=false,authRevision=0,authTimer=0,renewing=false,renewalDenied=false;
 function cancelApproval(){
   authRevision++;clearTimeout(authTimer);approval=null;authBusy=false;authFailed=false;renewing=false;
 }
 function deviceLink(result){
   const url=new URL(result?.url);
   if(!["https://console.paasta.cloud","https://paasta.cloud"].includes(url.origin)||url.username||url.password||
      url.pathname!=="/cli/authorize"||url.hash||!/^[A-Z0-9-]{4,24}$/i.test(result?.code||""))
     throw Error("Invalid PaastaCloud authorization");
   return {url:url.href,code:result.code};
 }
 async function startConnection(renew=false){
   if(authBusy||approval||!isAccountConnected()||(renew&&(!data?.reauthorization?.available||renewalDenied)))return;
   const path=renew?"paasta-cloud/reauthorize":"deployment/login";
   const mark=++authRevision,owner=getScope();authBusy=true;authFailed=false;renewing=renew;render();
   const current=()=>dialog.open&&mark===authRevision&&owner===getScope();
   const fail=()=>{if(current()){approval=null;authBusy=false;authFailed=true;render();}};
   try{
     const result=await api(path,"POST",renew?{}:undefined);
     if(!current())return;
     approval=deviceLink(result);authBusy=false;render();
     const poll=async()=>{
       if(!current())return;
       try{
         const status=await api(path+"/poll","POST");
         if(!current())return;
         if(status?.pending===true){authTimer=setTimeout(poll,3500);return;}
         if(status?.pending!==false)throw Error("Invalid PaastaCloud verification");
         approval=null;renewing=false;if(renew&&status.renewed!==true)renewalDenied=true;await load();
       }catch{fail();}
     };
     authTimer=setTimeout(poll,3500);
   }catch{fail();}
 }
 function renderConnection(connected){
   connection.replaceChildren();
   connection.hidden=(connected&&!renewing)||loading||error;
   if(connection.hidden)return;
   const base=isAccountConnected();
   connection.append(node("strong","",renewing
     ?tr("تأیید دوبارهٔ دسترسی پاستاکلود","Reauthorize Paasta Cloud access")
     :tr("اتصال پاستاکلود","Connect Paasta Cloud")));
   if(!base){
     connection.append(node("p","",tr("ابتدا با حساب پاستای خود وارد پاستاکد شوید.","Sign in to PaastaCode with your Paasta account first.")));
     if(openAccount)connection.append(action("user",tr("ورود به پاستا","Sign in to Paasta"),()=>dispatch(openAccount)));
     return;
   }
   if(approval){
     connection.append(node("p","",tr("کد زیر را در مرورگر تأیید کنید. این صفحه بعد از تأیید خودکار به‌روز می‌شود.","Approve the code in your browser. This page refreshes after approval.")));
     const code=node("code","pc-cloud-device-code",approval.code);code.dir="ltr";
     const link=node("a","pc-cloud-action",tr("تأیید اتصال در پاستا ↗","Approve in Paasta ↗"));
     link.href=approval.url;link.target="_blank";link.rel="noopener noreferrer";
     connection.append(code,link,action(null,tr("لغو","Cancel"),()=>{
       const wasRenewing=renewing;cancelApproval();render();
       if(wasRenewing)void api("paasta-cloud/reauthorize/cancel","POST").catch(()=>{});
     }));
     return;
   }
   if(renewing){
     connection.append(node("p","",authFailed
       ?tr("تأیید دوباره انجام نشد. اتصال فعلی حفظ شده است.","Reauthorization did not finish. Your current connection is unchanged.")
       :tr("در حال آماده‌کردن تأیید در پاستا…","Preparing approval in Paasta…")));
     if(authFailed)connection.append(action(null,t("close"),()=>{cancelApproval();render();}));
     return;
   }
   connection.append(node("p","",authFailed
     ?tr("تأیید کامل نشد. با همان حساب پاستاکد دوباره تلاش کنید.","Approval did not complete. Try again with the same Paasta account.")
     :tr("یک‌بار دسترسی پروژه‌ها و انتشار را برای همین حساب تأیید کنید.","Authorize project and deployment access once for this account.")));
   const connect=action("cloud",authBusy?t("loading"):tr("اتصال حساب پاستاکلود","Connect Paasta Cloud account"),()=>void startConnection());
   connect.disabled=authBusy;connection.append(connect);
 }
 const picked={data:"databases",network:"domains"};
 const categories={data:["databases","volumes","backups","objectStorage"],network:["domains","cdn","email"]};
 function show(next){tab=next;render();}
 function stateLabel(value){
   const code=safe(value).toLowerCase();
   if(["running","ready","active","deployed","available"].includes(code))return tr("آماده","Ready");
   if(["pending","building","deploying","starting","provisioning"].includes(code))return tr("در حال آماده‌سازی","In progress");
   if(["failed","error","unavailable"].includes(code))return tr("خطا","Error");
   if(["stopped","inactive","disabled","suspended"].includes(code))return tr("متوقف","Stopped");
   return safe(value);
 }
 const guidesByKey={volumes:"storage",storage:"storage",databases:"databases",backups:"backups",domains:"domain-registration",cdn:"cdn",email:"email",wordpress:"managed-wordpress-workspace",objectStorage:"storage"};
 function rows(section,items,{history=false}={}){

   for(const raw of Array.isArray(items)?items.slice(0,60):[]){
     const title=safe(raw?.name||raw?.title||raw?.slug||raw?.domain||raw?.id);
     if(!title)continue;
     const row=node("div","pc-cloud-row"),label=node("bdi","pc-cloud-resource-name",title),meta=node("div","pc-cloud-row-meta");
     for(const value of [safe(raw.type||raw.engine||raw.kind),safe(raw.region),stateLabel(raw.status)])if(value)meta.append(node("bdi","",value));
     row.append(label,meta);section.append(row);
     if(history&&/^[a-z0-9][a-z0-9-]{0,62}$/i.test(raw.name||raw.slug||"")){
       const project=raw.name||raw.slug,summary=node("summary","",t("history")),group=node("details","pc-cloud-history");
       const contents=node("div","pc-cloud-history-list");group.append(summary,contents);section.append(group);
       const makeHistory=()=>{
         const cached=histories.get(project);
         contents.replaceChildren();
         if(cached?.status==="ok"){
           rows(contents,cached.items);if(!contents.childElementCount)contents.textContent=t("empty");
         }else if(cached?.status==="loading")contents.textContent=t("loading");
         else if(cached?.status==="forbidden")contents.textContent=t("forbidden");
         else if(cached){
           contents.append(node("p","pc-cloud-empty",t("unavailable")),
             action("update",tr("دوباره تلاش کن","Retry history"),()=>{histories.delete(project);void loadHistory();}));
         }
       };
       async function loadHistory(){
         if(histories.has(project)){makeHistory();return;}
         const mark=revision,owner=scope;histories.set(project,{status:"loading"});makeHistory();
         try{
           const result=await api("paasta-cloud/project-deployments?project="+encodeURIComponent(project));
           if(!dialog.open||mark!==revision||owner!==getScope())return;
           histories.set(project,["ok","forbidden"].includes(result?.status)?
             {status:result.status,items:result.items||result.deployments}: {status:"unavailable"});
         }catch{
           if(mark===revision&&owner===getScope())histories.set(project,{status:"unavailable"});
         }finally{
           if(mark===revision&&owner===getScope()){
             if(contents.isConnected)makeHistory();
             else for(const item of body.querySelectorAll("details[data-project]"))if(item.dataset.project===project&&item.open)item.dispatchEvent(new CustomEvent("pc-refresh-history"));
           }
         }
       }
       group.addEventListener("toggle",()=>{if(group.open)void loadHistory();});
       group.dataset.project=project;group.addEventListener("pc-refresh-history",makeHistory);

     }
   }
 }
 function official(slug,label){
   const a=node("a","pc-cloud-guide",label);
   a.href="https://paasta.cloud/docs/"+slug;a.target="_blank";a.rel="noreferrer noopener";return a;
 }
 function sectionNote(group){
   if(group?.status==="ok")return t("empty");
   if(group?.status==="forbidden")return t("forbidden");
   if(group?.status==="unavailable")return t("unavailable");
   return t("guideOnly");
 }
 const consolePages={projects:"/",databases:"/databases",volumes:"/volumes",backups:"/backups",domains:"/domain-registration",cdn:"/cdn"};
 function permissionActions(section,key,group){
   if(group?.status!=="forbidden")return;
   const actions=node("div","pc-cloud-permission");
   const available=!renewAccess.hidden;
   const link=node("a","pc-cloud-action",tr("باز کردن در کنسول پاستا ↗","Open in Paasta Console ↗"));
   link.href="https://console.paasta.cloud"+consolePages[key];link.target="_blank";link.rel="noopener noreferrer";actions.append(link);
   const detail=node("p","pc-cloud-empty",available
     ?tr("تأیید دوباره ممکن است دسترسی را برگرداند؛ مجوز این سرویس را پاستا تعیین می‌کند.","Reauthorization might restore access; Paasta determines the permissions.")
     :tr("این اتصال هنوز به این سرویس دسترسی ندارد. سرویس را در کنسول باز کنید یا با مدیر فضای کاری بررسی کنید.","This connection still cannot access this service. Open it in the console or check with your workspace admin."));
   actions.append(detail);section.append(actions);
 }
 function render(){
   dialog.dir=english()?"ltr":"rtl";dialog.setAttribute("aria-label",t("title"));
   heading.children[0].textContent=t("tag");heading.children[1].textContent=t("title");heading.children[2].textContent=t("intro");
   closer.setAttribute("aria-label",t("back"));closer.lastElementChild.textContent=t("back");
   deploy.lastElementChild.textContent=t("deploy");refresh.lastElementChild.textContent=t("reload");
   nav.setAttribute("aria-label",t("title"));
   for(const [key,button] of primaryTabs){
     button.lastElementChild.textContent=t(key);button.setAttribute("aria-pressed",String(tab===key));
   }
   subnav.hidden=!categories[tab];
   subnav.replaceChildren();
   if(categories[tab]){
     subnav.setAttribute("aria-label",t(tab));
     for(const key of categories[tab]){
       const config=guides.find(item=>item[0]===guidesByKey[key]);
       const title=key==="objectStorage"?tr("آبجکت‌استوریج","Object storage"):key==="volumes"?tr("دیسک ابری","Cloud disks"):tr(config[1],config[2]);
       const choice=action(null,title,event=>{picked[tab]=key;render();[...subnav.children].find(b=>b.dataset.service===key)?.focus({preventScroll:true});});
       choice.dataset.service=key;choice.setAttribute("aria-pressed",String(key===picked[tab]));subnav.append(choice);
     }
   }
   const connected=data?.connected===true||data?.status==="connected"||data?.status==="ready"||Object.keys(guidesByKey).concat("projects").some(key=>data?.[key]?.status==="ok");
   const inventoryReady=data?.projects?.status==="ok"&&!loading&&!error;
   status.textContent=loading?t("loading"):error?(data?tr("تازه‌سازی ناموفق بود؛ اطلاعات قبلی نمایش داده می‌شود.","Refresh failed. Showing the last loaded inventory."):t("unavailable")):!connected?t("disconnected"):inventoryReady
     ?tr("اتصال تأیید شد · پروژه‌ها همگام شدند","Connection verified · Projects synced")
     :tr("حساب متصل است؛ دسترسی پروژه‌ها تأیید نشد","Account linked; project access could not be verified");
   status.dataset.state=loading?"loading":error?"error":inventoryReady?"ready":connected?"limited":"disconnected";
   const denied=["projects","databases","volumes","backups","domains","cdn"].some(key=>data?.[key]?.status==="forbidden");
   renewAccess.lastElementChild.textContent=tr("تأیید دوبارهٔ دسترسی حساب","Reauthorize account access");
   renewAccess.hidden=!connected||loading||!denied||data?.reauthorization?.available!==true||renewalDenied;
   renewAccess.disabled=renewing||authBusy;
   renderConnection(connected);
   refresh.disabled=loading;
   body.replaceChildren();
   body.setAttribute("aria-busy",String(loading));
   if(tab!=="guides"&&loading&&!data){body.append(node("p","pc-cloud-initial",t("loading")));return;}
   if(tab==="projects"){
     const requests=typeof openReview==="function"&&Array.isArray(data?.reviews)?data.reviews.filter(item=>typeof item?.id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.id)&&safe(item?.project)).slice(0,5):[];
     if(requests.length&&!error&&!loading){
       const pending=node("section","pc-cloud-inventory");pending.append(node("h3","",tr("در انتظار تأیید","Awaiting review")));
       for(const item of requests)pending.append(action("deploy",safe(item.project),()=>dispatch(()=>openReview(item.id))));
       body.append(pending);
     }
     const section=node("section","pc-cloud-inventory"),bar=node("header");
     bar.append(node("h3","",t("projects")));if(inventoryReady&&typeof openDeployment==="function")bar.append(deploy);
     section.append(bar);rows(section,data?.projects?.items||data?.projects,{history:true});
     if(section.childElementCount===1&&!loading&&!error&&(connected||data?.projects?.status))section.append(node("p","pc-cloud-empty",sectionNote(data?.projects)));
     permissionActions(section,"projects",data?.projects);
     if(data?.projects?.truncated)section.append(node("p","pc-cloud-empty",t("truncated")));
     body.append(section);return;
   }
   if(categories[tab]){
     const key=picked[tab],slug=guidesByKey[key],guide=guides.find(item=>item[0]===slug);
     const sections=Array.isArray(data?.sections)?data.sections:Array.isArray(data?.resources)?data.resources:null;
     const group=sections?.find(item=>(item.id||item.key||item.kind)===key)??data?.resources?.[key]??data?.[key];
     const block=node("section","pc-cloud-inventory"),bar=node("header");
     const selected=subnav.querySelector('[aria-pressed="true"]');
     bar.append(node("h3","",selected?.textContent||tr(guide[1],guide[2])));block.append(bar);
     rows(block,group?.items||group?.rows||group);
     if(!loading&&block.childElementCount===1)block.append(node("p","pc-cloud-empty",group?sectionNote(group):["email","objectStorage"].includes(key)?t("guideOnly"):error?t("unavailable"):!connected?t("disconnected"):t("guideOnly")));
     permissionActions(block,key,group);
     if(key==="domains"&&!error&&!loading&&connected&&group?.status==="ok")block.append(domainQuote());
     if(group?.truncated)block.append(node("p","pc-cloud-empty",t("truncated")));
     const help=node("details","pc-cloud-history");help.append(node("summary","",tr("راهنمای این سرویس","About this service")),official(slug,tr("باز کردن مستندات رسمی ↗","Open official documentation ↗")));block.append(help);
     body.append(block);return;
   }
   const guideIndex=node("section","pc-cloud-inventory pc-cloud-guides");
   guideIndex.append(node("h3","",t("guides")));
   for(const [slug,fa,en] of [...guides,...extraGuides]){
     const row=node("details","pc-cloud-guide-item");
     row.append(node("summary","",tr(fa,en)),node("p","pc-cloud-empty",tr("جزئیات راه‌اندازی و امکانات سرویس در مستندات پاستا است.","Paasta’s documentation covers setup and service capabilities.")),official(slug,tr("باز کردن مستندات رسمی ↗","Open official documentation ↗")));
     if(["managed-wordpress-workspace","email","managed-sql-server"].includes(slug))row.append(node("small","pc-cloud-empty",t("guideOnly")));
     guideIndex.append(row);
   }
   body.append(guideIndex);
 }
 function domainQuote(){
   const details=node("details","pc-cloud-history");details.append(node("summary","",tr("استعلام قیمت دامنه","Check domain pricing")));
   const form=node("form","pc-cloud-history-list"),label=node("label","",tr("نام دامنه","Domain name"));
   const domain=node("input");domain.dir="ltr";domain.placeholder="example.com";domain.required=true;domain.maxLength=253;domain.autocomplete="off";
   label.append(domain);const submit=action("search",tr("استعلام یک‌ساله","Check one-year price"));submit.type="submit";
   const result=node("p","pc-cloud-empty");result.setAttribute("role","status");form.append(label,submit,result);details.append(form);
   form.onsubmit=async event=>{
     event.preventDefault();const expected=domain.value.trim().toLowerCase();
     if(!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])$/.test(expected)||!expected.includes(".")){
       result.textContent=tr("نام دامنه را به‌صورت example.com وارد کن.","Enter a domain such as example.com.");return;
     }
     submit.disabled=true;const mark=revision;result.textContent=t("loading");
     try{
       const answer=await api("paasta-cloud/domain-quote?domain="+encodeURIComponent(expected)+"&years=1");
       if(!result.isConnected||mark!==revision||scope!==getScope())return;
       if(answer?.domain!==expected||answer.years!==1||!Number.isSafeInteger(answer.priceToman)||answer.priceToman<=0||typeof answer.available!=="boolean")throw Error("Unverified domain quote");
       const value=new Intl.NumberFormat(english()?"en":"fa-IR-u-nu-latn").format(answer.priceToman);
       result.textContent=(answer.available?tr("قابل ثبت","Available"):tr("قابل ثبت نیست","Unavailable"))+" · "+value+" "+tr("تومان برای یک سال؛ خریدی انجام نشده.","toman for one year; nothing was purchased.");
     }catch{if(result.isConnected&&mark===revision&&scope===getScope())result.textContent=tr("قیمت تأییدشده دریافت نشد؛ خریدی انجام نشده.","A verified quote is unavailable; nothing was purchased.");}
     finally{submit.disabled=false;}
   };
   return details;
 }
 async function load(){
   const mark=++revision,current=getScope();if(current!==scope){data=null;cancelApproval();renewalDenied=false;}
   scope=current;histories.clear();loading=true;error=false;render();
   try{const result=await api("paasta-cloud/overview");if(mark===revision&&current===getScope()&&dialog.open)data=result&&typeof result==="object"&&!Array.isArray(result)?result:null;}
   catch{if(mark===revision&&current===getScope()&&dialog.open){error=true;}}
   finally{if(mark===revision&&current===getScope()&&dialog.open){loading=false;render();}}
 }
  dialog.addEventListener("close",()=>{
   if(dialog.open)return;
   revision++;data=null;histories.clear();cancelApproval();
   if(!registered){
     if(pageHost?.dataset.sidebarPage===dialog.id)delete pageHost.dataset.sidebarPage;
     if(previous?.isConnected)previous.focus({preventScroll:true});
   }
   previous=null;
 });
 dialog.addEventListener("keydown",event=>{if(event.key==="Escape"&&!event.defaultPrevented){event.preventDefault();dialog.close();}});
 return {open(){
   if(!dialog.open){previous=document.activeElement;tab="projects";if(registered)dialog.showModal();else{dialog.show();if(pageHost)pageHost.dataset.sidebarPage=dialog.id;dialog.scrollTop=0;}}
   void load();
 },close(){if(dialog.open)dialog.close();},sync(){
   const current=getScope();if(current===scope)return;
   scope=current;revision++;data=null;histories.clear();error=false;loading=false;renewalDenied=false;cancelApproval();
   if(dialog.open)void load();
 }};
}
function identity(value){return value;}

