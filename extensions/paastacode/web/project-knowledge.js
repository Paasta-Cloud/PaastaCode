globalThis.PaastaKnowledgeUI=({api,button,exportText,renderMarkdown,makeIcon})=>{
  const node=(tag,text,className)=>Object.assign(document.createElement(tag),{textContent:text||'',...(className?{className}:{})});
  const action=(text,symbol)=>{const control=node('button',text);control.type='button';if(makeIcon&&symbol)control.prepend(makeIcon(symbol));return control;};
  const dialog=node('dialog','','knowledge-dialog');dialog.setAttribute('aria-label','دانش پروژه');
  const heading=node('div','','dialog-heading'),title=node('h2','دانش پروژه'),close=action('بازگشت','close');
  heading.append(title,close);
  const scope=node('p','یادداشت‌های این پروژه به درخواست‌های بعدی اضافه می‌شن. کلید یا رمز ننویس.','knowledge-scope');
  const provenance=node('p','', 'knowledge-meter');
  const form=node('form'),label=node('label','یادداشت‌های پروژه'),editor=node('textarea');
  editor.id='knowledge-content';editor.dir='auto';editor.rows=10;editor.maxLength=16384;editor.spellcheck=false;editor.placeholder='مثلاً: برای بررسی ورود، اول تست‌های مسیر حساب را اجرا کن.';label.htmlFor=editor.id;
  const modeBar=node('div','','knowledge-modes'),edit=action('ویرایش','edit'),view=action('پیش‌نمایش','book');
  modeBar.setAttribute('role','group');modeBar.setAttribute('aria-label','نمای یادداشت');
  modeBar.append(edit,view);
  const bar=node('div','','knowledge-workbar');bar.append(label,modeBar);
  const snippetBar=node('div','','knowledge-snippets');snippetBar.setAttribute('role','group');snippetBar.setAttribute('aria-label','افزودن بخش به یادداشت');
  const templates=[
    ['ساختار پروژه','## ساختار پروژه\n- بخش‌های اصلی و مسیر فایل‌ها:\n- نقطهٔ شروع اجرا:\n'],
    ['قواعد کار','## تصمیم‌ها و محدودیت‌ها\n- ترجیح‌ها و قراردادهای مهم:\n- چیزهایی که نباید تغییر کنند:\n'],
    ['دستورهای تست','## دستورهای تست\n- اجرای تست:\n- سناریوهای مهم برای بازبینی:\n']
  ];
  const snippetButtons=templates.map(([name,text])=>{
    const control=action(name,'plus');control.onclick=()=>addTemplate(text);snippetBar.append(control);return control;
  });
  const preview=node('div','','knowledge-preview');preview.dir='auto';preview.hidden=true;
  const status=node('p','','knowledge-status');status.role='status';status.id='knowledge-status';
  const meter=node('small','','knowledge-meter');meter.id='knowledge-meter';
  editor.setAttribute('aria-describedby',meter.id);
  const remote=node('details','','knowledge-conflict'),remoteTitle=node('summary','مقایسه با نسخهٔ تازه'),remoteText=node('pre');
  remote.hidden=true;remoteText.dir='auto';
  const acknowledge=action('نسخهٔ تازه را دیدم؛ پیش‌نویس من بماند','check');
  remote.append(remoteTitle,remoteText,acknowledge);
  const actions=node('div','','knowledge-actions');
  const save=action('ذخیرهٔ دانش پروژه','save'),reload=action('دریافت نسخهٔ تازه','update'),download=action('خروجی Markdown','deploy');
  save.type='submit';save.className='primary';actions.append(save,reload,download);
  const foot=node('footer','','knowledge-foot');foot.append(meter,actions);
  form.append(bar,snippetBar,editor,preview,remote,status,foot);dialog.append(heading,scope,provenance,form);document.body.append(dialog);
  const encoder=new TextEncoder(),fa=new Intl.NumberFormat('fa-IR-u-nu-latn');
  let snapshot=null,epoch=0,busy=false,previewMode=false,conflict=false,settingsTabs,loadingTabs;
  const message=(text,error=false)=>{status.textContent=text;status.classList.toggle('message-error',error);};
  function showPreview(){
    preview.replaceChildren();
    if(!editor.value.trim()){preview.textContent='یادداشتی برای پیش‌نمایش نیست.';return;}
    if(renderMarkdown)renderMarkdown(preview,editor.value);else preview.append(node('pre',editor.value));
  }
  function update(){
    const origin=snapshot?.provenance,date=origin?.updatedAt?new Date(origin.updatedAt):null;
    provenance.hidden=!snapshot?.content||!origin;
    provenance.textContent=date&&Number.isFinite(date.valueOf())?'یادداشت محلی همین حساب و پروژه · '+new Intl.DateTimeFormat('fa-IR-u-nu-latn',{dateStyle:'short',timeStyle:'short'}).format(date):'یادداشت محلی همین حساب و پروژه';
    const bytes=encoder.encode(editor.value).byteLength,limit=snapshot?.limit||16384,dirty=!!snapshot&&editor.value!==snapshot.content;
    meter.textContent=fa.format(Math.round(bytes/1024*10)/10)+' از '+fa.format(limit/1024)+' کیلوبایت'+(dirty?' · ذخیره نشده':'');
    meter.dataset.over=String(bytes>limit);
    save.disabled=busy||!snapshot||!dirty||conflict||bytes>limit||editor.value.includes('\0');
    reload.disabled=busy;download.disabled=busy||!editor.value.trim();
    snippetButtons.forEach(control=>{control.disabled=busy;});acknowledge.disabled=busy;
    if(previewMode)showPreview();
  }
  function chooseMode(next){
    if(previewMode!==next)dialog.setAttribute("data-knowledge-tab-motion","");
    previewMode=next;preview.hidden=!next;editor.hidden=next;snippetBar.hidden=next;
    edit.setAttribute('aria-pressed',String(!next));view.setAttribute('aria-pressed',String(next));settingsTabs?.update();update();
  }
  function addTemplate(text){
    if(encoder.encode(editor.value+text).byteLength>(snapshot?.limit||16384)-2){message('بخش جدید جا نمی‌شود؛ اول یادداشت را کوتاه کن.',true);return;}
    const pos=editor.selectionEnd??editor.value.length;
    const prefix=pos>0&&!editor.value.slice(0,pos).endsWith('\n\n')?'\n\n':'';
    editor.setRangeText(prefix+text,pos,pos,'end');editor.focus();update();
    message('بخش به پیش‌نویس اضافه شد؛ هنوز ذخیره نشده.');
  }
  editor.addEventListener('input',update);edit.onclick=()=>chooseMode(false);view.onclick=()=>chooseMode(true);
  acknowledge.onclick=()=>{
    conflict=false;remote.hidden=true;remote.open=false;update();
    message('پیش‌نویس حفظ شد؛ فقط با زدن ذخیره جای نسخهٔ قبلی را می‌گیرد.');
  };
  async function load(){
    const generation=epoch,original=editor.value,prior=snapshot,wasDirty=prior&&original!==prior.content;
    busy=true;update();message('در حال دریافت دانش پروژه…');
    try{
      const value=await api('knowledge');if(generation!==epoch)return;snapshot=value;
      if(wasDirty||editor.value!==original||(!prior&&editor.value&&editor.value!==value.content)){
        conflict=editor.value!==value.content&&(prior?prior.revision!==value.revision||conflict:!!value.content);
        remoteText.textContent=value.content||'نسخهٔ ذخیره‌شده خالی است.';remote.hidden=!conflict;
        message('نسخهٔ تازه دریافت شد؛ متن شما حفظ شده است.'+(conflict?' قبل از ذخیره، نسخه‌ها را مقایسه کن.':''));
      }else{
        editor.value=value.content;conflict=false;remote.hidden=true;remote.open=false;
        message(value.content?'':'از یک بخش آماده شروع کن یا مستقیم بنویس.');
      }
    }catch(error){if(generation===epoch)message(error.message,true);}
    finally{if(generation===epoch){busy=false;update();}}
  }
  button.onclick=()=>{
    dialog.showModal();void load();
    if(!settingsTabs&&!loadingTabs&&location.protocol.startsWith('http')){
      edit.dataset.settingsSource='edit';view.dataset.settingsSource='preview';
      loadingTabs=import('/farsify-model-tabs.js').then(({mountSettingsTabs})=>
        mountSettingsTabs(modeBar,()=>previewMode?'preview':'edit',id=>(id==='preview'?view:edit).click())
      ).then(mount=>{settingsTabs=mount;}).catch(()=>{}).finally(()=>{loadingTabs=null;});
    }
  };
  close.onclick=()=>dialog.close();reload.onclick=()=>void load();
  form.onsubmit=async event=>{
    event.preventDefault();if(save.disabled)return;
    const generation=epoch,content=editor.value;busy=true;update();message('در حال ذخیره…');
    try{
      const value=await api('knowledge','POST',{content,revision:snapshot.revision});if(generation!==epoch)return;
      snapshot=value;conflict=false;remote.hidden=true;remote.open=false;
      message(editor.value===value.content?'ذخیره شد؛ از درخواست بعدی استفاده می‌شود.':'ذخیره شد؛ متن تازه‌تری هنوز در پیش‌نویس داری.');
    }catch(error){if(generation===epoch)message(error.message,true);}
    finally{if(generation===epoch){busy=false;update();}}
  };
  download.onclick=async()=>{try{if(exportText)await exportText(editor.value);else{const url=URL.createObjectURL(new Blob([editor.value],{type:'text/markdown;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='PROJECT-KNOWLEDGE.md';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch(error){message(error.message,true);}};
  chooseMode(false);
  return {clear(){epoch++;snapshot=null;busy=false;conflict=false;editor.value='';remoteText.textContent='';remote.hidden=true;remote.open=false;dialog.close();message('');chooseMode(false);}};
};
