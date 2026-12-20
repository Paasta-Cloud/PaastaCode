import {statusMark} from "./components.js";
export function firstLaunchView(){
  const $=id=>document.getElementById(id);
  const login=$('login'), device=$('device'), notice=$('notice');
  const originalLoginChildren=Array.from(login.childNodes), originalPrimary=login.classList.contains('primary');
  const loginMarker=document.createComment('login-control-home'), deviceMarker=document.createComment('device-code-home');
  login.before(loginMarker);device.before(deviceMarker);
  const key='paastacode:first-launch-local:v1';
  const desktop=window.paastacodeDesktop;
  let active=false,skipped=false,cleared=false,checking=typeof desktop?.setupComplete==='function',observed;
  try{skipped=localStorage.getItem(key)==='yes';}catch{}
  const read=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const storedLocale=read("paastacode-locale"),storedTheme=read("paastacode-theme");
  let locale=storedLocale==="en"?"en":"fa",theme=storedTheme==="light"?"light":"dark";
  const locales={
    fa:{
      title:"به پاستاکد خوش آمدید",intro:"برای شروع، زبان و ظاهر برنامه را انتخاب کنید. می‌توانید این موارد را بعداً در تنظیمات تغییر دهید.",
      loginTitle:"ورود برای کار با ایجنت‌ها",description:"برای کار با مدل‌ها، هزینهٔ API و اجرای تیم‌ها وارد حساب پاستا شوید. فضای کار محلی همیشه در دسترس است.",
      language:"زبان برنامه",appearance:"ظاهر برنامه",light:"روشن",dark:"تیره",
      next:"ادامه",skip:"ادامه بدون ورود",back:"بازگشت",login:"ورود به پاستا",welcome:"شروع",connect:"ورود",
      setupLabel:"راه‌اندازی PaastaCode",steps:"مراحل راه‌اندازی",loading:"در حال آماده‌سازی فضای کار…",
    },
    en:{
      title:"Welcome to PaastaCode",intro:"Choose your language and appearance. You can change both later in Settings.",
      loginTitle:"Sign in to use agents",description:"Sign in to Paasta to access models, API usage and agent teams. The local workspace is always available.",
      language:"App language",appearance:"Appearance",light:"Light",dark:"Dark",
      next:"Continue",skip:"Continue without signing in",back:"Back",login:"Sign in to Paasta",welcome:"Welcome",connect:"Sign in",
      setupLabel:"PaastaCode setup",steps:"Setup steps",loading:"Preparing the workspace…",
    },
  };
  function renderPreferences(){
    const strings=locales[locale],root=$('first-launch'),intro=$('first-launch-welcome'),connect=$('first-launch-connect'),progress=$('first-launch-progress');
    root.lang=locale;root.dir=locale==="en"?"ltr":"rtl";
    root.setAttribute("aria-label",strings.setupLabel);progress.setAttribute("aria-label",strings.steps);
    $('first-launch-loading').textContent=strings.loading;
    intro.querySelector("h1").textContent=strings.title;intro.querySelector("p").textContent=strings.intro;
    connect.querySelector("h1").textContent=strings.loginTitle;connect.querySelector("p").textContent=strings.description;
    $('first-launch-next').textContent=strings.next;$('first-launch-skip').textContent=strings.skip;$('first-launch-local').textContent=strings.skip;$('first-launch-back').textContent=strings.back;
    const label=(node,text)=>{const existing=Array.from(node.childNodes).find(child=>child.nodeType===Node.TEXT_NODE);if(existing)existing.nodeValue=text;else node.append(text);};
    label(progress.children[0],strings.welcome);label(progress.children[1],strings.connect);
    const preferences=$('first-launch-preferences');
    preferences.querySelector('[data-setup-group=locale] legend').textContent=strings.language;
    preferences.querySelector('[data-setup-group=theme] legend').textContent=strings.appearance;
    for(const control of preferences.querySelectorAll("input"))control.checked=control.value===(control.name.endsWith("locale")?locale:theme);
    for(const text of preferences.querySelectorAll("[data-setup-theme]"))text.textContent=strings[text.dataset.setupTheme];
    if(active)login.textContent=strings.login;
  }
  function applyPreferences({applyLocale=true,applyTheme=true,persist=true}={}){
    const root=document.documentElement;
    if(applyLocale){
      root.lang=locale;root.dir=locale==="en"?"ltr":"rtl";
      if(persist)try{localStorage.setItem("paastacode-locale",locale);}catch{}
      dispatchEvent(new CustomEvent("paastacode:locale",{detail:{locale}}));
    }
    if(applyTheme){
      if(persist)try{
        localStorage.setItem("paastacode-theme",theme);
        const old=JSON.parse(localStorage.getItem("paastacode-appearance")||"{}");
        localStorage.setItem("paastacode-appearance",JSON.stringify({...old,theme}));
      }catch{}
      root.dataset.theme=theme;
      desktop?.captionTheme?.(theme);
      dispatchEvent(new CustomEvent("paastacode:setup-theme",{detail:{theme,persist}}));
    }
    renderPreferences();
  }
  $('first-launch-preferences').addEventListener("change",event=>{
    if(!active)return;
    const control=event.target;
    if(!control.checked)return;
    if(control.name==="first-launch-locale"&&["fa","en"].includes(control.value)){
      locale=control.value;applyPreferences({applyTheme:false,persist:false});
    }else if(control.name==="first-launch-theme"&&["light","dark"].includes(control.value)){
      theme=control.value;applyPreferences({applyLocale:false,persist:false});
    }
  });
  renderPreferences();
  function view(step,focus=true){
    $('first-launch-loading').hidden=true;$('first-launch-progress').hidden=false;
    const welcome=$('first-launch-welcome'),connect=$('first-launch-connect');
    welcome.hidden=step!==1;connect.hidden=step!==2;
    (step===1?welcome:connect).dataset.introMotion='true';
    const list=$('first-launch-progress').children;
    for(const [index,item] of Array.from(list).entries()){
      if(index+1===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
      const mark=statusMark(index+1<step?'done':index+1===step?'waiting':'pending');
      item.querySelector('.f-status-mark')?.remove();item.prepend(mark);
    }
    if(focus)(step===1?welcome:connect).querySelector('h1').focus({preventScroll:true});
  }
  function stop(){
    active=false;delete document.body.dataset.firstLaunch;
    $('first-launch').hidden=true;
    loginMarker.after(login);deviceMarker.after(device);
    login.replaceChildren(...originalLoginChildren);login.classList.toggle('primary',originalPrimary);
  }
  async function complete({saveChoices=active}={}){
    if(skipped)return;
    if(saveChoices)applyPreferences();
    skipped=true;
    try{localStorage.setItem(key,'yes');}catch{}
    try{await desktop?.completeSetup?.(saveChoices?{locale,theme}:undefined);}catch{}
  }
  async function proceed(){
    if(!active)return;
    $('first-launch-skip').disabled=$('first-launch-local').disabled=true;
    await complete();
    stop();
    $('workspace-name').closest('main')?.querySelector('#menu:not([hidden]), #studio-start:not([hidden])')?.focus({preventScroll:true});
  }
  function render({connected,hosted}){
    observed={connected,hosted};
    if(checking&&!connected&&!hosted)return;
    if(connected&&!hosted)void complete();
    if(hosted||connected||skipped){
      if(active||!cleared){stop();cleared=true;}
      return;
    }
    if(active)return;
    active=true;cleared=false;document.body.dataset.firstLaunch='active';$('first-launch').hidden=false;
    login.textContent=locales[locale].login;login.classList.add('primary');
    $('first-launch-login-slot').append(login);$('first-launch-device-slot').append(device);
    noticeCopy();view(1);
  }
  function noticeCopy(){
    const state=$('first-launch-status');
    if(!active)return;
    state.textContent=notice.textContent;
    state.hidden=notice.hidden;
    state.classList.toggle('error',notice.classList.contains('error'));
  }
  new MutationObserver(noticeCopy).observe(notice,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']});
  $('first-launch-next').onclick=()=>view(2);
  $('first-launch-back').onclick=()=>view(1);
  $('first-launch-skip').onclick=()=>proceed();
  $('first-launch-local').onclick=()=>proceed();
  if(checking)Promise.all([Promise.resolve().then(()=>desktop.setupComplete()),Promise.resolve().then(()=>desktop.setupPreferences?.()).catch(()=>null)]).then(([done,saved])=>{
    if(saved){
      const useLocale=!storedLocale&&["fa","en"].includes(saved.locale),useTheme=!storedTheme&&["light","dark"].includes(saved.theme);
      if(useLocale)locale=saved.locale;
      if(useTheme)theme=saved.theme;
      if(useLocale||useTheme)applyPreferences({applyLocale:useLocale,applyTheme:useTheme});
    }
    if(done===true)skipped=true;
    else if(skipped)return desktop.completeSetup?.();
  }).catch(()=>{}).finally(()=>{checking=false;if(observed)render(observed);});
  return {render};
}
