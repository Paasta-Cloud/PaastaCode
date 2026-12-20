import {paintServiceNote} from "./service-panels.js";
export function updatesUI(){
  const desktop=window.paastacodeDesktop;if(!desktop?.update)return;
  const $=id=>document.getElementById(id);$("updates-open").hidden=false;
  const labels={idle:"آمادهٔ بررسی",checking:"در حال بررسی نسخهٔ جدید…",available:"نسخهٔ جدید آمادهٔ دریافت است",current:"برنامه به‌روز است",downloading:"در حال دریافت نسخهٔ جدید…",ready:"نسخهٔ جدید آمادهٔ نصب است",error:"به‌روزرسانی کامل نشد",unavailable:"به‌روزرسانی از این نسخهٔ توسعه فعال نیست"};
  const signals={idle:"pending",checking:"running",available:"waiting",current:"done",downloading:"running",ready:"done",error:"failed",unavailable:"cancelled"};
  function render(state){
    if(!state||typeof state!=="object")return;
    paintServiceNote($("update-status"),state.error||labels[state.phase]||labels.idle,signals[state.phase]||"pending");
    $("update-version").textContent=state.version||"—";
    $("update-next").textContent=state.availableVersion||"—";
    $("update-automatic").checked=state.automatic===true;
    $("update-download").hidden=state.phase!=="available";
    $("update-install").hidden=state.phase!=="ready";
    $("update-check").disabled=["checking","downloading","unavailable"].includes(state.phase);
    const progress=$("update-progress");
    progress.hidden=state.phase!=="downloading";
    if(Number.isFinite(state.percent))progress.value=Math.min(100,Math.max(0,state.percent));
    else progress.removeAttribute("value");
  }
  async function action(name,value){
    try{render(await desktop.update(name,value));}
    catch{paintServiceNote($("update-status"),"وضعیت به‌روزرسانی دریافت نشد؛ دوباره تلاش کن.","failed");}
  }
  desktop.onUpdate(render);$("updates-open").onclick=async()=>{$("updates-dialog").showModal();await action("state");};$("updates-close").onclick=()=>$("updates-dialog").close();$("update-check").onclick=()=>action("check");$("update-download").onclick=()=>action("download");$("update-install").onclick=()=>action("install");$("update-automatic").onchange=()=>action("automatic",$("update-automatic").checked);
}
