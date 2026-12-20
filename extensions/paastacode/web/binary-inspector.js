import {inspectLocalBinary,binaryHashLimit} from "./binary-metadata.js";
import {setSpecialtyStatus} from "./specialty-controls.js";

const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn");
const el=(tag,text,classes)=>{
  const node=document.createElement(tag);if(text!=null)node.textContent=text;
  if(classes)node.className=classes;return node;
};
const button=(text,classes="pa-context-action")=>{const node=el("button",text,classes);node.type="button";return node;};
const hint=text=>el("p",text,"pa-context-helper");
export function mountBinaryInspector({icon}={}){
  const dialog=el("dialog",null,"pa-context-dialog pa-binary");
  dialog.dir="rtl";
  const heading=el("header",null,"pa-context-head"),title=el("h2","بررسی فایل باینری"),close=button(null,"pa-context-close");
  title.id="pa-binary-title";dialog.setAttribute("aria-labelledby",title.id);
  close.setAttribute("aria-label","بستن");
  if(typeof icon==="function")close.append(icon("close"));else close.textContent="×";
  close.onclick=()=>dialog.close();
  heading.append(title,close);
  const body=el("div",null,"pa-context-body"),file=el("input"),pick=button("انتخاب فایل");
  file.type="file";file.hidden=true;file.tabIndex=-1;
  pick.onclick=()=>{file.value="";file.click();};
  const status=hint("");status.setAttribute("role","status");status.classList.add("pa-specialty-status");
  const content=el("div",null,"pa-binary-output");
  body.append(hint("قالب، معماری و اثرانگشت فایل ساخت خودت یا فایلی را که مجوز بررسی‌اش را داری ببین. فایل اجرا، آپلود یا به مدل فرستاده نمی‌شود."),
    file,status,content);
  const tile=el("section",null,"pa-binary-file-tile"),tileText=el("div");
  tileText.append(el("h3","فایل روی همین دستگاه"),hint("فقط مشخصات فایل خوانده می‌شود؛ اجرا یا ارسال نمی‌شود."));
  tile.append(tileText,pick);body.insertBefore(tile,status);
  dialog.append(heading,body);document.body.append(dialog);
  let previous=null,ticket=0;
  dialog.addEventListener("close",()=>{if(dialog.open)return;ticket++;file.value="";content.replaceChildren();status.textContent="";previous?.focus({preventScroll:true});});
  file.addEventListener("change",async()=>{
    const chosen=file.files?.[0];if(!chosen)return;
    const mark=++ticket;
    content.replaceChildren();setSpecialtyStatus(status,"در حال خواندن مشخصات…","running");
    try{
      const data=await inspectLocalBinary(chosen);
      if(mark!==ticket||!dialog.open)return;
      const label=el("bdi",chosen.name,"pa-binary-filename"),list=el("dl",null,"aura-kv");
      const add=(name,value,ltr=false)=>{
        const term=el("dt",name),item=el("dd");
        if(ltr){const valueNode=el("bdi",value);valueNode.dir="ltr";item.append(valueNode);}else item.textContent=value;
        list.append(term,item);
      };
      add("قالب",data.format,true);
      add("معماری",data.architecture??"مشخص نیست",!!data.architecture);
      if(data.bits!=null)add("پهنای قالب",fmt.format(data.bits)+" بیت");
      if(data.sections!=null)add("تعداد بخش‌ها",fmt.format(data.sections));
      if(data.variants!=null)add("تعداد نسخه‌های معماری",fmt.format(data.variants));
      add("اندازه",fmt.format(data.size)+" بایت");
      content.append(label,list);
      if(data.sha256){
        const hash=el("section",null,"pa-binary-hash"),value=el("code",data.sha256);
        value.dir="ltr";hash.append(el("strong","SHA-256"),value);content.append(hash);
      }else if(data.size>binaryHashLimit)content.append(hint("برای فایل‌های بزرگ‌تر از 16 MiB فقط مشخصات سربرگ خوانده می‌شود."));
      else content.append(hint("محاسبهٔ اثرانگشت در این محیط در دسترس نیست."));
      setSpecialtyStatus(status,"مشخصات آماده است.","done");
    }catch(error){
      if(mark!==ticket||!dialog.open)return;
      setSpecialtyStatus(status,({unsupported:"این قالب پشتیبانی نمی‌شود. فایل PE، ELF، Mach-O یا WebAssembly انتخاب کن.",
        malformed:"سربرگ فایل ناقص است یا با اندازهٔ فایل سازگار نیست.",
        "header-limit":"سربرگ کامل در محدودهٔ خواندن محلی نبود."})[error?.code]||"خواندن فایل ممکن نبود.","failed");
    }finally{
      if(mark===ticket)file.value="";
    }
  });
  return {open(){
    if(!dialog.open){ticket++;file.value="";content.replaceChildren();status.textContent="";previous=document.activeElement;dialog.showModal();}
    pick.focus({preventScroll:true});
  }};
}
