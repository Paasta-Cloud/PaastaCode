import {icon,labelDialog} from "./components.js";
import {taskBudgetLimit} from "./task-budget.js";
export function openProjectBudget({name,current,suggested,api,onSave}){
  if(document.getElementById("project-budget-setup"))return;
  const dialog=document.createElement("dialog");dialog.id="project-budget-setup";
  dialog.innerHTML='<header><h2>سقف هر کار</h2><button type="button" aria-label="بستن"></button></header><form><p></p><label>مبلغ به تومان<input type="number" inputmode="numeric" min="1" max="1000000000" step="1" required></label><small>این مبلغ حداکثر هزینهٔ هر کار جدید است. ذخیرهٔ این تنظیم هزینه‌ای ندارد.</small><p role="status"></p><footer><button type="submit">ذخیرهٔ سقف</button><button type="button">بدون سقف سفارشی</button></footer></form>';
  const form=dialog.querySelector("form"),input=form.querySelector("input"),note=form.querySelector("[role=status]"),skip=form.querySelector('button[type="button"]');
  form.querySelector("p").textContent="پروژه: "+name;
  input.value=String(current?.limitToman??suggested);
  const close=dialog.querySelector("header button");
  close.append(icon("close"));close.onclick=()=>{if(!busy)dialog.close();};
  labelDialog(dialog);
  let busy=false;
  async function save(mode){
    if(busy)return;
    busy=true;form.querySelectorAll("button").forEach(button=>button.disabled=true);note.textContent="";
    try{const data=await api("project/budget","POST",mode==="custom"?{mode,limitToman:taskBudgetLimit(input.value)}:{mode});onSave(data);dialog.close();}
    catch(error){note.textContent=error.message||"تنظیم ذخیره نشد.";}
    finally{busy=false;form.querySelectorAll("button").forEach(button=>button.disabled=false);}
  }
  form.onsubmit=event=>{event.preventDefault();void save("custom");};skip.onclick=()=>void save("default");
  dialog.oncancel=event=>{if(busy)event.preventDefault();};
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
