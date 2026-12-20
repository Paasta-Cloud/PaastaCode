// Web chrome only: remote pages run in a separate sandboxed native view.
import {lineBadge} from "./change-metrics.js";
export function makeWorkspaceKit({desktop,icon,activate,getProjectName,gitStatus,openGit,estimate}){
 const el=(tag,attrs={},label="")=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(label)n.textContent=label;return n;};
 const svg=(name,path)=>{const s=icon(name);if(path)s.querySelector("path").setAttribute("d",path);return s;};
 const button=(name,label,fn,path)=>{const b=el("button",{type:"button",title:label,"aria-label":label});b.append(svg(name,path));b.onclick=fn;return b;};
 const wrap=el("section",{id:"workspace-kit",dir:"rtl","aria-label":"فضای کار"});wrap.hidden=true;
 const home=el("div",{class:"workspace-kit-home"}), browser=el("div",{class:"workspace-kit-browser"});
 const available=typeof desktop.workspaceBrowser==="function";
 const fieldId="workspace-kit-query";
 const form=el("form",{class:"workspace-kit-search",role:"search","aria-label":"جست‌وجوی فایل"});
 const query=el("input",{id:fieldId,type:"search",maxlength:"256",placeholder:"نام فایل یا بخشی از مسیر",dir:"auto",autocomplete:"off"});
 const queryLabel=el("label",{for:fieldId,class:"workspace-kit-query-label"},"جست‌وجوی پروژه");
 form.append(query,button("search","جست‌وجوی فایل",()=>form.requestSubmit()));
 form.onsubmit=e=>{e.preventDefault();const value=query.value.trim();if(value)activate("find",value.slice(0,256));};
 const intro=el("div",{class:"workspace-kit-intro"});intro.append(queryLabel,form);
 const overview=el("div",{class:"workspace-kit-overview"});
 const identity=el("div",{class:"workspace-kit-identity"});
 const title=el("h2",{dir:"auto"}),scope=el("span",{},"پروژهٔ محلی");identity.append(scope,title);
 const actions=el("div",{class:"workspace-kit-actions"});
 function action(label,fn,graphic){const b=button(graphic,label,fn);b.append(el("span",{},label));return b;}
 const entries=[
  {id:"plus",title:"فایل جدید",description:"یک فایل در پروژه بساز",run:()=>activate("create-file")},
  {id:"code",title:"مرور تغییرات",description:"فایل‌ها و تغییرهای پروژه را ببین",run:()=>activate("review")}
 ];
 if(estimate)entries.push({id:"wallet",title:"برآورد پروژه",description:"هزینهٔ تقریبی را پیش از اجرا ببین",run:estimate});
 for(const item of entries)actions.append(action(item.title,item.run,item.id));
 const shortcutHeading=el("h3",{class:"workspace-kit-section-title"},"شروع کار");
 const shortcuts=el("section",{class:"workspace-kit-commands"});shortcuts.append(shortcutHeading,actions);
 const badge=el("span",{class:"workspace-emblem"});badge.append(svg("folder"));
 overview.append(badge,identity);
 const changes=el("section",{class:"workspace-changes"});
 changes.hidden=true;
 const branch=el("bdi",{dir:"ltr"});
 const count=el("span");
 const totals=el("div",{class:"workspace-change-totals"});
 const summary=el("header");
 summary.append(svg("branch"),branch,count);
 const changed=el("div",{class:"changed-files"});
 changes.append(summary,totals,changed,action("مشاهده در گیت",()=>openGit(),"arrowUp"));
 let statusVersion=0;
 async function loadChanges(){
   const version=++statusVersion;
   changes.hidden=true;
   if(!gitStatus)return;
   const data=await gitStatus().catch(()=>null);
   if(version!==statusVersion||!homeActive||!data?.repository)return;
   branch.textContent=data.branch;
   count.textContent=data.files.length?data.files.length.toLocaleString("fa-IR-u-nu-latn")+" فایل تغییر کرده":"بدون تغییر";
   changed.replaceChildren();totals.replaceChildren();
   const delta=lineBadge(data.lineCounts,{complete:data.lineCounts?.complete!==false});
   if(delta)totals.append(el("small",{},data.lineCounts.complete?"جمع تغییرات نسبت به آخرین کامیت":"جمع خطوطِ قابل شمارش"),delta);
   for(const file of data.files.slice(0,4)){
     const row=el("div",{dir:"ltr"});
     row.append(el("small",{},file.status.trim()),el("bdi",{title:file.path},file.path));
     const changes=lineBadge(file.lineCounts);if(changes)row.append(changes);
     changed.append(row);
   }
   changes.hidden=false;
 }
 actions.setAttribute("aria-label","ابزارهای فضای کار");
 const recent=el("section",{class:"workspace-kit-recent","aria-label":"فایل‌های اخیر"});
 const recentList=el("div",{class:"workspace-kit-recent-list"});
 const recentEmpty=el("p",{class:"workspace-kit-secondary",role:"status"});
 recent.append(el("h3",{},"فایل‌های اخیر"),recentList,recentEmpty);
 const haveRecent=typeof desktop.workspaceRecent==="function";
 recent.hidden=!haveRecent;
 let homeActive=false,recentVersion=0;
 function loadRecent(){
   if(!haveRecent)return;
   const version=++recentVersion;recentList.replaceChildren();recentEmpty.hidden=false;recentEmpty.textContent="در حال خواندن فایل‌های اخیر…";
   Promise.resolve().then(()=>desktop.workspaceRecent()).then(value=>{
     if(!homeActive||version!==recentVersion)return;
     const paths=Array.isArray(value?.recent)?value.recent.filter(x=>typeof x==="string"&&x.length>0).slice(0,5):[];
     for(const path of paths){
       const b=el("button",{type:"button",class:"workspace-kit-recent-file",title:path});
       const parts=path.split(/[\\/]/),name=parts.pop();
       b.append(svg("document"),el("bdi",{dir:"auto"},name));
       if(parts.length)b.append(el("bdi",{class:"workspace-kit-file-location",dir:"ltr"},parts.join("/")));
       b.onclick=()=>activate("recent",path);recentList.append(b);
     }
     recentEmpty.hidden=paths.length>0;
     recentEmpty.textContent="هنوز فایلی باز نکردی.";
   }).catch(()=>{if(homeActive&&version===recentVersion)recentEmpty.textContent="فایل‌های اخیر در دسترس نیستند.";});
 }
 const preview=el("section",{class:"workspace-kit-preview"});
 const previewLabel=el("label",{for:"workspace-kit-preview-url"},"پیش‌نمایش وب");
 const previewForm=el("form",{class:"workspace-kit-search",dir:"ltr"});
 const previewUrl=el("input",{id:"workspace-kit-preview-url",type:"text",inputmode:"url",placeholder:"localhost:3000",maxlength:"2048",autocomplete:"off",spellcheck:"false"});
 previewForm.append(previewUrl,button("arrowUp","باز کردن پیش‌نمایش",()=>previewForm.requestSubmit(),"M4 12h15m-6-6 6 6-6 6"));
 previewForm.onsubmit=e=>{e.preventDefault();const url=previewUrl.value.trim();if(url){activate("browser");void go(url);}};
 preview.append(previewLabel,previewForm);preview.hidden=!available;
 const body=el("div",{class:"workspace-kit-workbench"});
 body.append(overview,intro,shortcuts,changes,recent,preview);home.append(body);wrap.append(home,browser);
 const nav=el("form",{class:"workspace-browser-tools","aria-label":"کنترل‌های مرورگر",dir:"ltr"});
 const address=el("input",{type:"text","aria-label":"نشانی یا جست‌وجو در گوگل",placeholder:"نشانی یا جست‌وجو در گوگل",autocomplete:"off",maxlength:"2048",spellcheck:"false",dir:"auto"});
 const back=button("back","بازگشت",()=>send("back"),"m11 5-7 7 7 7M4 12h16"),forward=button("next","جلو",()=>send("forward"),"m13 5 7 7-7 7M4 12h16"),
   reload=button("update","بازخوانی",()=>send("reload"));
 const submit=button("search","برو یا جست‌وجو کن",()=>nav.requestSubmit());
 const addressBox=el("div",{class:"workspace-browser-address"});addressBox.append(address,submit);
 const tabsBar=el("div",{class:"workspace-browser-tabs"});
 const tabsList=el("div",{class:"workspace-browser-tabs-list",role:"tablist","aria-label":"تب‌های مرورگر"});
 const newTab=button("plus","تب جدید",async()=>{const result=await cmd("new-tab");if(result){paint(result);address.focus();address.select();}});
 tabsBar.append(tabsList,newTab);
 const star=button("bookmark","ذخیرهٔ این صفحه",()=>void toggleBookmark(),"M6 4h12v16l-6-4-6 4z");
 star.classList.add("workspace-bookmark-toggle");star.disabled=true;
 nav.append(back,forward,reload,addressBox,star);nav.onsubmit=e=>{e.preventDefault();const url=address.value;address.blur();void go(url);};
 const message=el("p",{class:"workspace-browser-message",role:"status"});message.hidden=true;
 const statusIcon=el("span",{class:"pc-workspace-browser-mark","aria-hidden":"true"}),statusText=el("span");
 message.append(statusIcon,statusText);

 const surface=el("div",{class:"workspace-browser-surface"}),empty=el("div",{class:"workspace-browser-empty",dir:"rtl"});
 const landing=el("div",{class:"workspace-browser-landing"});
 const landingHead=el("header");landingHead.append(el("small",{},"فضای کار"),el("h2",{},"تب تازه"),el("p",{},"نشانی یا عبارتی را در نوار بالا وارد کنید."));
 const shortcutsBox=el("section",{class:"workspace-browser-shortcuts"});
 const shortcutList=el("div",{class:"workspace-browser-shortcut-list"});
 for(const [label,url,graphic] of [["Google","https://www.google.com/","search"],["GitHub","https://github.com/","github"],["MDN","https://developer.mozilla.org/","code"]]){
   const b=button(graphic,label,()=>void go(url));b.append(el("bdi",{dir:"ltr"},label));shortcutList.append(b);
 }
 shortcutsBox.append(el("h3",{},"دسترسی سریع"),shortcutList);
 const savedBox=el("section",{class:"workspace-browser-bookmarks"});
 const savedList=el("div",{class:"workspace-browser-bookmark-list"});
 const savedHint=el("p",{},"با دکمهٔ نشانک کنار نوار آدرس، صفحهٔ باز را اینجا ذخیره کنید.");
 savedBox.append(el("h3",{},"نشانک‌های من"),savedList,savedHint);
 landing.append(landingHead,shortcutsBox,savedBox);empty.append(landing);
 surface.append(empty);browser.append(tabsBar,nav,message,surface);
 let bookmarks=[],activePage={},bookmarksPending=false,bookmarksLoaded=false;
 function paintBookmarks(refreshList=true){
   const saved=bookmarks.some(item=>item.url===activePage.url);
   const label=saved?"حذف نشانک این صفحه":"ذخیرهٔ نشانک این صفحه";
   star.disabled=!!activePage.manual||!activePage.url||activePage.loading||!!activePage.error||bookmarksPending;
   star.setAttribute("aria-label",label);star.title=label;star.setAttribute("aria-pressed",String(saved));
   if(!refreshList)return;
   savedHint.hidden=bookmarks.length>0;
   savedList.replaceChildren();
   for(const item of bookmarks){
     const row=el("div",{class:"workspace-browser-bookmark"});
     const open=button("bookmark",item.title,()=>void go(item.url),"M6 4h12v16l-6-4-6 4z");
     open.append(el("bdi",{dir:"auto"},item.title));open.title=item.url;
     const remove=button("close","حذف نشانک "+item.title,()=>void changeBookmark("bookmark-remove",item.url));
     row.append(open,remove);savedList.append(row);
   }
 }
 async function changeBookmark(op,url){
   if(bookmarksPending)return;bookmarksPending=true;paintBookmarks(false);
   try{
     const rows=await desktop.workspaceBrowser(op,{url});
     if(Array.isArray(rows)){bookmarks=rows;bookmarksLoaded=true;paintBookmarks();}
   }catch{say("تغییر نشانک انجام نشد. دوباره تلاش کنید.");}
   finally{bookmarksPending=false;paintBookmarks(false);}
 }
 function toggleBookmark(){
   const url=activePage.url;if(!url)return;
   return changeBookmark(bookmarks.some(item=>item.url===url)?"bookmark-remove":"bookmark-save",url);
 }
 async function loadBookmarks(){
   if(bookmarksLoaded||bookmarksPending)return;
   try{const rows=await desktop.workspaceBrowser("bookmarks");if(Array.isArray(rows)){bookmarks=rows;bookmarksLoaded=true;paintBookmarks();}}catch{}
 }
 let engaged=false,shown=false,lastBounds="",canShow=false,frame=0,navigating=false;
 let browserMark,browserTone,markRev=0;
 function say(text,tone="error"){
   statusText.textContent=text||"";message.hidden=!text;
   const next=text?tone:null;
   if(next===browserTone)return;
   browserTone=next;const revision=++markRev;
   browserMark?.unmount();browserMark=null;
   if(next)void import("./farsify-activity.js").then(({mountFarsifyToolMark})=>{
     if(revision===markRev&&statusIcon.isConnected)browserMark=mountFarsifyToolMark(statusIcon,next);
   }).catch(()=>{});
 }
 const finishLogin=action("پایان ورود",()=>send("finish-login"),"check");
 const cancelLogin=action("لغو و بستن نشست مرورگر",async()=>{const result=await cmd("cancel-login");if(result){engaged=false;shown=false;lastBounds="";address.value="";paint(result);address.focus();}},"close");
 const loginNotice=el("p",{class:"workspace-browser-message",role:"status"},"کنترل مرورگر دست توست. ایمیل، رمز یا کد ورود رو فقط داخل خود سایت وارد کن. بعد از پایان ورود، برای ادامه به ایجنت پیام بده.");
 const loginBar=el("div",{class:"workspace-browser-login"});loginBar.hidden=true;
 const loginActions=el("div",{class:"workspace-browser-login-actions"});loginActions.append(finishLogin,cancelLogin);loginBar.append(loginNotice,loginActions);message.before(loginBar);
 desktop?.onAgentBrowser?.(()=>{
   engaged=true;shown=false;lastBounds="";
   activate("browser");syncBounds();
 });
 let displayedTab=null,tabsKey="";
 function paintTabs(state){
   if(!Array.isArray(state.tabs))return;
   const key=JSON.stringify([state.activeTabId,state.manual,state.tabs]);
   if(key===tabsKey)return;
   tabsKey=key;
   const prior=document.activeElement?.dataset.browserTab;
   tabsList.replaceChildren();
   for(const tab of state.tabs){
     const isActive=tab.id===state.activeTabId;
     const group=el("div",{class:"workspace-browser-tab",role:"presentation"});
     group.toggleAttribute("data-active",isActive);
     let label=tab.title;
     try{if(!label&&tab.url)label=new URL(tab.url).hostname;}catch{}
     const name=el("button",{type:"button",role:"tab","aria-selected":String(isActive),title:label||"تب جدید",tabindex:isActive?"0":"-1","data-browser-tab":tab.id});
     if(tab.loading)name.setAttribute("aria-busy","true");
     name.append(el("bdi",{dir:"auto"},label||"تب جدید"));name.disabled=!!state.manual;
     name.onclick=async()=>{const result=await cmd("select-tab",{id:tab.id});if(result)paint(result);};
     name.onkeydown=e=>{
       const offset=e.key==="ArrowLeft"?1:e.key==="ArrowRight"?-1:0;
       if(!offset)return;
       const next=state.tabs[(state.tabs.indexOf(tab)+offset+state.tabs.length)%state.tabs.length];
       e.preventDefault();tabsList.querySelector('[data-browser-tab="'+next.id+'"]')?.click();tabsList.querySelector('[data-browser-tab="'+next.id+'"]')?.focus();
     };
     const close=button("close","بستن "+(label||"تب"),async()=>{const focused=group.contains(document.activeElement);const result=await cmd("close-tab",{id:tab.id});if(result){paint(result);if(focused)(tabsList.querySelector('[aria-selected="true"]')||newTab).focus();}});
     close.disabled=!!state.manual;
     group.append(name,close);tabsList.append(group);
   }
   if(prior)tabsList.querySelector('[data-browser-tab="'+prior+'"]')?.focus({preventScroll:true});
   const current=tabsList.querySelector('[aria-selected="true"]');
   current?.parentElement.scrollIntoView({block:"nearest",inline:"nearest"});
   newTab.disabled=!!state.manual||state.tabs.length>=10;
 }
 function paint(state={}){
   if(!state||typeof state!=="object")return;
   loginBar.hidden=!state.manual;message.hidden=!!state.manual;
   const changedTab=displayedTab!==state.activeTabId;
   displayedTab=state.activeTabId;paintTabs(state);
   if(changedTab||document.activeElement!==address){
     address.value=state.url&&state.url!=="about:blank"?state.url:"";
     address.dir=address.value?"ltr":"auto";
   }
   address.disabled=!!state.manual;submit.disabled=!!state.manual||navigating;
   back.disabled=!!state.manual||!state.canGoBack;forward.disabled=!!state.manual||!state.canGoForward;
   reload.disabled=!!state.manual||!state.url||state.url==="about:blank";
   if(state.manual)say('');else if(state.error)say(String(state.error).slice(0,180));else if(state.loading)say("در حال باز کردن صفحه…","running");else say("");
   activePage=state;paintBookmarks(false);
   empty.hidden=Boolean(state.url)||Boolean(state.error);
   syncBounds();
 }
 async function cmd(action,value){
   if(!available)return null;
   try{return await desktop.workspaceBrowser(action,value);}
   catch{if(action==="navigate"||action==="open")say("باز کردن این نشانی ممکن نشد؛ فقط نشانی‌های HTTP و HTTPS مجازند.");return null;}
 }
 async function send(action){if(engaged){const s=await cmd(action);if(s)paint(s);}}
 function syncBounds(){
   if(frame)cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
     frame=0;if(!engaged)return;
     const r=surface.getBoundingClientRect(),yes=canShow&&!wrap.hidden&&!browser.hidden&&r.width>1&&r.height>1;
     if(!yes){if(shown){shown=false;void cmd("hide");}return;}
     const rect={x:r.x,y:r.y,width:r.width,height:r.height}, key=JSON.stringify(rect);
     if(lastBounds!==key){lastBounds=key;void cmd("bounds",rect);}
     if(!shown){shown=true;void cmd("show");}
   });
 }
 address.oninput=()=>{address.dir="auto";};
 function normalize(raw){
   const q=String(raw||"").trim();if(!q||q.length>2048||/[\u0000-\u001f\u007f]/.test(q))return null;
   const local=/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(q);
   const domain=/^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+(?::\d+)?(?:[/?#]|$)/iu.test(q);
   const scheme=/^[a-z][a-z0-9+.-]*:/i.test(q)&&!/^[-a-z0-9.]+:\d+(?:[/?#]|$)/i.test(q);
   if(!local&&!domain&&!scheme)return "https://www.google.com/search?q="+encodeURIComponent(q);
   if(/[\s\\]/.test(q))return null;
   const full=local?"http://"+q:scheme?q:"https://"+q;
   try{const u=new URL(full);return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}
 }
 async function go(input){
   if(!available||navigating)return;
   const url=normalize(input);
   if(!url){say("یک نشانی معتبر HTTP یا HTTPS وارد کن.");return;}
   navigating=true;submit.disabled=true;
   try{
     if(!engaged){const r=surface.getBoundingClientRect();
       const opened=await cmd("open",r.width>1&&r.height>1?{x:r.x,y:r.y,width:r.width,height:r.height}:undefined);
       if(opened===null||opened?.error){if(opened?.error)paint(opened);return;}
       engaged=true;shown=false;lastBounds="";
       if(!canShow){await cmd("hide");return;}
       syncBounds();
     }
     address.value=url;address.dir="ltr";say("در حال باز کردن صفحه…","running");
     const result=await cmd("navigate",{url});if(result)paint(result);
   }finally{navigating=false;submit.disabled=false;}
 }
 let richActions;
 function enhanceHome(){
   richActions??=import("./farsify-workspace.js").then(({mountWorkspaceActions})=>{
    if(!actions.isConnected)return;
    const host=el("div",{class:"pc-workspace-actions-farsify"});
    const oldFocus=actions.contains(document.activeElement)?[...actions.children].indexOf(document.activeElement):-1;
    mountWorkspaceActions(host,entries);
    actions.replaceChildren(host);
    if(oldFocus>=0)host.querySelectorAll("button")[oldFocus]?.focus({preventScroll:true});
   }).catch(()=>{});
 }
 function render(mode,visible){
   const wasHidden=browser.hidden||wrap.hidden;
   const showHome=visible&&mode==="home";
   if(showHome){
     const named=String(getProjectName?.()||"").trim().replace(/[\\/]+$/,"").split(/[\\/]/).pop();
     title.textContent=named||"میز کار";scope.hidden=!named;
     if(!homeActive){homeActive=true;loadRecent();void loadChanges();enhanceHome();}
   }else homeActive=false;
   wrap.hidden=!visible||!(mode==="home"||mode==="browser");
   home.hidden=mode!=="home";browser.hidden=mode!=="browser";canShow=visible&&mode==="browser";
   if(canShow&&wasHidden&&available)void loadBookmarks();
   if(!canShow&&shown){shown=false;void cmd("hide");}
   if(canShow&&wasHidden&&!engaged)requestAnimationFrame(()=>{if(canShow)address.focus({preventScroll:true});});
   syncBounds();
 }
 if(available&&typeof desktop.onWorkspaceBrowserState==="function")desktop.onWorkspaceBrowserState(paint);
 if(available)void cmd("state").then(s=>{if(s)paint(s);});
 new ResizeObserver(syncBounds).observe(surface);
 paint();return {element:wrap,available,render};
}
