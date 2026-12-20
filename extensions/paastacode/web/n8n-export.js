// Keep this browser-side and data-minimizing: export only structure and safe enums.
const modes={parallel:"شاخه‌های مستقل",sequence:"ترتیبی",review:"بازبینی"};
const endpoint="https://console.paasta.cloud/api/ai/v1/chat/completions";
const nodeTypes={trigger:"manualTrigger",schedule:"scheduleTrigger",note:"stickyNote",set:"set",merge:"merge",ai:"httpRequest"};

// Official n8n Schedule Trigger schema, version 1.2:
 // https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Schedule/ScheduleTrigger.node.ts
const timezones={tehran:"Asia/Tehran",utc:"Etc/UTC"};
export function buildN8nWorkflow({mode="parallel",members,model,schedule=null}={}){
  if(schedule!==null&&(!schedule||typeof schedule!=="object"||!Object.hasOwn(timezones,schedule.zone)||
    !Number.isInteger(schedule.hour)||schedule.hour<0||schedule.hour>23||!Number.isInteger(schedule.minute)||schedule.minute<0||schedule.minute>59))
    throw Error("ساعت یا منطقهٔ زمانی نامعتبر است.");
  const modelId=typeof model==="string"&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,40}\/[A-Za-z0-9][A-Za-z0-9._:-]{0,110}$/.test(model)
    ?model:"REPLACE_WITH_PAASTA_MODEL";
  if(!Object.hasOwn(modes,mode)||!Array.isArray(members)||members.length<2||members.length>6)
    throw Error("برای خروجی n8n یک شیوهٔ معتبر و 2 تا 6 مرحله لازم است.");
  const kinds=members.map(member=>!member?.kind||member.kind==="agent"?"agent":"manual");
  if(mode==="review"&&kinds.at(-1)!=="agent")throw Error("آخرین مرحلهٔ بازبینی باید ایجنت باشد.");
  const nodes=[],connections={};
  function node(kind,name,version,position,parameters,extra={}){
    nodes.push({id:"f4f28c54-e11e-470f-9211-"+String(nodes.length+1).padStart(12,"0"),name,type:"n8n-nodes-base."+nodeTypes[kind],typeVersion:version,position,parameters,...extra});
    return name;
  }
  function link(from,to,index=0){
    (connections[from]??={main:[[]]}).main[0].push({node:to,type:"main",index});
  }
  const start=schedule?node("schedule","Daily start",1.2,[0,0],{
    rule:{interval:[{field:"days",daysInterval:1,triggerAtHour:schedule.hour,triggerAtMinute:schedule.minute}]}
  }):node("trigger","Manual start",1,[0,0],{});
  node("note","Setup & limits",1,[0,-295],{width:635,height:255,color:5,
    content:[
      ...(schedule?["شروع روزانه بعد از انتشار دستی در n8n اجرا می‌شود. فایل خروجی غیرفعال است."]:[]),
      "### پاستاکد → n8n | "+modes[mode],
      "این خروجی فقط ساختار را منتقل می‌کند. نام‌ها، درخواست‌ها، فایل‌ها و توکن‌ها منتقل نشده‌اند.",
      "مرحلهٔ متنی HTTP خاموش است. برای استفاده، در n8n یک Credential از نوع Header Auth بسازید (Authorization: Bearer …)، مدل و متن نمونه را عوض کنید و مرحلهٔ موردنظر را فعال کنید. کلید را داخل JSON نگذارید.",
      "این فایل به MCP، اجرای دستور، ارسال پیام یا انتشار وصل نمی‌شود. نتیجهٔ مراحل قبلی خودکار وارد متن مرحلهٔ بعد نمی‌شود.",
      "اجرای دستیِ گام فعال ممکن است هزینه داشته باشد. ترتیب شاخه‌ها تابع نسخه و تنظیمات n8n است."
    ].join("\n\n")});
  function stage(index,x,y){
    const number=index+1,kind=kinds[index];
    const label=mode==="review"&&index===kinds.length-1?"Review · "+number:"Stage · "+number;
    const mark=node("set",label,3.4,[x,y],{
      assignments:{assignments:[{id:"f4f28c54-e11e-470f-9212-"+String(number).padStart(12,"0"),name:"paasta_stage_"+number,value:kind==="agent"?"text-only draft":"manual review only",type:"string"}]},
      includeOtherFields:true,options:{}
    });
    if(kind!=="agent"){
      node("note","Manual step notice · "+number,1,[x,y+72],{width:235,height:90,color:7,content:"مرحلهٔ بیرونی منتقل نشده؛ ابزار، دسترسی و اجرای آن را جداگانه بررسی کنید."});
      return {entry:mark,output:mark};
    }
    const ai=node("ai","Optional Paasta text · "+number,4.2,[x+230,y],{
      method:"POST",url:endpoint,authentication:"genericCredentialType",genericAuthType:"httpHeaderAuth",
      sendBody:true,contentType:"json",specifyBody:"json",
      jsonBody:JSON.stringify({model:modelId,messages:[{role:"user",content:"متن نمونه است؛ پیش از اجرا با درخواست خودتان جایگزین کنید."}],max_tokens:400,stream:false}),
      options:{timeout:60000,redirect:{redirect:{followRedirects:false}}}
    },{disabled:true,executeOnce:mode==="review"&&index===kinds.length-1});
    link(mark,ai);
    return {entry:mark,output:ai};
  }
  if(mode==="sequence"){
    let prior=start;
    kinds.forEach((_kind,i)=>{const step=stage(i,230+i*460,0);link(prior,step.entry);prior=step.output;});
  }else if(mode==="parallel"){
    kinds.forEach((_kind,i)=>link(start,stage(i,230,i*220).entry));
  }else{
    const branches=kinds.slice(0,-1).map((_kind,i)=>{const step=stage(i,230,i*220);link(start,step.entry);return step.output;});
    const final=stage(kinds.length-1,branches.length>1?908:680,0);
    if(branches.length===1)link(branches[0],final.entry);
    else{
      const merge=node("merge","Wait for branches",3,[695,0],{mode:"append",numberInputs:branches.length});
      branches.forEach((branch,i)=>link(branch,merge,i));link(merge,final.entry);
    }
  }
  return {name:"PaastaCode · "+modes[mode],active:false,nodes,connections,settings:{executionOrder:"v1",...(schedule?{timezone:timezones[schedule.zone]}:{})}};
}
function saveN8nWorkflow(spec){
  const payload=buildN8nWorkflow(spec),url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)+"\n"],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download="paastacode-workflow.json";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  return true;
}

export function downloadN8nWorkflow(spec){
  // Validate once at the entry point; no data leaves the browser.
  buildN8nWorkflow(spec);
  if(document.querySelector("#n8n-export-options[open]"))return false;
  const make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el;};
  const dialog=make("dialog");dialog.id="n8n-export-options";dialog.setAttribute("aria-labelledby","n8n-export-title");
  const heading=make("h2","خروجی n8n");heading.id="n8n-export-title";
  const note=make("p","فایل خروجی غیرفعال است. حتی با زمان‌بندی، تا وقتی خودت آن را در n8n منتشر نکنی اجرا نمی‌شود. گره‌های اختیاری مدل هم خاموش می‌مانند.");
  const mode=make("select");mode.setAttribute("aria-label","نوع شروع");
  mode.append(new Option("شروع دستی","manual"),new Option("شروع روزانه","daily"));
  const label=make("label","نوع شروع");label.append(mode);
  const fields=make("div");fields.hidden=true;
  const time=make("input");time.type="time";time.value="09:00";time.required=true;time.dir="ltr";time.setAttribute("aria-label","ساعت روزانه");
  const zone=make("select");zone.setAttribute("aria-label","منطقهٔ زمانی");zone.append(new Option("تهران","tehran"),new Option("UTC","utc"));
  const t=make("label","ساعت روزانه");t.append(time);const z=make("label","منطقهٔ زمانی");z.append(zone);fields.append(t,z);
  mode.onchange=()=>{fields.hidden=mode.value!=="daily";};
  const status=make("p");status.setAttribute("role","status");
  const actions=make("div");actions.className="dialog-actions";
  const cancel=make("button","انصراف"), download=make("button","دانلود JSON");
  cancel.type=download.type="button";download.className="primary";
  cancel.onclick=()=>dialog.close();
  download.onclick=()=>{
    try{
      let schedule=null;
      if(mode.value==="daily"){
        if(!/^\d{2}:\d{2}$/.test(time.value))throw Error("ساعت معتبر وارد کن.");
        const [hour,minute]=time.value.split(":").map(Number);schedule={hour,minute,zone:zone.value};
      }
      saveN8nWorkflow({...spec,schedule});dialog.close();
    }catch(error){status.textContent=error.message;}
  };
  actions.append(cancel,download);dialog.append(heading,note,label,fields,status,actions);
  const opener=document.activeElement;
  dialog.addEventListener("close",()=>{dialog.remove();opener?.focus?.({preventScroll:true});},{once:true});
  document.body.append(dialog);dialog.showModal();mode.focus();
  return true;
}
