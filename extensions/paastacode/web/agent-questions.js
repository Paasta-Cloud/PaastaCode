import {uiText,uiLocale} from "./locale.js";
export function agentQuestions(anchor,{api,refresh,icon}){
  const area=document.createElement("div");
  area.className="agent-question-area";
  area.hidden=true;
  anchor.after(area);
  let signature="",scope=0;
  const submitted=new Set(),radioMounts=new Set();
  const make=(tag,cls,label)=>{
    const node=document.createElement(tag);if(cls)node.className=cls;if(label!=null)node.textContent=label;return node;
  };
  function render(items=[],generation=scope){
    if(scope!==generation){scope=generation;submitted.clear();signature="";}
    const current=items.filter(item=>!submitted.has(item.id));
    const key=JSON.stringify(current);
    if(signature===key)return;
    for(const mount of radioMounts)mount.unmount();radioMounts.clear();
    signature=key;area.replaceChildren();area.hidden=!current.length;
    for(const request of current){
      const form=make("form","agent-question chat-surface"),header=make("h3","",uiText("سؤال ایجنت"));
      header.prepend(icon("chat"));
      const head=make("div","agent-question-head"),counter=make("span","agent-question-counter");
      head.append(header,counter);form.append(head);
      const meter=make("progress","agent-question-progress");
      meter.setAttribute("aria-label",uiText("پیشرفت پاسخ‌ها"));form.append(meter);
      const fields=[],ownedMounts=[];
      const blocked=request.questions.some(q=>q.blocked===true);
      for(const [index,q] of request.questions.entries()){
        if(blocked&&!q.blocked)continue;
        const group=make("fieldset","agent-question-group"),legend=make("legend","",q.text);
        legend.dir="auto";legend.tabIndex=-1;group.append(legend);
        if(q.multiple&&q.options.length)group.append(make("small","agent-question-hint",uiText("چند انتخاب ممکن است")));
        const choices=make("div","agent-question-choices"),optionInputs=[];
        for(const [pos,option] of q.options.entries()){
          const label=make("label","agent-question-choice"),input=make("input");
          input.type=q.multiple?"checkbox":"radio";input.name="q"+index;input.value=option.label;
          input.id=request.id+"-"+index+"-"+pos;
          const copy=make("span"),title=make("bdi","",option.label);title.dir="auto";copy.append(title);
          if(option.description){const desc=make("small","",option.description);desc.dir="auto";copy.append(desc);}
          label.append(input,copy);choices.append(label);optionInputs.push(input);
        }
        if(optionInputs.length)group.append(choices);
        const custom=q.custom?make("input","agent-question-custom"):null;
        if(custom){
          custom.type="text";custom.dir="auto";custom.placeholder=optionInputs.length?uiText("پاسخ خودت (اختیاری)"):uiText("پاسخت رو بنویس");custom.setAttribute("aria-label","پاسخ متنی: "+q.text);
          custom.maxLength=1000;custom.autocomplete="off";
          if(optionInputs.length){
            const own=make("details","agent-question-own"),toggle=make("summary");
            const chevron=document.createElementNS("http://www.w3.org/2000/svg","svg");
            const line=document.createElementNS(chevron.namespaceURI,"path");
            chevron.setAttribute("viewBox","0 0 16 16");chevron.setAttribute("aria-hidden","true");chevron.setAttribute("focusable","false");
            line.setAttribute("d","m4 6 4 4 4-4");line.setAttribute("fill","none");line.setAttribute("stroke","currentColor");line.setAttribute("stroke-width","1.5");line.setAttribute("stroke-linecap","round");line.setAttribute("stroke-linejoin","round");
            chevron.append(line);toggle.append(make("span","",uiText("پاسخ دلخواه")),chevron);
            own.append(toggle,custom);group.append(own);
            own.addEventListener("toggle",()=>{if(own.open)custom.focus({preventScroll:true});});
          }else group.append(custom);
          custom.oninput=()=>{if(!q.multiple&&custom.value.trim())for(const item of optionInputs)item.checked=false;update();};
          for(const input of optionInputs)input.onchange=()=>{if(!q.multiple&&input.checked)custom.value="";update();};
        }else for(const input of optionInputs)input.onchange=update;
        const field={group,legend,custom,optionInputs};
        form.append(group);fields.push(field);
        if(!q.multiple&&optionInputs.length){
          const host=make("div","agent-question-original-options");host.hidden=true;choices.after(host);
          import("./farsify-activity.js").then(({mountFarsifyQuestionRadios})=>{
            if(!host.isConnected||choices.contains(document.activeElement))return;
            const labels=q.options.map((option,i)=>({id:String(i+1),label:option.label,description:option.description||""}));
            const selection=()=>String(optionInputs.findIndex(input=>input.checked)+1);
            const mount=mountFarsifyQuestionRadios(host,{label:q.text,labels,value:selection(),onChange:value=>{
              if(busy||group.disabled)return;
              const selected=optionInputs[Number(value)-1];
              for(const input of optionInputs)input.checked=input===selected;
              if(selected&&custom)custom.value="";
              update();
            }});
            const groupNode=host.querySelector('[role="radiogroup"]');
            if(!groupNode){mount.unmount();return;}
            radioMounts.add(mount);ownedMounts.push(mount);field.refresh=()=>mount.update(selection());
            choices.hidden=true;host.hidden=false;
            host.addEventListener("keydown",event=>{
              if(!["ArrowLeft","ArrowRight"].includes(event.key)||getComputedStyle(host).direction!=="rtl")return;
              const radios=[...host.querySelectorAll('button[role="radio"]:not([hidden])')],index=radios.indexOf(event.target);
              if(index<0||radios[index].matches(":disabled"))return;
              event.preventDefault();event.stopPropagation();
              const other=radios[(index+(event.key==="ArrowLeft"?1:-1)+radios.length)%radios.length];
              other.focus();other.click();
            },true);
          }).catch(()=>{});
        }
      }
      const actions=make("div","agent-question-actions"),navigation=make("div","agent-question-navigation");
      const advance=make("button","agent-question-advance",uiText("ارسال پاسخ")),back=make("button","agent-question-back",uiText("قبلی"));
      const skip=make("button","agent-question-skip",uiText("رد کردن سؤال")),status=make("p","agent-question-status");
      const note=make("small","agent-question-safety",uiText("رمز عبور، توکن و کد ورود را در چت وارد نکنید."));
      if(blocked)skip.textContent=uiText("رد کردن درخواست و ادامه");
      const wizard=!blocked&&fields.length>1;
      counter.hidden=meter.hidden=!wizard;
      meter.max=Math.max(1,fields.length);
      status.setAttribute("role","status");
      advance.type="submit";back.type=skip.type="button";
      navigation.append(back,advance);actions.append(skip,navigation);form.append(note,actions,status);area.append(form);
      let busy=false,step=0;
      const answers=()=>fields.map(({custom,optionInputs})=>[...optionInputs.filter(x=>x.checked).map(x=>x.value),...(custom?.value.trim()?[custom.value.trim()]:[])]);
      function update(){
        const last=step===fields.length-1,rows=answers();
        fields.forEach((field,index)=>{field.group.hidden=index!==step;field.refresh?.();});
        note.hidden=blocked||!fields[step]?.custom;
        advance.hidden=blocked;
        advance.textContent=last?uiText("ارسال پاسخ"):uiText("بعدی");
        advance.disabled=blocked||busy||!(last?rows.every(row=>row.length>0):rows[step]?.length>0);
        back.hidden=blocked||step===0;
        back.disabled=busy;
        skip.disabled=busy;
        if(wizard){
          counter.textContent=uiLocale()==="en"?`Step ${step+1} of ${fields.length}`:`مرحله ${step+1} از ${fields.length}`;
          meter.value=step+1;
        }
      }
      function go(next){
        if(busy||next<0||next>=fields.length)return;
        step=next;status.textContent="";update();fields[step].legend.focus();
      }
      update();
      async function reply(reject){
        if(busy||!reject&&(step!==fields.length-1||advance.disabled))return;
        busy=true;update();for(const field of fields)field.group.disabled=true;
        const submittedScope=scope;
        status.textContent="";
        try{
          await api("question","POST",{id:request.id,reject,...(!reject&&{answers:answers()})});
          if(submittedScope!==scope)return;
          submitted.add(request.id);for(const mount of ownedMounts)if(radioMounts.delete(mount))mount.unmount();
          for(const field of fields)field.refresh=null;form.remove();if(!area.children.length)area.hidden=true;
          await refresh();
        }catch(error){
          if(submittedScope===scope&&!error.stale)status.textContent=error.message||uiText("پاسخ ثبت نشد. دوباره تلاش کن.");
        }finally{busy=false;for(const field of fields)field.group.disabled=false;update();}
      }
      form.onsubmit=event=>{
        event.preventDefault();
        if(advance.disabled)return;
        if(step<fields.length-1)go(step+1);
        else void reply(false);
      };
      back.onclick=()=>go(step-1);
      skip.onclick=()=>void reply(true);
    }
  }
  return {render,setScope(generation){if(scope!==generation)render([],generation);}};
}
