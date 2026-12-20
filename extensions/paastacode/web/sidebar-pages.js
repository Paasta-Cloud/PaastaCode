import {uiText,uiLocale,setLocale} from "./locale.js";
import {icon} from './components.js';
import {mountChatWallpaper} from './chat-wallpaper.js';
const main=document.querySelector('.workspace > main');
const rail=document.getElementById('rail');
const get=id=>document.getElementById(id);
const pairs=[
  ['hosted-dialog','hosted-open'],['deployment-dialog','deploy-open'],
  ['import-dialog','import-open'],['devices-dialog','devices-open'],
  ['tools-page','integrations-open'],['mcp-page','mcp-open'],['knowledge-dialog','knowledge-open'],
  ['updates-dialog','updates-open'],['agent-page','agent-page-open'],['sidebar-settings','sidebar-settings-open']
];
let active=null;
const button=(id,label)=>{
  const el=document.createElement('button'); el.type='button'; el.id=id; el.textContent=label; return el;
};
const settings=document.createElement('dialog');
settings.id='sidebar-settings';
const head=document.createElement('div'); head.className='dialog-heading';
const title=document.createElement('h2'); title.textContent='تنظیمات برنامه';
const back=button('sidebar-settings-back','بازگشت'); back.onclick=()=>settings.close();
head.append(title,back);settings.append(head);
const layout=document.createElement('div');layout.className='settings-layout';
const menu=document.createElement('div');menu.className='settings-tabs f-discrete-tabs f-discrete-vertical';menu.setAttribute('role','tablist');
menu.setAttribute('aria-label','بخش‌های تنظیمات');menu.setAttribute('aria-orientation','vertical');
const content=document.createElement('div');content.className='settings-content';
const groups=[
  ['appearance','ظاهر','sun'],
  ['devices-open','دستگاه‌ها','devices'],['integrations-open','ابزارها','code'],
  ['mcp-open','اتصال‌های MCP','cloud'],['import-open','ورود از ابزارهای دیگر','import'],['knowledge-open','دانش پروژه','book'],['updates-open','به‌روزرسانی','update']
];
const panels=new Map();
let selectedGroup=null,embeddingKey=null,embeddedPage=null;
for(const [id,label,glyph] of groups){
  const option=button('settings-tab-'+id,label);
  option.dataset.settingsKey=id;option.prepend(icon(glyph));option.setAttribute('role','tab');
  option.setAttribute('aria-selected','false');option.tabIndex=-1;
  const panel=document.createElement('section');
  panel.className='settings-tab-panel';panel.id='settings-panel-'+id;
  panel.hidden=true;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',option.id);
  panel.tabIndex=0;
  option.setAttribute('aria-controls',panel.id);
  option.onclick=()=>selectSettings(id);
  menu.append(option);content.append(panel);panels.set(id,panel);
}
layout.append(menu,content);settings.append(layout);
const appearance=panels.get('appearance');
const appearanceTitle=document.createElement('h3');appearanceTitle.textContent='ظاهر برنامه';
const prefsKey='paastacode-appearance';
const appearanceRoot=document.documentElement;
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
const systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
let motionHint;
const variants={
  theme:[['native','پیش‌فرض'],['system','سیستم'],['light','روشن'],['dark','تیره']],
  accent:[['blue','آبی'],['violet','بنفش'],['teal','سبزآبی']],
  text:[['default','معمولی'],['large','درشت'],['larger','درشت‌تر']],
  density:[['default','معمولی'],['compact','فشرده'],['relaxed','باز']],
  width:[['default','معمولی'],['narrow','باریک'],['wide','عریض']],
  motion:[['default','روشن'],['reduce','خاموش']]
};
const defaultAppearance={...Object.fromEntries(Object.entries(variants).map(([name,items])=>[name,items[0][0]])),glass:'plain'};
let savedAppearance={};
try{savedAppearance=JSON.parse(localStorage.getItem(prefsKey)||'{}')||{};}catch{}
const appearancePrefs={...defaultAppearance};
for(const [name,items] of Object.entries(variants))if(items.some(([value])=>value===savedAppearance[name]))appearancePrefs[name]=savedAppearance[name];
if(['soft','liquid'].includes(savedAppearance.glass))appearancePrefs.glass='liquid';
const theme=button('sidebar-setting-theme-toggle','تغییر پوسته');
theme.className='appearance-quick-theme';
const preview=document.createElement('div');preview.className='appearance-preview';
const previewTitle=document.createElement('strong');previewTitle.textContent='پیش‌نمایش گفتگو';
const previewMessage=document.createElement('p');previewMessage.textContent='سلام! متن و فاصلهٔ پیام‌ها این‌طوری دیده می‌شه.';
const previewChrome=document.createElement('div');previewChrome.className='appearance-preview-glass-scene';previewChrome.setAttribute('aria-hidden','true');
previewChrome.append(...Array.from({length:3},()=>document.createElement('span')));
const previewCopy=document.createElement('div');previewCopy.className='appearance-preview-copy';
previewCopy.append(previewTitle,previewMessage);preview.append(previewChrome,previewCopy);
const options=document.createElement('div');options.className='appearance-options';
const optionButtons=[];
const appearanceSegments=[];let segmentsLoad;
let themeChoiceFallback,themeChoiceHost,themeChoiceMount,themeChoiceLoad,motionChoiceFallback,motionChoiceHost,motionChoiceMount;
const labels={theme:'پوسته',accent:'رنگ تأکید',text:'اندازهٔ متن گفتگو',density:'فاصلهٔ پیام‌ها',width:'عرض گفتگو',motion:'حرکت رابط'};
for(const [name,items] of Object.entries(variants)){
  const row=document.createElement('div'),label=document.createElement('strong'),choices=document.createElement('div');
  row.className='appearance-row';row.dataset.appearanceRow=name;label.textContent=labels[name];label.id='appearance-label-'+name;
  choices.className='appearance-choices';choices.setAttribute('role','group');choices.setAttribute('aria-labelledby',label.id);
  for(const [value,text] of items){
    const option=button('appearance-'+name+'-'+value,text);
    option.dataset.appearanceKey=name;option.dataset.appearanceValue=value;
    if(name==='theme'&&['light','dark'].includes(value))option.dataset.preferenceTheme=value;
    option.onclick=()=>{appearancePrefs[name]=value;applyAppearance(true);};optionButtons.push(option);choices.append(option);
  }
  row.append(label,choices);options.append(row);
  if(name==='theme'){
    themeChoiceFallback=choices;
    themeChoiceHost=document.createElement('div');themeChoiceHost.className='appearance-theme-original';
    themeChoiceHost.hidden=true;row.append(themeChoiceHost);
  }else if(name==='motion'){
    motionChoiceFallback=choices;
    motionChoiceHost=document.createElement('div');motionChoiceHost.className='appearance-motion-original';
    motionChoiceHost.hidden=true;row.append(motionChoiceHost);
    motionHint=document.createElement('small');motionHint.className='appearance-motion-hint';motionHint.id='appearance-motion-hint';motionHint.hidden=true;row.append(motionHint);
   }else{
    const host=document.createElement('div');host.className='appearance-segment-original';host.dataset.segment=name;
    host.hidden=true;row.append(host);
    appearanceSegments.push({name,items,label:labels[name],fallback:choices,host});
  }
}
const glassRow=document.createElement('section'),glassCopy=document.createElement('div'),
  glassLabel=document.createElement('strong'),glassBadge=document.createElement('small'),
  glassHint=document.createElement('p'),glassHost=document.createElement('div'),
  glassFallback=button('appearance-glass-fallback','');
glassRow.className='appearance-glass-row';glassRow.dataset.appearanceRow='glass';
glassCopy.className='appearance-glass-copy';
glassLabel.id='appearance-glass-label';glassLabel.textContent='Liquid Glass';
glassBadge.className='appearance-glass-beta';glassBadge.textContent='بتا';
 glassHint.id='appearance-glass-hint';glassHint.textContent='شکست نور و انعکاس ظریف روی شیشه، بدون تغییر رنگ تم.';
glassCopy.append(glassLabel,glassBadge,glassHint);
glassFallback.setAttribute('role','switch');
glassHost.className='appearance-motion-original appearance-glass-original';glassHost.hidden=true;
glassRow.append(glassCopy,glassFallback,glassHost);options.append(glassRow);
let glassMount;
function setGlass(checked){appearancePrefs.glass=checked?'liquid':'plain';applyAppearance(true);}
glassFallback.onclick=()=>setGlass(appearancePrefs.glass!=='liquid');
function updateGlass(){
  const enabled=appearancePrefs.glass==='liquid';
  appearanceRoot.dataset.prefGlass=enabled?'liquid':'plain';
  glassFallback.textContent=enabled?'روشن':'خاموش';
  glassFallback.setAttribute('aria-checked',String(enabled));
  glassMount?.update(enabled);
  for(const control of [glassFallback,glassHost.querySelector('[role=switch]')]){
    if(!control)continue;
    control.removeAttribute('aria-label');
    control.setAttribute('aria-labelledby',glassLabel.id);
    control.setAttribute('aria-describedby',glassHint.id);
  }
}
function mountGlass(api){
  const wasFocused=document.activeElement===glassFallback;
  glassMount=api.mountFarsifyMotion(glassHost,appearancePrefs.glass==='liquid',setGlass);
  if(!glassHost.querySelector('[role=switch]'))return;
  glassHost.hidden=false;glassFallback.hidden=true;updateGlass();
  if(wasFocused)glassHost.querySelector('[role=switch]').focus({preventScroll:true});
}
const foot=document.createElement('div');foot.className='appearance-footer';
const reset=button('appearance-reset','بازنشانی ظاهر');
reset.onclick=()=>{
  Object.assign(appearancePrefs,defaultAppearance);if(appearanceRoot.dataset.theme==='light')get('theme-toggle')?.click();applyAppearance(true);
};
foot.append(theme,reset);
function syncTheme(){
  const light=appearanceRoot.dataset.theme==='light';
  theme.replaceChildren(icon(light?'moon':'sun'),document.createTextNode(light?'تغییر به تیره':'تغییر به روشن'));
}
theme.onclick=()=>{get('theme-toggle')?.click();appearancePrefs.theme=appearanceRoot.dataset.theme==='light'?'light':'dark';applyAppearance(true);};
let applyingTheme=false;
function applyAppearance(save=false){
  const wanted=appearancePrefs.theme==='system'?(systemTheme.matches?'dark':'light'):appearancePrefs.theme;
  if((wanted==='dark'||wanted==='light')&&appearanceRoot.dataset.theme!==wanted){
    applyingTheme=true;try{get('theme-toggle')?.click();}finally{applyingTheme=false;}
  }
  for(const name of ['accent','text','density','width','motion'])appearanceRoot.dataset['pref'+name[0].toUpperCase()+name.slice(1)]=appearancePrefs[name];
  for(const option of optionButtons)option.setAttribute('aria-pressed',String(appearancePrefs[option.dataset.appearanceKey]===option.dataset.appearanceValue));
  if(save){try{localStorage.setItem(prefsKey,JSON.stringify(appearancePrefs));}catch{}}
  themeChoiceMount?.update(appearancePrefs.theme);
  motionChoiceMount?.update(appearancePrefs.motion!=='reduce');
  updateGlass();
  const motionOn=appearancePrefs.motion!=='reduce';
  motionHint.textContent=motionOn&&systemMotion.matches?'کاهش حرکت در سیستم روشن است.':'';
  motionHint.hidden=!motionHint.textContent;
  for(const segment of appearanceSegments)segment.mount?.update(appearancePrefs[segment.name],appearancePrefs.motion==='reduce');
  syncTheme();
}
addEventListener("paastacode:setup-theme",event=>{
  const choice=event.detail?.theme;
  if(!["light","dark"].includes(choice))return;
  appearancePrefs.theme=choice;
  applyAppearance(event.detail.persist===true);
});
systemTheme.addEventListener('change',()=>{if(appearancePrefs.theme==='system')applyAppearance();});
systemMotion.addEventListener('change',()=>applyAppearance());
get('theme-toggle')?.addEventListener('click',()=>{
  if(applyingTheme)return;
  queueMicrotask(()=>{if(appearancePrefs.theme==='native'){syncTheme();return;}
    if(appearancePrefs.theme!==appearanceRoot.dataset.theme){appearancePrefs.theme=appearanceRoot.dataset.theme==='light'?'light':'dark';applyAppearance(true);}
  });
});
const subtitle=document.createElement('p');subtitle.className='muted appearance-subtitle';subtitle.textContent='تنظیمات ظاهر فقط روی همین دستگاه ذخیره می‌شن.';
const languageRow=document.createElement('div'),languageLabel=document.createElement('strong'),languageChoices=document.createElement('div');
languageRow.className='appearance-row';languageLabel.id='appearance-label-locale';languageChoices.className='appearance-choices';
languageChoices.setAttribute('role','group');languageChoices.setAttribute('aria-labelledby',languageLabel.id);
const languageButtons=[['fa','فارسی'],['en','English']].map(([value,label])=>{
  const option=button('appearance-locale-'+value,label);
  option.dataset.preferenceFlag=value;option.lang=value;option.dir=value==='fa'?'rtl':'ltr';option.onclick=()=>setLocale(value);languageChoices.append(option);return [value,option];
});
function paintSettingsLocale(){
  title.textContent=uiText('تنظیمات برنامه');
  back.textContent=uiText('بازگشت');
  menu.setAttribute('aria-label',uiText('بخش‌های تنظیمات'));
  appearanceTitle.textContent=uiText('ظاهر برنامه');
  subtitle.textContent=uiText('تنظیمات ظاهر فقط روی همین دستگاه ذخیره می‌شن.');
  languageLabel.textContent=uiText('زبان برنامه');
  document.getElementById('sidebar-settings-open')?.setAttribute('aria-label',uiText('تنظیمات'));
  for(const [id,label] of groups){
    const option=menu.querySelector('[data-settings-key="'+id+'"]');
    const text=Array.from(option.childNodes).find(node=>node.nodeType===Node.TEXT_NODE);
    if(text)text.nodeValue=uiText(label);
  }
  for(const [name,label] of Object.entries(labels)){
    const row=options.querySelector('[data-appearance-row="'+name+'"] > strong');if(row)row.textContent=uiText(label);
  }
  for(const [value,option] of languageButtons)option.setAttribute('aria-pressed',String(value===uiLocale()));
}
languageRow.append(languageLabel,languageChoices);
appearance.append(appearanceTitle,subtitle,languageRow,preview,options,foot);
paintSettingsLocale();window.addEventListener('paastacode:locale',paintSettingsLocale);
const wallpaperSettings=document.createElement("div");foot.before(wallpaperSettings);reset.addEventListener("click",mountChatWallpaper(wallpaperSettings,main));
queueMicrotask(()=>applyAppearance());
async function loadAppearanceSegments(){
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./farsify-settings-segment.css',import.meta.url);
  const loaded=new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject;});document.head.append(css);
  try{
    const [,api]=await Promise.all([loaded,import('./farsify-settings-segment.js')]);
    for(const segment of appearanceSegments){
      const onChange=value=>{appearancePrefs[segment.name]=value;applyAppearance(true);};
      const transferFocus=segment.fallback.contains(document.activeElement);
      segment.host.hidden=false;
      try{
        segment.mount=api.mountSettingsSegment(segment.host,segment.items,segment.label,onChange,
          appearancePrefs[segment.name],appearancePrefs.motion==='reduce');
      }catch{segment.host.hidden=true;continue;}
      segment.fallback.hidden=true;
      if(transferFocus)segment.host.querySelector('[aria-checked=true]')?.focus({preventScroll:true});
    }
  }catch{css.remove();}
}
function unmountSettings(){
  const previous=embeddedPage;
  embeddedPage=null;
  if(!previous)return;
  previous.classList.remove('settings-embedded');main.append(previous);
  if(previous.open)previous.close();
}
let settingsIndicatorFrame=0;
function positionSettingsIndicator(){
  cancelAnimationFrame(settingsIndicatorFrame);
  settingsIndicatorFrame=requestAnimationFrame(()=>{
    const tab=menu.querySelector('[aria-selected=true]');
    if(!settings.open||!tab||!tab.offsetHeight){delete menu.dataset.indicator;return;}
    menu.style.setProperty('--settings-tab-y',tab.offsetTop+'px');
    menu.style.setProperty('--settings-tab-height',tab.offsetHeight+'px');
    menu.dataset.indicator='ready';
  });
}
const settingsTabResize=new ResizeObserver(positionSettingsIndicator);
settingsTabResize.observe(menu);
for(const tab of menu.children)settingsTabResize.observe(tab);
function selectSettings(key){
  if(selectedGroup===key&&panels.get(key).querySelector('dialog[open]'))return;
  unmountSettings();
  selectedGroup=key;
  for(const item of menu.children){
    const active=item.dataset.settingsKey===key;
    item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;
  }
  for(const [id,panel] of panels)panel.hidden=id!==key;
  positionSettingsIndicator();
  if(key==='appearance'){
    syncTheme();
    segmentsLoad??=loadAppearanceSegments();
    themeChoiceLoad??=import('./farsify-activity.js').then(api=>{
      themeChoiceMount=api.mountFarsifyTheme(themeChoiceHost,appearancePrefs.theme,variants.theme,value=>{
        appearancePrefs.theme=value;applyAppearance(true);
      });
      themeChoiceHost.hidden=false;themeChoiceFallback.hidden=true;
      motionChoiceMount=api.mountFarsifyMotion(motionChoiceHost,appearancePrefs.motion!=='reduce',checked=>{
        appearancePrefs.motion=checked?'default':'reduce';applyAppearance(true);
      });
      motionChoiceHost.hidden=false;motionChoiceFallback.hidden=true;
      mountGlass(api);
    }).catch(()=>{});
    return;
  }
  const target=get(key),slot=panels.get(key);
  slot.querySelector('.settings-unavailable')?.remove();
  if(target&&!target.hidden&&!target.disabled){
    embeddingKey=key;
    try{target.click();}finally{embeddingKey=null;}
    if(embeddedPage)return;
  }
  const fallback=document.createElement('p');fallback.className='muted settings-unavailable';
  fallback.textContent=key==='updates-open'?'به‌روزرسانی از برنامهٔ دسکتاپ در دسترس است.':'این بخش با حساب و فضای کار فعال در دسترسه.';
  slot.append(fallback);
}
menu.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  const list=[...menu.children];
  const index=list.indexOf(event.target);if(index<0)return;
  event.preventDefault();
  const next=event.key==='Home'?0:event.key==='End'?list.length-1:(index+(event.key==='ArrowDown'?1:-1)+list.length)%list.length;
  list[next].focus();list[next].click();
});
settings.addEventListener('close',()=>{if(!settings.open){unmountSettings();selectedGroup=null;delete menu.dataset.indicator;}});
const settingsOpen=button('sidebar-settings-open','تنظیمات');
settingsOpen.className='rail-action';settingsOpen.prepend(icon('sliders'));
const shortcuts=document.createElement('div');
shortcuts.className='rail-shortcuts';
shortcuts.setAttribute('role','group');
shortcuts.setAttribute('aria-label','میان‌برهای ظاهر و تنظیمات');
get('theme-toggle')?.before(shortcuts);
const shortcutIds=['sidebar-settings-open','integrations-open','knowledge-open','theme-toggle','updates-open'];
const controls=[settingsOpen,...shortcutIds.slice(1).map(get).filter(Boolean)];
for(const control of controls){
  const label=()=>{control.title=control.textContent.trim();control.setAttribute('aria-label',control.title);};
  label();
  new MutationObserver(label).observe(control,{childList:true,subtree:true,characterData:true});
  shortcuts.append(control);
}
function placeDesktopControls(){
  const caption=get('desktop-bar'),menu=get('desktop-native-menu');
  if(!caption||!menu||shortcuts.hidden)return;
  // Move original buttons instead of cloning; all persisted preferences and
  // shortcuts keep the same event handlers and keyboard semantics.
  const themeToggle=get('theme-toggle');
  if(themeToggle){themeToggle.classList.remove('rail-action');themeToggle.classList.add('desktop-preference-button');menu.before(themeToggle);}
  settingsOpen.classList.remove('rail-action');
  settingsOpen.classList.add('desktop-preference-button');
  settingsOpen.setAttribute('aria-controls','sidebar-settings');
  menu.before(settingsOpen);
  shortcuts.hidden=true; // Source triggers for the Tools, Knowledge and Update settings tabs.
}
addEventListener('paastacode:desktop-chrome',placeDesktopControls);
placeDesktopControls();
main?.append(settings);
settingsOpen.onclick=()=>{
  settings.showModal();
  selectSettings('appearance');
};
window.paastaSidebarPage=function(page,triggerId){
  if(!page||!main||page.classList.contains('sidebar-page'))return;
  const id=page.id;
  const trigger=()=>get(triggerId);
  const heading=page.querySelector('h2');
  if(heading){ heading.id ||= id+'-title'; page.setAttribute('aria-labelledby',heading.id);heading.tabIndex=-1; }
  page.classList.add('sidebar-page');main.append(page);
  const show=HTMLDialogElement.prototype.show;
  page.showModal=()=>{
    if(page.open){
      if(embeddedPage===page&&active===settings&&!embeddingKey){
        embeddedPage=null;page.classList.remove('settings-embedded');main.append(page);
        active=page;settings.close();main.dataset.sidebarPage=id;trigger()?.setAttribute('aria-current','page');
        get('rail-close')?.click();heading?.focus({preventScroll:true});
      }
      return;
    }
    if(active===settings&&embeddingKey===triggerId&&panels.has(triggerId)){
      embeddedPage=page;
      page.classList.add('settings-embedded');
      panels.get(triggerId).append(page);
      show.call(page);
      page.scrollTop=0;return;
    }
    const previous=active;
    active=page;
    if(previous===settings)unmountSettings();
    previous?.close();
    if(page!==settings&&matchMedia('(max-width:919px)').matches&&document.body.matches('.desktop.split'))document.querySelector('.desktop-workspace-close')?.click();
    show.call(page);
    main.dataset.sidebarPage=id;
    if(page===settings)dispatchEvent(new CustomEvent("paastacode:workspace-settings",{detail:{open:true}}));
    trigger()?.setAttribute('aria-current','page');
    get('rail-close')?.click();
    page.scrollTop=0;heading?.focus({preventScroll:true});
  };
  page.addEventListener('close',()=>{
    if(page.open)return;
    if(active===page||!active&&page===settings)dispatchEvent(new CustomEvent("paastacode:workspace-settings",{detail:{open:false}}));
    if(embeddedPage===page){unmountSettings();if(settings.open)selectSettings('appearance');return;}
    trigger()?.removeAttribute('aria-current');
    if(active!==page) return;
    active=null;delete main.dataset.sidebarPage;
    const teamTitle=id==='agent-page'?main.querySelector('#agent-team-panel:not([hidden]) h2'):null;
    if(teamTitle){teamTitle.focus({preventScroll:true});return;}
    const source=trigger();
    const closedMobileRail=source&&rail?.contains(source)&&matchMedia('(max-width:640px)').matches&&!rail.classList.contains('open');
    const disclosure=source?.closest('details');
    const fallback=get('desk-rail')||get('menu');
    const focusTarget=!closedMobileRail&&source?.getClientRects().length?source:
      !closedMobileRail&&disclosure?.getClientRects().length?disclosure.querySelector('summary'):fallback;
    focusTarget?.focus({preventScroll:true});
  });
};
for(const [id,triggerId] of pairs){
  const page=get(id)||document.querySelector('dialog.'+id);
  if(page){page.id ||= id;window.paastaSidebarPage(page,triggerId);}
}
get('agent-page-open').onclick=()=>get('agent-page').showModal();
get('agent-page-back').onclick=()=>get('agent-page').close();
document.addEventListener('click',event=>{
  if(event.target.closest('#rail :is(#new,#local-tab,#cloud-tab,#sessions button),#project-home'))active?.close();
},{capture:true});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&active?.open&&!document.querySelector('dialog:modal')&&!get('rail-backdrop')?.matches(':not([hidden])')){
    event.preventDefault();active.close();
  }
});
