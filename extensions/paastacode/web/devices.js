import {icon} from './components.js';
export function devicesUI({api,run,notice,onCurrentRevoked,getGeneration}){
  const dialog=document.getElementById("devices-dialog"),list=document.getElementById("device-connections"),refresh=document.getElementById("devices-refresh"),open=document.getElementById("devices-open");
  const close=document.getElementById('devices-close');
  const revokeDialog=document.getElementById("device-revoke-dialog"), revokeForm=revokeDialog.querySelector("form");
  const revokeHead=document.createElement("header"), revokeTitle=revokeForm.querySelector("h2");
  const revokeClose=document.createElement("button"), revokeIdentity=document.createElement("div");
  revokeHead.className="dialog-heading";revokeIdentity.className="sync-surface-title";
  revokeIdentity.append(icon("devices"),revokeTitle);
  revokeTitle.id="device-revoke-title";revokeDialog.setAttribute("aria-labelledby",revokeTitle.id);
  revokeClose.type="button";revokeClose.setAttribute("aria-label","بستن");revokeClose.append(icon("close"));
  revokeClose.onclick=()=>revokeDialog.close("cancel");
  revokeHead.append(revokeIdentity,revokeClose);revokeForm.prepend(revokeHead);
  revokeForm.querySelector("p").classList.add("sync-revoke-summary");
  const header=document.createElement('header'),title=dialog.querySelector('h2'),actions=refresh.parentElement;
  header.className='dialog-heading';title.before(header);header.append(title,actions);
  refresh.prepend(icon('update'));close.prepend(icon('close'));
  dialog.querySelector('p').textContent='اتصال‌های همین حساب و زمان پایان اعتبار هرکدام.';
  const date=value=>value&&Number.isFinite(new Date(value).getTime())?new Intl.DateTimeFormat("fa-IR-u-nu-latn",{dateStyle:"medium"}).format(new Date(value)):"ثبت نشده";
  let viewGeneration;
  async function load(){
    list.setAttribute("aria-busy","true");
    list.replaceChildren();
    try{
      const {devices}=await api("devices");
      if(!Array.isArray(devices))throw new Error("فهرست اتصال‌ها دریافت نشد. پاستاکد را به‌روز کنید و دوباره تلاش کنید.");
      list.replaceChildren();
      if(!devices.length){const empty=document.createElement("p");empty.textContent="اتصال پاستاکد دیگری در این حساب ثبت نشده است.";list.append(empty);}
      for(const device of devices){
        const row=document.createElement("section");row.className="device-connection";
        const identity=document.createElement('div'), label=document.createElement('h3'),name=document.createElement('bdi'),meta=document.createElement('p');
        name.dir='auto';name.textContent=device.name||'پاستاکد';label.append(name);identity.append(label,meta);identity.className='device-identity';
        const expired=new Date(device.expires_at).getTime()<Date.now();
        const state=document.createElement('span');state.className='device-state';state.dataset.active=String(!expired&&!device.revoked_at);
        state.textContent=device.revoked_at?'قطع‌شده':expired?'منقضی‌شده':'فعال';
        meta.append(device.device_client_id==='paastacode-deploy'?'انتشار پروژه':'مدل و گفتگو',state);
        if(device.current){const current=document.createElement('span');current.className='device-current';current.textContent='همین اتصال';meta.append(current);}
        const detail=document.createElement('dl');detail.className='device-dates';
        for(const [label,value] of [['آخرین استفاده',device.last_used_at],['پایان اعتبار',device.expires_at]]){
          const group=document.createElement('div'),term=document.createElement('dt'),data=document.createElement('dd');
          term.textContent=label;data.textContent=date(value);group.append(term,data);detail.append(group);
        }
        const revoke=document.createElement("button");revoke.type="button";revoke.textContent="قطع اتصال";revoke.className="danger-action";revoke.disabled=!!device.revoked_at||expired;
        revoke.onclick=()=>run(revoke,async()=>{
          const confirm=revokeDialog;document.getElementById("device-revoke-name").textContent=device.name;confirm.returnValue="cancel";
          const accepted=await new Promise(resolve=>{confirm.addEventListener("close",()=>resolve(confirm.returnValue==="revoke"),{once:true});confirm.showModal();});
          if(!accepted||viewGeneration!==getGeneration())return;
          const result=await api("devices?id="+encodeURIComponent(device.id),"DELETE");
          if(result.current){dialog.closest('#sidebar-settings')?.close();dialog.close();await onCurrentRevoked();}
          else await load();
          notice(result.warning||"اتصال قطع شد. گفتگوهای حساب و فایل‌های پروژه باقی می‌مانند.",!!result.warning);
        });
        row.prepend(icon('devices'));row.append(identity,detail,revoke);list.append(row);
      }
    }finally{list.setAttribute("aria-busy","false");}
  }
  open.onclick=()=>run(open,async()=>{viewGeneration=getGeneration();dialog.showModal();await load();});refresh.onclick=()=>run(refresh,load);
  document.getElementById("devices-close").onclick=()=>dialog.close("cancel");
  return {update(state){open.disabled=!state.connected||state.features?.deviceManagement!==true;}};
}
