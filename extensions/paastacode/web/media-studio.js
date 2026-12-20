import {studioText,uiLocale} from "./locale.js";
import {providerBadge} from "./provider-marks.js";
import {labelDialog,icon,statusMark} from './components.js';
import {mountReactTabs} from './react-controls.js';
const tariffNumber=new Intl.NumberFormat('en-US',{maximumFractionDigits:8});
const publicGroups={
  'named-vector':'برداری (Vector)', 'named-panorama':'پانوراما', 'named-preview':'پیش‌نمایش (Preview)',
  'named-lite':'نسخهٔ سبک (Lite / Mini)', 'named-fast':'نسخهٔ سریع (Flash / Fast / Turbo)',
  'named-pro':'نسخهٔ ویژه (Pro / Prime / Max)', 'named-utility':'نسخهٔ Utility',
  'published-other':'بدون برچسب نسخه'
};
const unitsText=(unit,quantity)=>uiLocale()==='en'?unit+(quantity===1?'':'s'):({image:'تصویر',second:'ثانیه',frame:'فریم'})[unit];
const moneyNumber=n=>n>0&&n<1e-8?studioText('کمتر از ')+tariffNumber.format(1e-8):tariffNumber.format(n);
const el=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text||'',...(cls?{className:cls}:{})});
function button(name,action){const b=el('button',name);b.type='button';b.onclick=action;return b;}
function field(name,input){const label=el('label');input.setAttribute('aria-label',name);label.append(el('span',name),input);return label;}
function mediaIcon(kind){
  if(kind!=="video")return icon("media");
  const symbol=icon("media");
  symbol.firstElementChild.setAttribute("d","M3 6h12v12H3z M15 10l6-3v10l-6-3");
  return symbol;
}
function withIcon(node,symbol){node.prepend(symbol);return node;}
let currentStudio;
export function openMediaStudio({owner,request,content,signIn}){
  if(currentStudio?.open)return;
  const page=currentStudio=el('dialog');page.id='media-studio-page';
  const heading=el('h2',studioText('استودیو'));
  const status=el('p','','media-studio-status');status.setAttribute('role','status');
  const header=el('header','', 'dialog-heading'), copy=el('div','','media-studio-heading');
  const headingText=el('div','','media-studio-heading-copy');
  headingText.append(heading,el('small',studioText('میز کار تصویر و ویدیو')));const studioMark=el('span','','media-studio-brand-mark');const studioGlyph=mediaIcon('image');studioGlyph.firstElementChild.setAttribute('d','M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z M19 15v6 M16 18h6 M4 3v4 M2 5h4');studioMark.append(studioGlyph);copy.append(studioMark,headingText);
  const back=withIcon(button(studioText('بازگشت'),()=>page.close()),icon('close'));back.id='media-studio-back';
  const headerActions=el('div','','media-studio-header-actions');headerActions.append(back);header.append(copy,headerActions);
  const destinations=el('nav','','media-studio-actions media-docs');
  destinations.setAttribute('aria-label',studioText('مستندات و مدل‌های پاستا'));
  for(const [name,url] of [[studioText('مدل‌های تصویر پاستا'),'https://paasta.cloud/ai-api/image-api'],[studioText('مدل‌های ویدیوی پاستا'),'https://paasta.cloud/ai-api/video-api']]){
    const link=el('a',name);link.href=url;link.target='_blank';link.rel='noopener noreferrer';destinations.append(link);
  }
  page.append(header,status);document.body.append(page);labelDialog(page);
  window.paastaSidebarPage?.(page,'media-studio-open');
  page.showModal();
  if(!owner){
    const entry=el('section','','media-studio-stage media-studio-entry');
    entry.append(mediaIcon('image'),el('h3',studioText('تصویر یا ویدیو بساز')),el('p',studioText('برای شروع به حساب پاستا وارد شو.'),'muted'));
    if(signIn){
      const login=button(studioText('ورود با پاستا'),()=>{page.close();signIn();});
      login.className='primary';entry.append(login);
    }
    page.append(entry);
    page.addEventListener('close',()=>page.remove(),{once:true});return;
  }
  const keyName='paastacode-media-projects:'+owner;
  let projects=[];
  try{const saved=JSON.parse(localStorage.getItem(keyName)||'[]');if(Array.isArray(saved))projects=saved.slice(0,20);}catch{}
  const defaultProjectTitle='پروژهٔ جدید';
  const initial=()=>({id:crypto.randomUUID(),title:defaultProjectTitle,kind:'image',prompt:'',model:'',params:{},job:null});
  if(!projects.length)projects=[initial()];
  let project=projects[0],models=[],configured=false,loadingCatalog=false,busy=false,poll=0,blobUrl;
  const layout=el('div','','media-studio-layout'), left=el('section','','media-studio-compose'),right=el('section','','media-studio-preview');
  const title=el('input');title.maxLength=80;title.placeholder=studioText(defaultProjectTitle);
  const prompt=el('textarea');prompt.rows=4;prompt.maxLength=8000;
  const typeBar=el('div','','media-studio-types');
  const composeTitle=el('h3',studioText('ساخت'),'media-compose-title');
  const settingsHead=el('div','','media-studio-section-head');settingsHead.append(composeTitle,typeBar);
  const modePanel=el('div','','media-studio-mode-panel');
  let modeMotion;
  typeBar.dataset.reactSurface="media-mode";
  const typeItems=[['image',studioText('تصویر')],['video',studioText('ویدیو')]].map(([value,label])=>({
    value,label,icon:mediaIcon(value).firstElementChild.getAttribute("d")
  }));
  let modeControl=null,lastKindState="";
  function syncModeControl(){
    const state=project.kind+":"+busy;
    if(state===lastKindState)return;
    const props={items:typeItems,value:project.kind,label:studioText("نوع خروجی"),disabled:busy,onChange:chooseKind};
    if(modeControl)modeControl.update(props);
    else modeControl=mountReactTabs(typeBar,props);
    lastKindState=state;
  }
  const model=el('select'), params=el('div','','media-studio-params'), frameSlot=el('div','','media-studio-frame'), price=el('p','','media-studio-price');
  model.dataset.modelPicker='media';
  const modelField=field(studioText('مدل'),model);
  model.showMediaPricing=id=>openPriceDetails(id);
  model.renderProviderBadge=providerBadge;
  const advanced=el('details','','media-studio-advanced');
  advanced.append(el('summary',studioText('تنظیمات خروجی')),params);
  const output=el('div','','media-studio-output'), jobs=el('select'), history=el('select');
  let firstFrame,firstFrameUrl,estimate=null,currentQuote=null,latestJob=null;
  function clearFrame(){
    firstFrame=undefined;
    if(firstFrameUrl){URL.revokeObjectURL(firstFrameUrl);firstFrameUrl=undefined;}
  }
  history.setAttribute('aria-label',studioText('خروجی‌های حساب'));
  const key=el('input');key.type='password';key.autocomplete='off';key.spellcheck=false;key.dir='ltr';
  const setKey=button(studioText('ثبت کلید'),async()=>{
    if(!key.value.trim())return;
    setKey.disabled=true;
    try{await request('key','POST',{key:key.value.trim()});key.value='';await reload();if(configured)keybox.open=false;}
    catch(error){say(error.message);}
    finally{setKey.disabled=false;}
  });
  const removeKey=button(studioText('حذف کلید ذخیره‌شده'),async()=>{
    if(!window.confirm(studioText('کلید ذخیره‌شدهٔ رسانه از این برنامه حذف شود؟')))return;
    removeKey.disabled=true;
    try{await request('key','POST',{key:''});await reload();}
    catch(error){say(error.message);}
    finally{removeKey.disabled=false;}
  });
  const createKey=el('a',studioText('باز کردن کلیدهای AI پاستا در مرورگر'),'media-key-browser-link');
  createKey.href='https://console.paasta.cloud/ai/keys';createKey.target='_blank';createKey.rel='noopener noreferrer';
  const browserHelp=el('p',studioText('اگر دسترسی رسانه روی حساب فعال نیست، می‌توانی از کلید جداگانه استفاده کنی.'),'media-studio-scope-note');
  const keybox=el('details','','media-studio-connection'), connectionSummary=el('summary',studioText('اتصال به پاستا'));
  connectionSummary.prepend(el('span','','media-studio-indicator'));
  const reloadButton=button(studioText('تازه‌سازی مدل‌ها'),reload);destinations.append(reloadButton);
  const keyActions=el('div','','media-studio-actions');keyActions.append(setKey,removeKey);
  const keyPanel=el('div','','media-studio-key-panel');
  const scopeNote=el('p','','media-studio-scope-note');
  const manual=el('details','','media-studio-manual');manual.hidden=true;
  manual.append(el('summary',studioText('پیشرفته: کلید جداگانه')),field(studioText('کلید API رسانه'),key),keyActions);
  keyPanel.append(scopeNote,createKey,browserHelp,destinations,manual);
  keybox.append(connectionSummary,keyPanel);
  const generate=button(studioText('بررسی و شروع تولید'),review);generate.className='primary';
  const controls=el('div','','media-studio-actions');const connect=button(studioText('بررسی دسترسی تولید'),()=>{
    keybox.open=true;
    connectionSummary.focus();
    keybox.scrollIntoView({block:'nearest'});
  });
  connect.className="studio-access";
  controls.append(connect,generate);
  const priceDetails=button(studioText('جزئیات تعرفه و مصرف'),()=>openPriceDetails(model.value));priceDetails.className='media-price-launch';
  const dock=el('footer','','media-studio-dock'), priceSummary=el('div','','media-studio-pricing-summary');priceSummary.append(price,priceDetails);dock.append(priceSummary,controls);
  const projectTools=el('details','','media-studio-projects'), projectBar=el('div','','media-studio-actions'), currentProject=el('bdi','','media-studio-current-project');
  const newProject=withIcon(button(studioText('پروژهٔ جدید'),()=>{
    if(busy)return;
    project=initial();projects=[project,...projects].slice(0,20);save();paintProject();
  }),icon('plus'));
  projectBar.append(newProject);
  const projectGrid=el('div','','media-studio-project-grid');
  const switchProject=field(studioText('رفتن به پروژه'),jobs);switchProject.classList.add('media-studio-project-switch');
  projectGrid.append(switchProject,field(studioText('نام پروژهٔ فعلی'),title));
  const historyField=field(studioText('خروجی‌های قبلی'),history);historyField.classList.add('media-studio-history-field');
  const projectSummary=el('summary',studioText('پروژه‌ها و خروجی‌های قبلی'));projectSummary.append(currentProject);
  history.disabled=true;history.append(new Option(studioText('در حال بررسی…'),''));
  projectTools.append(projectSummary,projectBar,projectGrid,historyField);
  const previewHead=withIcon(el('h3',studioText('پیش‌نمایش')),icon('media'));
  const previewMeta=el('span','','media-studio-preview-meta');
  const previewHeader=el('div','','media-studio-section-head');previewHeader.append(previewHead,previewMeta);
  const promptField=field(studioText('چه چیزی بسازیم؟'),prompt);prompt.setAttribute('aria-label',studioText('پرامپت'));
  const ideas=el('div','','media-studio-ideas');ideas.append(el('span',studioText('پیشنهاد شروع'),'muted'));
  const examples=el("div","","studio-examples");
  for(const [name,subject] of [[studioText("طبیعت"),studioText("منظرهٔ کوهستان به سبک سینمایی در مه صبحگاهی")],[studioText("محصول"),studioText("عکس استودیویی محصول روی سطح سنگی با نور نرم")],[studioText("معماری"),studioText("نمای داخلی مدرن با نور طبیعی و متریال چوب")]]){
    const idea=button(name,()=>{
      const line=subject+(project.kind==="video"?studioText("، با حرکت آرام دوربین به جلو"):studioText("، با ترکیب دقیق و نور نرم"));
      prompt.setRangeText((prompt.value?"\n":"")+line,prompt.value.length,prompt.value.length,"end");
      prompt.dispatchEvent(new Event("input",{bubbles:true}));
      prompt.focus();
    });
    idea.title=subject;examples.append(idea);
  }
  ideas.append(examples);
  modelField.classList.add('media-studio-model-field');
  modePanel.append(promptField,ideas,modelField,frameSlot,advanced);
  left.append(settingsHead,modePanel);
  const usage=el('details','','media-studio-usage-guide');
  const usageLabel=el('summary',studioText('راهنمای راه‌اندازی و هزینه'));
  const instructions=el('ol');
  for(const text of [
    studioText('اگر دسترسی تولید نداری، در کنسول پاستا کلید AI متصل به کیف پول بساز و در «اتصال به پاستا ← پیشرفته: کلید جداگانه» ثبت کن. کلید را در گفتگو نفرست.'),
    studioText('تصویر یا ویدیو، مدل و پرامپت را انتخاب کن. اگر قاب اول لازم است: PNG، JPEG یا WebP تا ۱ مگابایت.'),
    studioText('در «بررسی و شروع تولید» مبلغ را ببین و تأیید کن. با هزینهٔ نامشخص، درخواست ارسال نمی‌شود.')
  ])instructions.append(el('li',text));
  const helpLinks=el('div','','media-studio-actions');
  for(const [label,url] of [
    [studioText('کلیدهای AI در کنسول پاستا'),'https://console.paasta.cloud/ai/keys'],
    [studioText('مستندات رسمی تصویر'),'https://paasta.cloud/docs/ai-api/images'],
    [studioText('مستندات رسمی ویدیو'),'https://paasta.cloud/docs/ai-api/videos']
  ]){
    const link=el('a',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';helpLinks.append(link);
  }
  usage.append(usageLabel,instructions,helpLinks);
  const extras=el('div','','media-studio-extras');extras.append(projectTools,usage);
  right.append(previewHeader,output);
  layout.append(left,right);headerActions.prepend(keybox);
  page.append(layout,dock,extras);
  const dockSize=typeof ResizeObserver==="function"?new ResizeObserver(()=>{
    if(page.open)page.style.setProperty("--studio-dock-clearance",Math.ceil(dock.getBoundingClientRect().height+14)+"px");
  }):null;
  dockSize?.observe(dock);

  function say(message){if(page.open)status.textContent=message;}
  let projectRevision=null, saveTimer, saving=Promise.resolve(), localEdits=false, conflicted=false;
  const selectViews=new Map();
  let selectBundle,selectSyncPending=false;
  function refreshSelects(){
    if(selectSyncPending)return;selectSyncPending=true;
    queueMicrotask(()=>{selectSyncPending=false;if(!page.open)return;
      for(const [native,view] of selectViews)if(!native.isConnected){view.unmount();selectViews.delete(native);}
      const targets=[jobs,history,...params.querySelectorAll('select')];
      selectBundle??=import('./farsify-activity.js').catch(()=>null);
      void selectBundle.then(api=>{
        if(!api?.mountFarsifyStudioSelect||!page.open)return;
        for(const native of targets){
          if(!page.contains(native))continue;
          if(selectViews.has(native)){selectViews.get(native).update();continue;}
          const host=el('span','','pc-studio-select');
          host.dataset.farsify='glide-select';native.after(host);
          try{
            const restore=document.activeElement===native;
            const view=api.mountFarsifyStudioSelect(host,native);
            selectViews.set(native,view);native.dataset.pcStudioSelectReplaced='true';native.hidden=true;
            if(restore)host.querySelector('[role=combobox]')?.focus({preventScroll:true});
          }catch{host.remove();}
        }
      });
    });
  }

  async function restore(){
    try{
      const data=await request('projects');if(!page.open)return;
      if(!Number.isSafeInteger(data.revision)||!Array.isArray(data.projects))return;
      projectRevision=data.revision;
      if(!localEdits&&data.projects.length){projects=data.projects;project=projects[0];paintProject();}
      else if(localEdits&&data.projects.length){conflicted=true;say(studioText('نسخهٔ دیگری از پروژه وجود دارد. برای جلوگیری از بازنویسی، استودیو را دوباره باز کن.'));}
      else if(localEdits)save();
    }catch{if(page.open)say(studioText('همگام‌سازی پروژه‌ها در دسترس نیست؛ پیش‌نویس فعلاً فقط در همین مرورگر می‌ماند.'));}
  }
  function save(){
    localEdits=true;
    try{localStorage.setItem(keyName,JSON.stringify(projects));}catch{}
    clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>persist().catch(error=>say(error.message)),500);
  }
  function persist(){
    clearTimeout(saveTimer);
    if(conflicted)return Promise.reject(new Error(studioText('پروژه تغییر کرده؛ برای جلوگیری از بازنویسی، استودیو را دوباره باز کن.')));
    if(projectRevision===null)return Promise.resolve();
    const snapshot=JSON.parse(JSON.stringify(projects));
    const task=saving.then(async()=>{
      if(conflicted)throw new Error(studioText('ذخیره متوقف شد. استودیو را دوباره باز کن.'));
      let data;
      try{data=await request('projects','POST',{revision:projectRevision,projects:snapshot});}
      catch(error){conflicted=true;throw new Error(error.message+studioText(' ذخیره متوقف شد؛ استودیو را دوباره باز کن.'));}
      if(!Number.isSafeInteger(data.revision))throw new Error(studioText('ذخیرهٔ پروژه تأیید نشد.'));
      projectRevision=data.revision;
    });
    saving=task.catch(()=>{});return task;
  }
  function lists(){jobs.replaceChildren(...projects.map(p=>new Option(p.title===defaultProjectTitle?studioText(defaultProjectTitle):p.title,p.id)));jobs.value=project.id;currentProject.textContent=project.title===defaultProjectTitle?'':project.title;currentProject.hidden=!currentProject.textContent;switchProject.hidden=projects.length<2;history.value=project.job||'';if(!history.value)history.selectedIndex=0;refreshSelects();}
  function edit(){project.title=title.value.trim()||defaultProjectTitle;project.prompt=prompt.value;save();lists();}
  title.onchange=edit;prompt.oninput=()=>{project.prompt=prompt.value;save();displayPrice();};
  jobs.onchange=()=>{if(busy){lists();return;}project=projects.find(p=>p.id===jobs.value)||project;paintProject();};
  function activeModel(){return models.find(m=>m.id===model.value&&m.kind===project.kind);}
  function availability(){
    const selected=activeModel();
    priceDetails.disabled=!selected;
    connect.hidden=configured||loadingCatalog;
    generate.disabled=busy||loadingCatalog||!configured||!selected||selected.executable===false||!prompt.value.trim()||estimate===null;
    newProject.disabled=jobs.disabled=busy;history.disabled=busy||history.options.length<2;
    model.disabled=busy||!models.some(item=>item.kind===project.kind);
    refreshSelects();
    syncModeControl();
  }
  const settings={duration:[studioText('مدت (ثانیه)'),'durations'],resolution:[studioText('وضوح'),'resolutions'],aspect_ratio:[studioText('نسبت تصویر'),'aspectRatios'],size:[studioText('ابعاد'),'sizes'],quality:[studioText('کیفیت'),'qualities']};
  function validParams(){
    const limits=activeModel()?.params||{}, values={};
    for(const [key,[,list]] of Object.entries(settings))if(limits[list]?.includes(project.params[key]))values[key]=project.params[key];
    if(limits.audioControl&&typeof project.params.generate_audio==='boolean')values.generate_audio=project.params.generate_audio;
    if(limits.seed&&project.params.seed!==undefined)values.seed=project.params.seed;
    if(limits.firstFrame&&firstFrame)values.firstFrame=firstFrame;
    return values;
  }
const standardImageId='google/gemini-2.5-flash-image:image';
const googleImagePricing='https://ai.google.dev/gemini-api/docs/pricing#gemini-2.5-flash-image';
const tokenRate=n=>Number.isFinite(n)&&n>=0;
function tokenTariff(m){
  if(!m||m.publicListing||m.pricing?.known)return null;
  const {inputTomanPerMillion:input,outputTomanPerMillion:output}=m.pricing||{};
  return tokenRate(input)||tokenRate(output)?{input,output}:null;
}
function standardImageEstimate(m,params={}){
  const rates=tokenTariff(m);
  if(m?.kind!=='image'||m.id!==standardImageId||!rates||!tokenRate(rates.output)||
    (params.size&&params.size!=='1024x1024')||params.resolution||params.quality)return null;
  const total=rates.output/1e6*1290;
  return Number.isFinite(total)?total:null;
}
const referenceTokens=Object.freeze({input:100,output:1000,count:1});
function tokenReference(m,params={}){
  const rates=tokenTariff(m);
  if(!rates)return null;
  const standard=standardImageEstimate(m,params);
  if(standard!==null)return {standard:true,total:standard,complete:false,basis:studioText('فقط خروجی ۱ تصویر استاندارد')};
  const knownInput=tokenRate(rates.input),knownOutput=tokenRate(rates.output);
  const a=knownInput?referenceTokens.input/1e6*rates.input:0,b=knownOutput?referenceTokens.output/1e6*rates.output:0;
  if(!Number.isFinite(a+b))return null;
  const complete=knownInput&&knownOutput;
  const basis=complete?studioText('مثال: 100 ورودی + 1,000 خروجی، 1 نوبت'):knownInput?studioText('مثال: فقط 100 توکن ورودی، 1 نوبت'):studioText('مثال: فقط 1,000 توکن خروجی، 1 نوبت');
  return {total:a+b,complete,basis};
}
function linearReference(m){
  if(!m||m.kind!=='video'||m.publicListing||!m.pricing?.known)return null;
  const p=m.pricing,tiers=Array.isArray(p.tiers)?p.tiers:[],published=tiers.length?tiers:[{tomanPerUnit:p.tomanPerUnit}];
  const priced=published.filter(t=>tokenRate(t.tomanPerUnit));
  if(!priced.length)return null;
  const positive=n=>Number.isFinite(n)&&n>0;
  const durations=[...(m.params?.durations||[]),...priced.map(t=>t.duration)].filter(positive).sort((a,b)=>a-b);
  const duration=durations.find(n=>priced.some(t=>t.duration===undefined||t.duration===n));
  const matching=duration?priced.filter(t=>t.duration===undefined||t.duration===duration):priced;
  const prices=matching.map(t=>t.tomanPerUnit*(duration||1)).filter(Number.isFinite);
  if(!prices.length)return null;
  const min=Math.min(...prices),max=Math.max(...prices);
  const basis=(min===max?studioText('نمونه'):studioText('بازهٔ تعرفه‌ها'))+studioText(' · فقط خروجی ')+(duration?tariffNumber.format(duration)+studioText(' ثانیه'):studioText('هر ثانیه'));
  return {min,max,basis};
}
  function optionRate(m){
    if(m.publicListing)return studioText('فقط فهرست عمومی');
    if(!m.pricing?.known){
      const rate=m.pricing?.outputTomanPerMillion;
      return Number.isFinite(rate)?moneyNumber(rate)+studioText(' تومان / میلیون توکن خروجی'):studioText('تعرفه تأیید نشده');
    }
    if(m.pricing.tiers?.length){
      const rates=m.pricing.tiers.map(t=>t.tomanPerUnit).filter(Number.isFinite);
      if(!rates.length)return studioText('تعرفه تأیید نشده');
      const min=Math.min(...rates),max=Math.max(...rates);
      return moneyNumber(min)+(min===max?'':studioText(' تا ')+moneyNumber(max))+studioText(' تومان / ثانیه');
    }
    const rate=m.pricing.tomanPerUnit;
    return Number.isFinite(rate)?moneyNumber(rate)+studioText(' تومان / ')+(m.kind==='video'?studioText('ثانیه'):studioText('تصویر')):studioText('تعرفه تأیید نشده');
  }
  // Editorial style suggestions tied to documented examples, not claims
  // about API parameters, eligibility, generation quality or file formats.
  // https://www.recraft.ai/blog/character-in-different-art-styles
  // https://seed.bytedance.com/en/blog/seedream-4-0-officially-released-beyond-drawing-into-imagination
  // https://seed.bytedance.com/en/seedream5_5/
  // https://developers.openai.com/api/docs/guides/image-prompting
  // https://docs.bfl.ai/flux_2/flux2_overview
  // https://docs.cloud.google.com/gemini/platform/models/video/video-gen-prompt-guide
  // https://seed.bytedance.com/en/blog/seedance-2-0-official-launch
  // https://help.runwayml.com/hc/en-us/articles/47313504791059-Camera-Terms-Prompts-Examples
  const styleSets={
    image:[
      [/^recraft\/recraft-v4(?:[.\d]*)(?:-(?:flash|pro)(?:-v2)?)?$/i,['content','anime','3d']],
      [/^bytedance-seed\/seedream-4[.-][05]$/i,['content','anime','3d','real']],
      [/^bytedance-seed\/seedream-5[.-]5$/i,['content','3d','real']],
      [/^bytedance-seed\/seedream-5[.-]0-lite$/i,['content','real']],
      [/^openai\/gpt-image-2\.[56]-(?:sunburst|flare)$/i,['content','real']],
      [/^black-forest-labs\/flux-2(?:-image)?(?:-(?:pro|max|flex|klein))?$/i,['content','real']],
    ],
    video:[
      [/^google\/(?:veo-3\.1(?:-fast)?|gemini-omni-1\.[12]-flash)$/i,['content','anime','3d','real']],
      [/^bytedance\/seedance-2\.0(?:-(?:fast|mini))?$/i,['content','3d','real']],
      [/^runway\/gen-4\.5$/i,['content','anime','real']],
      [/^heygen\/heygen-video-1$/i,['content']],
    ],
  };
  function modelStyleTags(m){
    const id=(m?.id||'').replace(/:(image|video)$/i,'');
    return (styleSets[m?.kind]||[]).find(([pattern])=>pattern.test(id))?.[1]||[];
  }
  function comparableCost(m){
    const p=m.pricing,c=m.params||{},peer=activeModel()?.params||{};
    if(m.publicListing||m.executable===false||!p?.known)return null;
    const valid=n=>Number.isFinite(n)&&n>=0;
    const preferred=validParams();
    // Discard a tariff when the target cannot make the active configuration
    // or when a required dimension would silently switch to a different default.
    const fields=m.kind==='image'?[['size','sizes'],['resolution','resolutions'],['quality','qualities'],['aspect_ratio','aspectRatios']]:
      [['duration','durations'],['size','sizes'],['resolution','resolutions'],['quality','qualities'],['aspect_ratio','aspectRatios']];
    const dimensions={};
    for(const [key,list] of fields){
      const selection=preferred[key];
      if(selection!==undefined){
        if(!c[list]?.includes(selection))return null;
        dimensions[key]=selection;
      }else if(c[list]?.length||peer[list]?.length)return null;
    }
    const settings=[dimensions.size,dimensions.resolution,dimensions.quality,dimensions.aspect_ratio].filter(Boolean);
    if(m.kind==='image'){
      if(!valid(p.tomanPerUnit)||p.baseInputUnpriced)return null;
      return {total:p.tomanPerUnit,basis:[studioText('۱ تصویر'),...settings].join(' · ')};
    }
    const duration=dimensions.duration,firstFrame=Boolean(preferred.firstFrame),audio=Boolean(preferred.generate_audio);
    if(!valid(duration)||!duration||firstFrame&&!c.firstFrame||!firstFrame&&c.requiresFirstFrame||Boolean(c.audioControl)!==Boolean(peer.audioControl))return null;
    dimensions.generateAudio=c.audioControl?audio:undefined;dimensions.firstFrame=firstFrame;
    const tiers=p.tiers||[],matches=tiers.filter(t=>Object.entries(dimensions).every(([key,value])=>t[key]===undefined||t[key]===value)&&(!t.durations||t.durations.includes(duration))&&(!dimensions.aspect_ratio||!t.aspectRatios||t.aspectRatios.includes(dimensions.aspect_ratio)));
    if(tiers.length&&matches.length!==1)return null;
    const t=matches[0],rate=t?t.tomanPerUnit:p.tomanPerUnit,fee=t?t.inputTomanPerImage:p.baseInputFee;
    if(!valid(rate)||(t?t.inputUnpriced||t.inputTomanPerSecond>0:p.baseInputUnpriced)||firstFrame&&!valid(fee))return null;
    const total=duration*rate+(firstFrame?fee:0);
    if(!valid(total))return null;
    const basis=[tariffNumber.format(duration)+studioText(' ثانیه'),...settings,audio?studioText('با صدا'):studioText('بدون درخواست صدا'),firstFrame?studioText('با فریم اول'):''].filter(Boolean).join(' · ');
    return {total,basis};
  }
  function rowEstimate(m){
    if(m?.publicListing)return {value:studioText('تعرفه در دسترس نیست'),basis:studioText('فقط فهرست عمومی')};
    const cost=m&&comparableCost(m);
    if(cost)return {value:moneyNumber(cost.total)+studioText(' تومان'),basis:cost.basis};
    const token=tokenReference(m,m?.id===activeModel()?.id?validParams():{});
    if(token?.standard)return {value:studioText('حدود ')+tariffNumber.format(Math.round(token.total))+studioText(' تومان'),basis:token.basis};
    if(token)return {value:studioText('حدود ')+moneyNumber(token.total)+studioText(' تومان'),basis:token.basis};
    const range=linearReference(m);
    if(range)return {value:range.min===range.max?moneyNumber(range.min)+studioText(' تومان'):moneyNumber(range.min)+studioText(' تا ')+moneyNumber(range.max)+studioText(' تومان'),basis:range.basis};
    if(m?.kind==='image'&&m.pricing?.known&&tokenRate(m.pricing.tomanPerUnit))return {value:moneyNumber(m.pricing.tomanPerUnit)+studioText(' تومان'),basis:studioText('فقط خروجی ۱ تصویر')};
    return {value:studioText('تعرفه در دسترس نیست'),basis:studioText('نرخ سازگار منتشر نشده')};
  }
  model.mediaEstimate=id=>rowEstimate(models.find(item=>item.id===id&&item.kind===project.kind));
  model.mediaComparable=id=>{
    const item=models.find(item=>item.id===id&&item.kind===project.kind);
    return item?comparableCost(item):null;
  };
  model.mediaStyleTags=id=>modelStyleTags(models.find(item=>item.id===id&&item.kind===project.kind));

  function tokenScenario(m,rates){
    const block=el('section','','media-token-scenario');
    const scenario=tokenReference(m,m.id===activeModel()?.id?validParams():{});
    const standard=scenario?.standard?scenario.total:null;
    block.append(el('h3',studioText('برآورد توکنی')));
    if(standard!==null){
      const reference=el('a',studioText('مبنای تعداد توکن در مستندات گوگل'));
      reference.href=googleImagePricing;reference.target='_blank';reference.rel='noopener noreferrer';
      block.append(el('p',studioText('تا ۱۰۲۴×۱۰۲۴ پیکسل؛ ۱٬۲۹۰ توکن خروجی تصویری × نرخ فعلی پاستا. فقط هزینهٔ خروجی تصویر؛ ورودی یا خروجی متنی در این عدد نیست.')),reference);
    }
    if(scenario&&!scenario.standard)block.append(
      el('p',studioText('این تعداد توکن فقط برای نشان دادن مقیاس قیمت است؛ تعداد واقعی یک تصویر یا ویدیو نیست.')+(scenario.complete?'':studioText(' نرخ بخش دیگر در دسترس نیست و در عدد بالا حساب نشده.'))));
    block.append(el('p',studioText('تعداد توکن‌ها را متناسب با واحد و نوع نرخ بالا تغییر بده. برای هزینه‌ای که نمی‌خواهی حساب کنی، تعداد را ۰ بگذار.')));
    const grid=el('div','','media-token-fields');
    function field(label,initial,min,max,key){
      const container=el('label',label),input=el('input');input.type='number';input.inputMode='numeric';input.min=String(min);input.max=String(max);input.step='1';input.value=initial;
      input.dataset.tokenScenario=key;container.append(input);grid.append(container);return input;
    }
    const input=field(studioText('توکن ورودی در هر نوبت'),standard===null?String(referenceTokens.input):'0',0,1e9,'input'),
      output=field(studioText('توکن خروجی در هر نوبت'),standard===null?String(referenceTokens.output):'1290',0,1e9,'output');
    const count=field(standard===null?studioText('تعداد نوبت'):studioText('تعداد تصویر / نوبت'),'1',1,1000,'count');
    const result=el('output','','media-token-result');result.setAttribute('aria-live','polite');
    function calculate(){
      const [i,o,q]=[input,output,count].map(it=>it.validity.valid?it.valueAsNumber:NaN);
      const integral=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
      let status=studioText('جمع نامشخص است: تعداد توکن‌ها یا نرخ سازگار در دسترس نیست.');
      if(integral(i,0,1e9)&&integral(o,0,1e9)&&integral(q,1,1000)&&i+o>0&&(!i||tokenRate(rates.input))&&(!o||tokenRate(rates.output))){
        const a=i?i/1e6*rates.input*q:0,b=o?o/1e6*rates.output*q:0;
        if(Number.isFinite(a+b))status=studioText('برآورد فرضی: ')+moneyNumber(a+b)+studioText(' تومان (ورودی ')+moneyNumber(a)+studioText('، خروجی ')+moneyNumber(b)+')';
      }
      result.textContent=status;
    }
    grid.addEventListener('input',calculate);calculate();
    block.append(grid,result,el('small',studioText('برآورد است، نه قیمت قطعی، رزرو مبلغ یا مجوز ساخت.')));return block;
  }
  function openPriceDetails(id){
    const m=models.find(item=>item.id===id&&item.kind===project.kind),trigger=document.activeElement;
    if(!m||!page.open)return;
    const dialog=el('dialog','','media-studio-rate-dialog');
    const header=el('header','','dialog-heading'), title=el('h2',studioText('تعرفه و مصرف')),close=withIcon(button(studioText('بستن جزئیات تعرفه'),()=>dialog.close()),icon('close'));
    close.className='media-rate-close';close.setAttribute('aria-label',studioText('بستن جزئیات تعرفه'));close.replaceChildren(icon('close'));close.autofocus=true;header.append(title,close);
    const modelName=el('bdi',m.name||m.id,'media-rate-model');modelName.dir='auto';
    const modelIdentity=el('div','','media-rate-identity');
    modelIdentity.append(providerBadge(m.provider,m.id),modelName);
    const body=el('div','','media-rate-body'),content=el('div','','media-rate-lines');
    const exact=currentQuote?.model===m.id&&currentQuote?.kind===m.kind?currentQuote:null;
    const estimate=rowEstimate(m);
    const overview=el('section','','media-rate-overview');
    const tokenSummary=!exact&&tokenReference(m,m.id===activeModel()?.id?validParams():{});
    overview.append(el('small',exact?studioText('جمع برآورد درخواست'):m.publicListing?studioText('دسترسی مدل'):studioText('برآورد مرجع')),
      el('strong',exact?moneyNumber(exact.totalToman)+studioText(' تومان'):estimate.value,tokenSummary?(tokenSummary.standard?'media-token-standard':'media-token-reference'):''),el('span',exact?studioText('بر پایهٔ تنظیمات فعلی'):estimate.basis));
    dialog.append(header,modelIdentity,body);body.append(overview,content);
    function detail(label,value){
      const row=el('div','','media-rate-detail');row.append(el('span',label),el('strong',value));content.append(row);
    }
    const codes={image:studioText('تولید تصویر'),video:studioText('تولید ویدیو'),first_frame:studioText('قاب اول')};
    if(m.publicListing){
      body.append(el('p',studioText('این مدل در فهرست رسمی پاستا دیده می‌شود. دسته‌بندی عمومی از نام نسخه می‌آید؛ امکانات ورودی، سرعت و قیمت را تأیید نمی‌کند. برای ساخت، مجوز رسانه و تعرفهٔ معتبر لازم است.')));
    }else{
      if(m.pricing?.known)detail(studioText('تعرفهٔ پایه'),optionRate(m));
      const comparable=comparableCost(m);
      if(!exact&&!comparable&&!tokenTariff(m)){
        const reference=rowEstimate(m);
        if(reference.value!==studioText('تعرفه در دسترس نیست')){
          body.append(el('p',studioText('این عدد فقط بر اساس نرخ خروجی منتشرشده است و هزینهٔ کل تنظیمات فعلی نیست.')));
        }
      }
      if(m.pricing?.tiers?.length){
        const tiers=el('details','','media-rate-tiers');
        tiers.append(el('summary',studioText('نرخ ویدیو بر اساس تنظیمات')));
        for(const tier of m.pricing.tiers){
          const settings=[tier.resolution,tier.quality,tier.size,tier.aspect_ratio,
            tier.duration&&tariffNumber.format(tier.duration)+studioText(' ثانیه'),
            typeof tier.generateAudio==='boolean'&&(tier.generateAudio?studioText('با صدا'):studioText('بدون صدا')),
            typeof tier.firstFrame==='boolean'&&(tier.firstFrame?studioText('با فریم اول'):studioText('بدون فریم اول'))].filter(Boolean);
          const row=el('div','','media-rate-detail');
          const price=Number.isFinite(tier.tomanPerUnit)?moneyNumber(tier.tomanPerUnit)+studioText(' تومان / ثانیه'):studioText('نرخ نامشخص');
          const extra=tier.inputTomanPerImage>0?studioText(' · فریم ورودی ')+moneyNumber(tier.inputTomanPerImage)+studioText(' تومان'):'';
          row.append(el('bdi',settings.join(' · ')||studioText('پایه')),el('strong',price+extra));
          tiers.append(row);
        }
        content.append(tiers);
      }
      if(!m.pricing?.known){
        if(Number.isFinite(m.pricing?.inputTomanPerMillion))detail(studioText('نرخ مرجع ورودی'),moneyNumber(m.pricing.inputTomanPerMillion)+studioText(' تومان / میلیون توکن'));
        if(Number.isFinite(m.pricing?.outputTomanPerMillion))detail(studioText('نرخ مرجع خروجی'),moneyNumber(m.pricing.outputTomanPerMillion)+studioText(' تومان / میلیون توکن'));
      }
      const rates=tokenTariff(m);
      if(rates)body.append(tokenScenario(m,rates));
      if(exact){
        detail(studioText('مرجع نرخ'),studioText('کاتالوگ رسمی API پاستاکلود'));
        for(const row of exact.components){
          const formula=tariffNumber.format(row.quantity)+' '+unitsText(row.unit,row.quantity)+' × '+moneyNumber(row.unitPriceToman)+studioText(' تومان = ')+moneyNumber(row.subtotalToman)+studioText(' تومان');
          detail(codes[row.code]||units[row.unit],formula);
        }
      }else if(m.pricing?.known){
        body.append(el('p',studioText('برای دیدن جمع همین درخواست، مدل را انتخاب کن و متن و تنظیمات ساخت را وارد کن.')));
      }else{
        body.append(el('p',studioText('هزینهٔ این مدل برای تنظیمات فعلی قابل‌تأیید نیست؛ درخواست ساخت ارسال نمی‌شود.')));
      }
      if(latestJob?.model===m.id&&latestJob.kind===m.kind&&latestJob.status==='succeeded'){
        detail(studioText('هزینهٔ نهایی آخرین خروجی'),Number.isFinite(latestJob.actualToman)?moneyNumber(latestJob.actualToman)+studioText(' تومان'):studioText('هنوز از پاستا دریافت نشده'));
      }
    }
    const link=el('a',studioText('صفحهٔ رسمی مدل‌ها در پاستا'));link.href='https://paasta.cloud/ai-api/'+(m.kind==='video'?'video-api':'image-api');link.target='_blank';link.rel='noopener noreferrer';
    body.append(link,el('p',studioText('بازکردن این پنجره یا محاسبهٔ تعرفه، درخواست ساخت یا برداشت از کیف پول نیست.'),'muted'));
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dialog.close();}});
    dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
    document.body.append(dialog);labelDialog(dialog);dialog.showModal();
  }
  let quoteTimer, quoteSequence=0;
  function displayPrice(){
    clearTimeout(quoteTimer);
    const sequence=++quoteSequence, m=activeModel(), picked=validParams();
    estimate=null;currentQuote=null;
    const sayPrice=text=>{price.textContent=text;availability();};
    if(!configured||!m||m.publicListing||m.executable===false){
      sayPrice(models.length?studioText('نمایش فهرست عمومی؛ قیمت و توانایی اجرا تأیید نشده.'):studioText('مدل قابل استفاده‌ای دریافت نشده.'));
      return;
    }
    if(picked.seed!==undefined&&(!Number.isSafeInteger(picked.seed)||picked.seed<0||picked.seed>4294967295)){
      sayPrice(studioText('بذر تصادفی باید عددی صحیح بین ۰ و ۴٬۲۹۴٬۹۶۷٬۲۹۵ باشد.'));return;
    }
    if(tokenTariff(m)){
      const sample=rowEstimate(m);
      sayPrice(sample.value+' · '+sample.basis);
      return;
    }
    const clean=prompt.value.trim();
    if(!clean){
      const reference=rowEstimate(m);
      sayPrice(reference.value+(reference.basis?' · '+reference.basis:''));
      return;
    }
    if(m.params?.requiresFirstFrame&&!picked.firstFrame){sayPrice(optionRate(m)+studioText(' · فریم اول را انتخاب کن.'));return;}
    const {firstFrame,...params}=picked;
    sayPrice(studioText('در حال بررسی تعرفهٔ رسمی پاستا…'));
    quoteTimer=setTimeout(async()=>{
      try{
        const result=await request('quote','POST',{kind:project.kind,model:m.id,prompt:clean,...params,...(firstFrame?{firstFrameSelected:true}:{})});
        if(!page.open||sequence!==quoteSequence)return;
        if(result.known!==true||result.source!=='official-api'||result.currency!=='TOMAN'||result.model!==m.id||result.kind!==m.kind||
           !Number.isFinite(result.totalToman)||result.totalToman<0||!Array.isArray(result.components)||!result.components.length)
           throw new Error('Tariff unavailable');
        const lines=result.components.map(row=>{
          const unit=['image','second','frame'].includes(row.unit)?unitsText(row.unit,row.quantity):null;
          if(!unit||![row.quantity,row.unitPriceToman,row.subtotalToman].every(n=>Number.isFinite(n)&&n>=0))throw new Error('Invalid tariff');
          return tariffNumber.format(row.quantity)+' '+unit+' × '+moneyNumber(row.unitPriceToman)+studioText(' تومان = ')+moneyNumber(row.subtotalToman)+studioText(' تومان');
        });
        estimate=result.totalToman;currentQuote=result;
        sayPrice(lines.join('\n')+studioText('\nجمع برآورد: ')+moneyNumber(estimate)+studioText(' تومان'));
      }catch{if(page.open&&sequence===quoteSequence)sayPrice(studioText('تعرفهٔ قابل‌تأیید برای این تنظیمات در دسترس نیست؛ ارسال غیرفعال است.'));}
    },350);
  }
  function drawParams(){
    const caption=modelField.firstElementChild, choice=model.selectedOptions[0];
    caption.querySelector(".provider-badge")?.remove();
    if(choice?.value)caption.prepend(providerBadge(choice.dataset.badgeProvider,choice.dataset.badgeModel));
    const limits=activeModel()?.params||{};params.replaceChildren();frameSlot.replaceChildren();
    for(const [name,[label,prop]] of Object.entries(settings)){
      const choices=limits[prop];if(!Array.isArray(choices)||!choices.length)continue;
      const input=el('select');
      choices.forEach((v,i)=>input.add(new Option(String(v),String(i))));
      input.value=String(Math.max(0,choices.indexOf(project.params[name])));
      project.params[name]=choices[Number(input.value)];
      input.onchange=()=>{project.params[name]=choices[Number(input.value)];save();displayPrice();};
      params.append(field(label,input));
    }
    if(limits.audioControl){
      const audio=el('select');audio.add(new Option(studioText('خاموش'),'off'));audio.add(new Option(studioText('روشن'),'on'));
      audio.value=project.params.generate_audio===true?'on':'off';project.params.generate_audio=audio.value==='on';
      audio.onchange=()=>{project.params.generate_audio=audio.value==='on';save();displayPrice();};
      params.append(field(studioText('صدای ویدیو'),audio));
    }
    if(limits.seed){
      const seed=el('input');seed.type='number';seed.min='0';seed.max='4294967295';seed.step='1';
      seed.inputMode='numeric';seed.placeholder=studioText('خودکار');seed.dir='ltr';seed.dataset.mediaSeed='';
      if(Number.isSafeInteger(project.params.seed)&&project.params.seed>=0&&project.params.seed<=4294967295)seed.value=String(project.params.seed);
      seed.oninput=()=>{
        if(seed.validity.badInput||seed.value&&!seed.validity.valid)project.params.seed=-1;
        else if(seed.value==='')delete project.params.seed;
        else project.params.seed=Number(seed.value);
        displayPrice();save();
      };
      params.append(field(studioText('بذر تصادفی (اختیاری)'),seed));
    }
    if(limits.firstFrame){
      const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';
      const thumb=el('img');thumb.alt=studioText('پیش‌نمایش فریم اول');thumb.hidden=!firstFrameUrl;if(firstFrameUrl)thumb.src=firstFrameUrl;
      file.onchange=()=>{
        clearFrame();thumb.hidden=true;thumb.removeAttribute('src');displayPrice();const selected=file.files[0];if(!selected)return;
        if(!/^image\/(?:png|jpeg|webp)$/.test(selected.type)||selected.size>1024*1024){file.value='';say(studioText('تصویر فریم اول باید PNG، JPEG یا WebP و حداکثر ۱ مگابایت باشد.'));return;}
        const reader=new FileReader();reader.onload=()=>{
          if(!page.open||!file.isConnected||file.files[0]!==selected)return;
          firstFrame=reader.result;firstFrameUrl=URL.createObjectURL(selected);thumb.src=firstFrameUrl;thumb.hidden=false;displayPrice();
        };reader.readAsDataURL(selected);
      };
      frameSlot.append(field(limits.requiresFirstFrame?studioText('تصویر فریم اول (الزامی)'):studioText('تصویر فریم اول (اختیاری)'),file),thumb);
    }
    advanced.hidden=!params.childElementCount;
    displayPrice();availability();
  }
  async function loadHistory(){
    try{
      const data=await request('jobs');if(!page.open)return;
      const rows=Array.isArray(data.jobs)?data.jobs:[];
      const labels={succeeded:studioText('آماده'),failed:studioText('ناموفق'),pending:studioText('در انتظار'),queued:studioText('در صف'),running:studioText('در حال ساخت'),cancelled:studioText('لغوشده')};
      history.replaceChildren(new Option(rows.length?studioText('انتخاب و نمایش خروجی'):studioText('هنوز خروجی‌ای ثبت نشده'),''),...rows.map(job=>new Option((job.kind==='video'?studioText('ویدیو'):studioText('تصویر'))+' · '+(models.find(m=>m.id===job.model)?.name||job.model)+' · '+(labels[job.status]||studioText('وضعیت نامشخص')),job.id)));
      history.value=project.job||'';if(!history.value)history.selectedIndex=0;
      history.disabled=busy||!rows.length;
    }catch{history.replaceChildren(new Option(studioText('تاریخچه در دسترس نیست'),''));history.disabled=true;}
    refreshSelects();
  }
  history.onchange=()=>{if(!busy&&history.value){project.job=history.value;save();track();}};
  function drawModels(){
    const entries=models.filter(m=>m.kind===project.kind);
    model.dataset.modelKind=project.kind==='video'?studioText('ویدیو'):studioText('تصویر');
    model.dataset.listingOnly=String(entries.length>0&&entries.every(m=>m.publicListing));
    const groups=new Map();
    for(const m of entries){
      const group=m.publicListing?studioText(publicGroups[m.listingGroup]||publicGroups['published-other']):m.kind==='image'?studioText('تولید تصویر از متن'):m.params?.requiresFirstFrame?studioText('از تصویر به ویدیو'):m.params?.firstFrame?studioText('از متن یا تصویر به ویدیو'):studioText('از متن به ویدیو');
      if(!groups.has(group)){const options=el('optgroup');options.label=group;groups.set(group,options);}
      const option=new Option(m.name||m.id,m.id);
      const provider=typeof m.provider==='string'&&m.provider.trim()?m.provider.trim().slice(0,40):null;
      const namespace=typeof m.id==='string'&&!/^paasta\//i.test(m.id)?m.id.match(/^([a-z0-9][a-z0-9_-]{1,28})\//i)?.[1]:null;
      const prefix=typeof m.name==='string'?m.name.match(/^([A-Za-z][A-Za-z0-9& ._-]{1,22})\s*[·:|–—]/)?.[1]?.trim():null;
      const publishedNamespace=typeof m.modelNamespace==='string'&&/^[a-z0-9][a-z0-9_-]{1,28}$/i.test(m.modelNamespace)&&m.modelNamespace.toLowerCase()!=='paasta'?m.modelNamespace:null;
      option.dataset.provider=provider||prefix||publishedNamespace||namespace||studioText('ارائه‌دهندهٔ نامشخص');
      const decorated=typeof m.name==='string'?m.name.match(/^[A-Za-z][A-Za-z0-9& ._-]{1,22}\s*[·:|–—]\s*(.+)$/)?.[1]?.trim():null;
      if(prefix&&decorated)option.dataset.modelDisplay=decorated;
      option.dataset.category=group;
      if(m.publicListing)option.dataset.publicListing='true';
      option.dataset.estimate=optionRate(m);
      option.dataset.badgeProvider=provider||publishedNamespace||namespace||prefix||'';
      option.dataset.badgeModel=m.id;
      groups.get(group).append(option);
    }
    model.replaceChildren(...(groups.size?groups.values():[new Option(configured?studioText('مدلی در دسترس نیست'):studioText('فهرست در دسترس نیست'),'')]));
    if(entries.some(m=>m.id===project.model))model.value=project.model;
    else if(entries.length&&configured){project.model=model.value;project.params={};}
    else if(entries.length){
      const empty=new Option(studioText('مدلی برای مرور انتخاب کن'),'');empty.disabled=true;model.prepend(empty);model.value='';
    }
    drawParams();
  }
  function paintKind(){
    page.dataset.studioKind=project.kind;
    syncModeControl();
    if(!project.job)previewMeta.textContent=project.kind==='video'?studioText('ویدیو'):studioText('تصویر');
    prompt.placeholder=project.kind==='video'?studioText('صحنه و حرکت را توصیف کن…'):studioText('تصویر دلخواهت را توصیف کن…');
  }
  function chooseKind(kind){
    if(kind===project.kind||busy)return;
    project.kind=kind;project.model='';project.params={};clearFrame();
    advanced.open=false;paintKind();drawModels();if(!project.job)paintEmptyOutput();save();
    modeMotion?.cancel();
    if(document.documentElement.dataset.prefMotion!=="reduce"&&matchMedia("(prefers-reduced-motion: no-preference)").matches){
      modeMotion=modePanel.animate([{opacity:.55,transform:"translateY(4px)"},{opacity:1,transform:"translateY(0)"}],{duration:165,easing:"cubic-bezier(.16,1,.3,1)"});
    }
  }
  model.onchange=()=>{clearFrame();project.model=model.value;project.params={};drawParams();save();};
  function paintProject(){clearFrame();title.value=project.title===defaultProjectTitle?'':project.title;prompt.value=project.prompt;paintKind();lists();drawModels();track();}
  async function reload(){
    if(loadingCatalog)return;
    loadingCatalog=true;reloadButton.disabled=true;availability();
    let access=null, accessError=null;
    try{access=await request('key');}catch(error){accessError=error;}
    try{
      if(!page.open)return;
      const source=access?.source??(access?.configured?'manual':null);
      configured=access?.configured===true&&(source==='account'||source==='manual');
      manual.hidden=!access||source==='account';
      browserHelp.hidden=createKey.hidden=source==='account';
      if(manual.hidden){manual.open=false;key.value='';}
      removeKey.hidden=source!=='manual';
      keybox.dataset.connected=String(configured);
      const label=source==='account'&&configured?studioText('حساب پاستا'):configured?studioText('کلید رسانه'):studioText('فهرست عمومی');
      connectionSummary.replaceChildren(el('span','','media-studio-indicator'),document.createTextNode(label));
      scopeNote.textContent=source==='account'&&configured?studioText('دسترسی رسانه‌ای از همین حساب پاستا برقرار است.'):configured?
        studioText('برای تولید از کلید جداگانه‌ای که ذخیره کردی استفاده می‌شود.'):
        studioText('فهرست مدل‌ها بدون کلید قابل مشاهده است. نشست فعلی اجازهٔ تولید ندارد.');
      const catalog=await request('catalog');if(!page.open)return;
      if(configured&&catalog.authenticated===false){
        configured=false;keybox.dataset.connected='false';
        manual.hidden=browserHelp.hidden=createKey.hidden=false;
        connectionSummary.replaceChildren(el('span','','media-studio-indicator'),document.createTextNode(studioText('فهرست عمومی')));
        scopeNote.textContent=studioText('پاستا دسترسی تولید را تأیید نکرد. مدل‌ها قابل مرورند، اما تولید غیرفعال است.');
      }
      models=Array.isArray(catalog.models)?catalog.models:[];
      say(catalog.checkedAt&&models.some(m=>m.source==='official-snapshot')?
        studioText('فهرست ذخیره‌شده از پاستا (')+new Intl.DateTimeFormat(uiLocale()==='en'?'en-US':'fa-IR',{dateStyle:'medium',timeZone:'Asia/Tehran'}).format(new Date(catalog.checkedAt))+studioText(')؛ قیمت و دسترسی زنده تأیید نشده.'):!models.length?
        (catalog.reason==='credentials_required'?studioText('فهرست مستقیم پاستا مجوز رسانه‌ای می‌خواهد. از لینک مدل‌های رسمی هم می‌توانی فهرست را باز کنی.'):studioText('فهرست پاستا فعلاً در دسترس نیست. از لینک مدل‌های رسمی بررسی کن.')):
        accessError?studioText('دسترسی تولید تأیید نشد؛ فقط می‌توانی مدل‌ها را مرور کنی.'):catalog.partial?studioText('بخشی از فهرست رسمی پاستا در دسترس است.'):'');
      drawModels();
      loadHistory();
    }catch(error){models=[];drawModels();say(error.message);}
    finally{loadingCatalog=false;reloadButton.disabled=false;availability();}
  }
  async function review(){
    if(generate.disabled)return;
    const m=activeModel(), target=project, body={kind:project.kind,model:m.id,prompt:prompt.value.trim(),confirmed:true,maxToman:estimate,...validParams()};
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body))))).map(b=>b.toString(16).padStart(2,'0')).join('');
    if(!page.open||project!==target||busy||estimate!==body.maxToman)return;
    const confirm=el('dialog');confirm.className='media-studio-confirm';
    const name=el('h2',studioText('تأیید شروع تولید'));
    const reviewHeading=el('header','','media-confirm-heading'), reviewIcon=el('span','','media-studio-brand-mark');
    reviewIcon.append(mediaIcon(project.kind));reviewHeading.append(reviewIcon,name);
    const summary=el('dl','','media-confirm-summary');
    const modelName=el('bdi',m.name||m.id);
    for(const [label,value] of [
      [studioText('نوع خروجی'),el('span',project.kind==='video'?studioText('ویدیو'):studioText('تصویر'))],
      [studioText('مدل انتخاب‌شده'),modelName],
      [studioText('برآورد هزینه'),el('span',price.textContent,'media-studio-price')]
    ]){
      const row=el('div'), content=el('dd');content.append(value);row.append(el('dt',label),content);summary.append(row);
    }
    confirm.append(reviewHeading,summary,el('p',studioText('با تأیید، درخواست به پاستا ارسال می‌شود و ممکن است از اعتبار API کم شود.'),'media-confirm-warning'));
    const actions=el('div','','dialog-actions');
    const cancel=button(studioText('انصراف'),()=>confirm.close());cancel.autofocus=true;
    const approve=button(studioText('تأیید و ارسال'),async()=>{
      if(busy||!configured||loadingCatalog||project!==target||!page.open){confirm.close();return;}
      confirm.close();busy=true;availability();
      body.requestId=target.intent?.fingerprint===fingerprint?target.intent.id:crypto.randomUUID();
      target.intent={fingerprint,id:body.requestId};save();
      say(studioText('در حال ثبت درخواست…'));
      try{await persist();const result=await request('jobs','POST',body);target.job=result.id;delete target.intent;save();if(target===project)track();loadHistory();say('');}
      catch(error){say(error.message+studioText(' اگر دوباره همین درخواست را تأیید کنی، شناسهٔ قبلی استفاده می‌شود.'));}
      finally{busy=false;availability();}
    });
    approve.className='primary';actions.append(cancel,approve);confirm.append(actions);document.body.append(confirm);labelDialog(confirm);
    confirm.addEventListener('close',()=>confirm.remove(),{once:true});confirm.showModal();
  }
  function paintEmptyOutput(){
    output.replaceChildren();
    const empty=el('div','','media-studio-empty');
    const mark=el('span','','media-studio-empty-mark');mark.setAttribute('aria-hidden','true');
    const ns='http://www.w3.org/2000/svg', art=document.createElementNS(ns,'svg');
    art.setAttribute('viewBox','0 0 168 106');art.setAttribute('fill','none');art.classList.add('media-empty-art');
    function shape(d,kind){
      const path=document.createElementNS(ns,'path');path.setAttribute('d',d);path.classList.add('media-art-'+kind);art.append(path);
    }
    shape('M22 30a8 8 0 0 1 7-9l83-9a8 8 0 0 1 9 7l7 63-99 11z','back');
    shape('M47 25h86a9 9 0 0 1 9 9v49a9 9 0 0 1-9 9H47a9 9 0 0 1-9-9V34a9 9 0 0 1 9-9Z','face');
    if(project.kind==='video'){
      shape('M39 76h102m-86 7h8m12 0h8m12 0h8m12 0h8M82 42l22 12-22 12z','ink');
    }else{
      shape('M41 78l27-23 16 13 14-9 41 22M112 44a7 7 0 1 0 0 14 7 7 0 0 0 0-14z','ink');
    }
    shape('M139 8v14m-7-7h14m-130 50v10m-5-5h10m134-26v8m-4-4h8','spark');
    mark.append(art);
    empty.append(mark,
      el('strong',studioText('هنوز خروجی نداری')),
      el('span',project.kind==='video'?studioText('بعد از ساخت، ویدیو اینجا آمادهٔ پخش و دانلود می‌شود.'):studioText('بعد از ساخت، تصویر اینجا آمادهٔ مشاهده و دانلود می‌شود.')));
    output.append(empty);
  }
  const jobState=(state,text)=>{
    const line=el('p','','media-studio-job-state');
    const label=el('bdi',text);label.dir='auto';line.append(statusMark(state),label);return line;
  };
  async function track(){
    clearTimeout(poll);
    if(blobUrl){URL.revokeObjectURL(blobUrl);blobUrl=null;}
    output.replaceChildren();
    const id=project.job;
    if(!id){paintEmptyOutput();return;}
    previewMeta.textContent=studioText('خروجی پروژه');
    output.append(jobState('running',studioText('در حال دریافت خروجی…')));
    try{
      const data=await request('jobs/'+encodeURIComponent(id));
      if(!page.open||project.job!==id)return;
      output.replaceChildren();
      if(['done','succeeded','completed','success'].includes(data.status)){
        const blob=await content(id);if(!page.open||project.job!==id)return;
        if(!/^(?:image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm))$/i.test(blob.type))throw new Error(studioText('نوع فایل خروجی پشتیبانی نمی‌شود.'));
        blobUrl=URL.createObjectURL(blob);
        previewMeta.textContent=blob.type.startsWith('video/')?studioText('ویدیو'):studioText('تصویر');
        const media=el(blob.type.startsWith('video/')?'video':'img');media.src=blobUrl;
        if(media.tagName==='VIDEO'){media.controls=true;media.playsInline=true;media.preload='metadata';}else media.alt=studioText('تصویر تولیدشده');
        const download=withIcon(el('a',studioText('دانلود خروجی')),icon('deploy'));download.href=blobUrl;download.download='paasta-media.'+(blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1]);
        output.append(media,download);
      }else if(data.status==='unknown'){
        output.append(jobState('waiting',studioText('نتیجهٔ ثبت درخواست هنوز تأیید نشده؛ برای جلوگیری از هزینهٔ تکراری، دوباره ارسال نکن.')),button(studioText('بررسی دوباره'),track));
      }else if(['failed','cancelled','canceled','error'].includes(data.status)){
        output.append(jobState(['cancelled','canceled'].includes(data.status)?'cancelled':'failed',data.error||studioText('تولید به نتیجه نرسید.')));
      }else{output.append(jobState(data.status==='queued'?'pending':'running',studioText('در صف یا در حال تولید…')));poll=setTimeout(track,2500);}
    }catch(error){if(page.open&&project.job===id)output.replaceChildren(el('p',error.message),button(studioText('بررسی دوباره'),track));}
  }
  page.addEventListener('close',()=>{clearTimeout(poll);clearTimeout(quoteTimer);quoteSequence++;clearFrame();if(localEdits)persist().catch(()=>{});if(blobUrl)URL.revokeObjectURL(blobUrl);dockSize?.disconnect();modeControl?.unmount();for(const view of selectViews.values())view.unmount();selectViews.clear();page.remove();},{once:true});
  paintProject();restore();reload();
}
