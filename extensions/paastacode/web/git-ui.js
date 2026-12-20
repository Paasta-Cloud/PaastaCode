import './review-ui.js';
import {icon,statusMark} from './components.js';
import {lineBadge} from "./change-metrics.js";
export function gitUI({api,run,notice}){
  const $=id=>document.getElementById(id);let state,loading=null,selectedPath;
  const dialog=$("git-dialog");
  const repository=$("git-repository"), nav=document.createElement("nav");
  nav.className="git-view-tabs";nav.setAttribute("aria-label","نمای مخزن");
  let activeTab="files",tabs=null,tabsRequested=false;
  const panes={};
  for(const [id,label,selectors] of [
    ["files","تغییرات",["#git-clean",".review-layout","#git-commit-form"]],
    ["repository","مخزن",["#git-sync-state",".git-operations","#git-branch-form","#git-remote-form"]],
  ]){
    const button=document.createElement("button"),pane=document.createElement("section");
    button.type="button";button.dataset.panel=id;button.textContent=label;button.onclick=()=>select(id);
    pane.className="git-view-panel";pane.dataset.gitPanel=id;panes[id]=pane;
    for(const selector of selectors){
      const target=repository.querySelector(selector);
      pane.append(target.matches("#git-branch-form,#git-remote-form")?target.parentElement:target);
    }
    nav.append(button);repository.append(pane);
  }
  repository.querySelector(".git-heading").after(nav);
  function select(id){
    if(!panes[id])return;
    if(activeTab!==id)dialog.dataset.gitMotion="active";
    activeTab=id;
    for(const [key,pane] of Object.entries(panes))pane.hidden=key!==id;
    for(const button of nav.querySelectorAll("button[data-panel]"))button.setAttribute("aria-pressed",String(button.dataset.panel===id));
    tabs?.update();
  }
  function upgradeTabs(){
    if(tabsRequested)return;tabsRequested=true;
    void import("./farsify-model-tabs.js").then(({mountGitTabs})=>mountGitTabs(nav,()=>activeTab,select))
      .then(instance=>{tabs=instance;if(instance)nav.dataset.farsify="discrete-tabs";})
      .catch(()=>{tabsRequested=false;});
  }
  select("files");
  $("git-title-icon").append(icon("branch"));$("git-close").append(icon("close"));
  dialog.querySelector(".git-empty-icon").append(icon("folder"));
  $("git-init").prepend(icon("plus"));$("git-refresh").prepend(icon("update"));
  const report=(text,error=false,busy=false)=>{
    const node=$("git-result");node.replaceChildren();
    if(text)node.append(statusMark(error?"failed":busy?"running":"done"),document.createTextNode(text));
    node.classList.toggle("message-error",error);dialog.setAttribute("aria-busy",String(busy));
  };
  const perform=(button,work)=>run(button,async()=>{report("در حال انجام…",false,true);try{await work();report("عملیات انجام شد.");}catch(error){if(!error.stale)report(error.message,true);}});
  function refresh(){if(loading)return loading;loading=refreshView().finally(()=>{loading=null;});return loading;}
  async function refreshView(){state=await api("git");$("git-branch-label").textContent=state.repository?state.branch:"";$("git-count").textContent=state.files.length.toLocaleString("fa-IR-u-nu-latn");$("git-count").hidden=state.files.length===0;$("git-empty").hidden=state.repository;$("git-repository").hidden=!state.repository;dialog.dataset.gitView=state.repository?"repo":"empty";$("git-current-branch").textContent=state.repository?(state.branch||"HEAD"):"";$("git-clean").hidden=!state.repository||!!state.files.length;$("git-files").replaceChildren();$("git-summary").textContent=state.files.length?state.files.length.toLocaleString("fa-IR-u-nu-latn")+" فایل تغییر کرده":"همهٔ تغییرات ثبت شده‌اند";const metrics=lineBadge(state.lineCounts,{complete:state.lineCounts?.complete!==false});if(metrics){const caption=document.createElement("small");caption.textContent=state.lineCounts.complete?"جمع نسبت به آخرین کامیت":"جمع موارد قابل شمارش";$("git-summary").append(" · ",caption," ",metrics);}$("git-sync-state").textContent=`${state.ahead||0} کامیت برای ارسال · ${state.behind||0} کامیت برای دریافت`;
    for(const file of state.files){const row=document.createElement("div");row.className="git-file";const check=document.createElement("input");check.type="checkbox";check.value=file.path;check.setAttribute("aria-label","انتخاب "+file.path);check.disabled=/(^|\/)(\.env(?:\..*)?|[^/]+\.(pem|key))$/i.test(file.path);const button=document.createElement("button");button.type="button";const path=document.createElement("bdi");path.dir="ltr";path.textContent=file.path;const status=document.createElement("span");status.dir="ltr";status.textContent=file.status.trim();button.append(path,status);const counts=lineBadge(file.lineCounts);if(counts)button.append(counts);button.disabled=check.disabled;button.dataset.path=file.path;button.setAttribute("aria-current",String(file.path===selectedPath));button.onclick=()=>perform(button,async()=>{await showDiff(file.path);});row.append(check,button);$("git-files").append(row);}
    $("git-select").disabled=!state.files.length
    $("git-push").textContent=state.remotes?.includes("origin")?"ارسال به origin / "+state.branch:"اتصال مخزن برای ارسال"
    $("git-push").title=state.remotes?.includes("origin")?"ارسال به origin":"ابتدا مخزن را متصل کن"
    $("git-remote-form").parentElement.open=state.repository&&!state.remotes?.includes("origin")
    $("git-select").textContent="انتخاب همه"
    if(!$("git-dialog").open)return;
    const chosen=state.files.find(file=>file.path===selectedPath)||state.files.find(file=>!/(^|\/)(\.env(?:\..*)?|[^/]+\.(pem|key))$/i.test(file.path));
    if(chosen)await showDiff(chosen.path);else{$('git-diff-section').hidden=true;selectedPath=undefined;}
  }
  async function showDiff(path){selectedPath=path;for(const row of $('git-files').querySelectorAll('button[data-path]'))row.setAttribute('aria-current',String(row.dataset.path===path));const diff=await api('git/diff?path='+encodeURIComponent(path));if(selectedPath!==path)return;const panel=$('git-diff'),signature=JSON.stringify(diff);if(panel.dataset.signature!==signature){const top=panel.scrollTop;globalThis.PaastaReview.fileDiff(panel,diff);panel.scrollTop=top;panel.dataset.signature=signature;}$('git-diff-section').querySelector('summary').textContent=path;$('git-diff-section').hidden=false;}
  async function action(button,input){await perform(button,async()=>{await api("git","POST",input);notice("عملیات گیت انجام شد.");await refresh();});}
  $("git-open").onclick=()=>run($("git-open"),async()=>{if(!dialog.open){dialog.dataset.gitView="loading";$("git-empty").hidden=true;$("git-repository").hidden=true;select("files");delete dialog.dataset.gitMotion;dialog.showModal();upgradeTabs();}report("در حال بررسی پوشه…",false,true);try{await refresh();report("");}catch(error){if(!error.stale)report(error.message,true);}});
  $("git-close").onclick=()=>$("git-dialog").close();$("git-refresh").onclick=()=>perform($("git-refresh"),refresh);
  $("git-init").onclick=()=>action($("git-init"),{action:"init"});
  $("git-select").onclick=()=>{
    const boxes=Array.from($("git-files").querySelectorAll("input:enabled"))
    const selected=boxes.some(box=>!box.checked)
    for(const box of boxes)box.checked=selected
    $("git-select").textContent=selected?"لغو انتخاب":"انتخاب همه"
  }
  $("git-commit-form").onsubmit=e=>{e.preventDefault();action($("git-commit"),{action:"commit",message:$("git-message").value,paths:[...$("git-files").querySelectorAll("input:checked")].map(e=>e.value)});};
  $("git-remote-form").onsubmit=e=>{e.preventDefault();action($("git-remote-save"),{action:"remote",url:$("git-remote-url").value});};
  $("git-branch-form").onsubmit=e=>{e.preventDefault();action($("git-branch-save"),{action:"branch",branch:$("git-branch-input").value,create:$("git-branch-create").checked});};
  for(const name of ["fetch","pull"])$("git-"+name).onclick=()=>action($("git-"+name),{action:name});
  $("git-push").onclick=()=>{
    if(!state.remotes?.includes("origin")){
      $("git-remote-form").parentElement.open=true
      $("git-remote-url").focus()
      return
    }
    action($("git-push"),{action:"push"})
  }
  return {refresh};
}
