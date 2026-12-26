const $=id=>document.getElementById(id);
const capability=new URLSearchParams(location.hash.slice(1)).get('cap')||location.pathname.match(/^\/embed\/([^/]+)$/)?.[1];
// Retain the local capability in the fragment so reload works without persistent token storage.
history.replaceState(null,'',location.pathname+(capability&&!location.pathname.startsWith('/embed/')?'#cap='+encodeURIComponent(capability):''));
const frame=$('workbench'),dialog=$('account-dialog');
let state=null,frameRevision=null,refreshing=null,polling=null,generation=0,splashDismissed=false;
let lang=localStorage.getItem('paastacode.lang')==='en'?'en':'fa';
let activeView='workspace',activeTeamId=null,builderOpen=false;

const copy={
  fa:{
    productName:'پاستاکد',
    connecting:'در حال اتصال…',
    splashCaption:'در حال آماده‌سازی فضای کار…',
    openFromApp:'این فضای کار را از داخل پاستاکد باز کنید.',
    signIn:'ورود',
    account:'حساب',
    paastaAccount:'حساب پاستا',
    navWorkspace:'فضای کار',
    navCloud:'پاستاکلود',
    navTeams:'تیم‌ها',
    cloudTitle:'مرکز پاستاکلود',
    cloudSub:'وضعیت حساب، اعتبار، اشتراک و مدل‌های فعال پاستا',
    refresh:'تازه‌سازی',
    manageBilling:'مدیریت اشتراک و کیف پول',
    onboardingTitle:'به پاستاکد خوش آمدید',
    onboardingBody:'برای دسترسی به موجودی کیف پول، اشتراک کدنویسی و فهرست زندهٔ مدل‌های هوش مصنوعی پاستاکلود وارد شوید.',
    signInPaasta:'ورود با پاستا',
    metricAccount:'حساب متصل',
    metricWallet:'موجودی کیف پول',
    metricQuota:'سهمیهٔ هفتگی',
    cloudModelsTitle:'مدل‌های مجاز حساب شما',
    searchModels:'جستجوی مدل…',
    pairPhone:'اتصال گوشی اندروید',
    refreshConnection:'تازه‌سازی اتصال',
    reconnectNoLimit:'اتصال مجدد بدون سقف برنامه',
    signOut:'خروج از حساب',
    noActiveSub:'بدون اشتراک فعال',
    modeSub:'اشتراک',
    modePayg:'PAYG',
    modePaused:'متوقف',
    balance:v=>'موجودی '+v+' تومان',
    weeklyCredits:(r,t)=>'هفتگی '+r+' / '+t+' اعتبار باقی‌مانده',
    weeklyPercent:p=>'هفتگی '+p+'٪ باقی‌مانده',
    resetAt:d=>'بازنشانی '+d,
    connectCrumb:'اتصال',
    accountTitle:'اتصال پاستاکد',
    accountDesc:'از اشتراک کدنویسی یا موجودی پرداخت به‌ازای مصرف پاستاکلود استفاده کنید.',
    verificationLink:'ادامه در مرورگر',
    deviceCode:c=>'کد تأیید: '+c,
    billingLink:'مدیریت اشتراک یا پرداخت به‌ازای مصرف',
    pairingTitle:'اتصال گوشی اندروید',
    pairingDesc:'گوشی متصل‌شده می‌تواند گفتگوهای شما را باز کند و با همین حساب پاستا پیام بفرستد.',
    pairingRemote:'اجازهٔ دسترسی از طریق اینترنت',
    pairingRemoteHelp:'OpenTunnel این پیوند را خارج از شبکهٔ Wi-Fi در دسترس قرار می‌دهد. کد QR را فقط با گوشی خودتان به اشتراک بگذارید.',
    pairingNetwork:'شبکه',
    pairingStart:'نمایش کد QR',
    pairingStop:'قطع اتصال گوشی',
    pairingCopy:'کپی پیوند اتصال',
    pairingPaired:'گوشی متصل است. پاستاکد را باز نگه دارید.',
    pairingNoNet:'به Wi-Fi متصل شوید یا دسترسی از طریق اینترنت را فعال کنید.',
    pairingStarting:'در حال راه‌اندازی اتصال امن اینترنتی…',
    pairingPreparing:'در حال آماده‌سازی اتصال…',
    pairingScan:'کد QR را ظرف دو دقیقه در پاستاکد اندروید اسکن کنید.',
    pairingCopied:'پیوند اتصال کپی شد.',
    pairingCopyFail:'کپی ناموفق بود؛ کد QR را اسکن کنید.',
    updates:'بروزرسانی',
    updateAuto:'بروزرسانی خودکار',
    updateCheck:'بررسی بروزرسانی',
    updateDownload:'دانلود نسخهٔ جدید',
    updateInstall:'راه‌اندازی مجدد و نصب',
    chooseSub:'برای ادامه یک اشتراک یا PAYG در حساب پاستای خود فعال کنید.',
    errAccountChanged:'حساب تغییر کرده است. دوباره تلاش کنید.',
    errConnect:'اتصال به پاستا برقرار نشد. دوباره تلاش کنید یا حساب را در کنسول بررسی کنید.',
    errRefresh:'تازه‌سازی حساب پاستا انجام نشد.',
    teamsHeading:'تیم‌ها و هم‌تیمی‌ها',
    startInSession:'شروع در جلسه جدید',
    copyBrief:'کپی دستور تیم',
    backToTeams:'بازگشت به لیست',
    builderTitle:'چه تیمی برایتان بسازم؟',
    builderSub:'تعداد اعضا، پروژه و نقش‌ها را بنویسید؛ ساختار تیم و رهبر ساخته و ذخیره می‌شود.',
    createTeam:'ساخت تیم',
    teamPromptPlaceholder:'پیام به تیم (با @Architect یا @QA)…',
    builderPlaceholder:'مثلاً: یک تیم ۴ نفره برای پروژه وب با رهبر و متخصص UI/Backend/QA…',
    teamCopied:'دستور تیم در کلیپ‌بورد کپی شد؛ در فضای کار جای‌گذاری کنید.',
    teamCopyFail:'کپی ممکن نشد؛ متن را دستی کپی کنید.',
    statusNow:'اکنون',
    statusReady:'آماده',
    statusOnline:'آنلاین',
    updateLabels:{idle:'آماده برای بررسی',checking:'در حال بررسی بروزرسانی…',available:'بروزرسانی جدید موجود است',current:'پاستاکد بروز است',downloading:'در حال دانلود بروزرسانی…',ready:'آماده برای نصب',error:'بروزرسانی ناموفق بود. دوباره تلاش کنید.',unavailable:'بروزرسانی در این ساخت در دسترس نیست'},
    modelsEmpty:'هنوز مدلی برای این حساب در دسترس نیست.',
    multiplier:'ضریب اعتبار',
    effortLabels:['کم','متوسط','زیاد','بسیار زیاد'],
    langBtn:'EN',
  },
  en:{
    productName:'PaastaCode',
    connecting:'Connecting…',
    splashCaption:'Preparing your workspace…',
    openFromApp:'Open this workspace from PaastaCode.',
    signIn:'Sign in',
    account:'Account',
    paastaAccount:'Paasta account',
    navWorkspace:'Workspace',
    navCloud:'PaastaCloud',
    navTeams:'Teams',
    cloudTitle:'PaastaCloud Hub',
    cloudSub:'Account status, wallet balance, subscription and authorized Paasta models',
    refresh:'Refresh',
    manageBilling:'Manage subscription or PAYG',
    onboardingTitle:'Welcome to PaastaCode',
    onboardingBody:'Sign in to access your wallet balance, coding subscription and live PaastaCloud AI models.',
    signInPaasta:'Sign in with Paasta',
    metricAccount:'Connected account',
    metricWallet:'Wallet balance',
    metricQuota:'Weekly quota',
    cloudModelsTitle:'Authorized models',
    searchModels:'Search models…',
    pairPhone:'Pair Android phone',
    refreshConnection:'Refresh connection',
    reconnectNoLimit:'Reconnect without app limit',
    signOut:'Sign out',
    noActiveSub:'No active subscription',
    modeSub:'Subscription',
    modePayg:'PAYG',
    modePaused:'Paused',
    balance:v=>'Balance '+v+' toman',
    weeklyCredits:(r,t)=>'Weekly '+r+' / '+t+' credits left',
    weeklyPercent:p=>'Weekly '+p+'% remaining',
    resetAt:d=>'Resets '+d,
    connectCrumb:'Connect',
    accountTitle:'Connect PaastaCode',
    accountDesc:'Use your Paasta coding subscription or pay-as-you-go balance.',
    verificationLink:'Continue in browser',
    deviceCode:c=>'Verification code: '+c,
    billingLink:'Manage subscription or PAYG',
    pairingTitle:'Pair your Android phone',
    pairingDesc:'A paired phone can open your sessions and send prompts using this Paasta account.',
    pairingRemote:'Allow access over the internet',
    pairingRemoteHelp:'OpenTunnel makes this pairing link reachable outside your Wi-Fi. Share the QR code only with the phone you want to pair.',
    pairingNetwork:'Network',
    pairingStart:'Show QR code',
    pairingStop:'Disconnect phone',
    pairingCopy:'Copy pairing link',
    pairingPaired:'Phone paired. Keep PaastaCode open.',
    pairingNoNet:'Join a Wi-Fi network or select internet access.',
    pairingStarting:'Starting the secure internet connection…',
    pairingPreparing:'Preparing pairing…',
    pairingScan:'Scan the QR code in PaastaCode on Android within two minutes.',
    pairingCopied:'Pairing link copied.',
    pairingCopyFail:'Could not copy the link. Scan the QR code instead.',
    updates:'Updates',
    updateAuto:'Automatic updates',
    updateCheck:'Check for updates',
    updateDownload:'Download update',
    updateInstall:'Restart and install',
    chooseSub:'Choose a Paasta subscription or PAYG in your account to continue.',
    errAccountChanged:'Your account changed. Please try again.',
    errConnect:'Unable to connect to Paasta. Please retry or check your account in the console.',
    errRefresh:'Your Paasta account could not be refreshed.',
    teamsHeading:'Teams & teammates',
    startInSession:'Start in new session',
    copyBrief:'Copy team brief',
    backToTeams:'Back to list',
    builderTitle:'What team should I build?',
    builderSub:'Describe roles, goals and size; the team structure and leader will be saved locally.',
    createTeam:'Create team',
    teamPromptPlaceholder:'Message your team (@Architect or @QA)…',
    builderPlaceholder:'e.g. A 4-agent web team with Leader, UI, Backend and QA…',
    teamCopied:'Team brief copied; paste it into your workspace session.',
    teamCopyFail:'Could not copy automatically.',
    statusNow:'Now',
    statusReady:'Ready',
    statusOnline:'Online',
    updateLabels:{idle:'Ready to check',checking:'Checking for updates…',available:'Update available',current:'PaastaCode is up to date',downloading:'Downloading update…',ready:'Ready to install',error:'Update failed. Please retry.',unavailable:'Updates are unavailable in this build'},
    modelsEmpty:'No models are authorized for this account yet.',
    multiplier:'Credit weight',
    effortLabels:['Low','Medium','High','Very high'],
    langBtn:'FA',
  },
};
const t=key=>copy[lang][key]??copy.en[key]??key;
const number=value=>value!==null&&value!==undefined&&Number.isFinite(Number(value))?Number(value).toLocaleString('en-US'):'—';

function hideSplash(){
  if(splashDismissed)return;
  splashDismissed=true;
  const el=$('splash');
  if(el)el.classList.add('is-hidden');
}

function applyLocale(){
  document.documentElement.lang=lang;
  document.documentElement.dir=lang==='fa'?'rtl':'ltr';
  $('product-name').textContent=t('productName');
  $('splash-caption').textContent=t('splashCaption');
  $('lang-toggle').textContent=t('langBtn');
  $('updates-open').textContent=t('updates');
  $('account-title').textContent=t('accountTitle');
  $('account-desc').textContent=t('accountDesc');
  $('login').textContent=t('signInPaasta');
  $('verification').textContent=t('verificationLink');
  $('billing').textContent=t('billingLink');
  $('pair-phone').textContent=t('pairPhone');
  $('logout').textContent=t('signOut');
  $('pairing-title').textContent=t('pairingTitle');
  $('pairing-desc').textContent=t('pairingDesc');
  $('pairing-remote-text').textContent=t('pairingRemote');
  $('pairing-remote-help').textContent=t('pairingRemoteHelp');
  $('pairing-network-label').textContent=t('pairingNetwork');
  $('pairing-start').textContent=t('pairingStart');
  $('pairing-stop').textContent=t('pairingStop');
  $('pairing-copy').textContent=t('pairingCopy');
  $('update-auto-label').textContent=t('updateAuto');
  $('update-check').textContent=t('updateCheck');
  $('update-download').textContent=t('updateDownload');
  $('update-install').textContent=t('updateInstall');
  $('cloud-model-search').placeholder=t('searchModels');
  $('team-prompt-input').placeholder=t('teamPromptPlaceholder');
  $('builder-input').placeholder=t('builderPlaceholder');
  for(const el of document.querySelectorAll('[data-i18n]'))el.textContent=t(el.dataset.i18n);
  const effortSelect=$('builder-effort');
  t('effortLabels').forEach((label,idx)=>{if(effortSelect.options[idx]){effortSelect.options[idx].textContent=(lang==='fa'?'تفکر: ':'Effort: ')+label;}});
  if(!capability)$('status').textContent=t('openFromApp');
  else if(frame.hidden)$('status').textContent=t('connecting');
  render();
  renderTeams();
}

function setView(view){
  activeView=view;
  for(const id of ['workspace','cloud','teams']){
    const nav=$('nav-'+id);
    if(nav)nav.classList.toggle('is-active',id===view);
  }
  const hasFrame=frameRevision!==null&&state;
  frame.hidden=view!=='workspace'||!hasFrame;
  $('status').hidden=view!=='workspace'||hasFrame;
  $('view-cloud').hidden=view!=='cloud';
  $('view-teams').hidden=view!=='teams';
  if(view==='cloud')renderCloudModels();
  if(view==='teams')renderTeams();
}

async function api(path,method='GET',body,timeout=20000){
  const response=await fetch('/api/'+path,{method,headers:{Authorization:'Bearer '+capability,...(method==='GET'?{}:{'Content-Type':'application/json','X-PaastaCode-Account':String(state?.accountRevision||1)})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(timeout)});
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(response.status===409?t('errAccountChanged'):(path==='mobile/pairing'&&result.error)||t('errConnect')),{status:response.status});
  return result;
}
function disconnectFrame(){frame.hidden=true;frame.removeAttribute('src');frameRevision=null;}
function showAccount(){if(!dialog.open)dialog.showModal();}
async function mountWorkbench(epoch,force=false){
  if(!force&&frameRevision===state.accountRevision)return;
  // First launch may include starting the engine and migrating its local database.
  const workbench=await api('workbench','GET',undefined,120000);if(epoch!==generation)return;
  if(workbench.accountRevision!==state.accountRevision){disconnectFrame();throw new Error(t('errAccountChanged'));}
  frame.src=workbench.url+'?language='+encodeURIComponent(lang)+'#token='+encodeURIComponent(workbench.token);
  frameRevision=state.accountRevision;
  if(activeView==='workspace'){frame.hidden=false;$('status').hidden=true;}
  setTimeout(hideSplash,550);
}

function setProgressBar(el,percent){
  const clamped=Math.max(0,Math.min(100,Number.isFinite(percent)?percent:0));
  el.value=clamped;
  el.dataset.tone=clamped>=50?'ok':clamped>=20?'warn':'low';
}

function renderCloudModels(){
  const models=Array.isArray(state?.models)?state.models:[];
  const query=($('cloud-model-search').value||'').trim().toLowerCase();
  const filtered=query?models.filter(m=>String(m.name||m.id||'').toLowerCase().includes(query)):models;
  $('cloud-models-count').textContent=number(models.length);
  const container=$('cloud-models-list');
  if(!filtered.length){
    const empty=document.createElement('p');
    empty.className='panel-sub';
    empty.textContent=t('modelsEmpty');
    container.replaceChildren(empty);
    return;
  }
  const nodes=filtered.slice(0,48).map(model=>{
    const card=document.createElement('div');
    card.className='model-card';
    const title=document.createElement('div');
    title.className='model-name';
    title.textContent=model.name||model.id;
    const meta=document.createElement('div');
    meta.className='model-meta';
    const parts=[];
    if(model.input_toman_per_million!=null&&model.output_toman_per_million!=null)parts.push(number(model.input_toman_per_million)+' / '+number(model.output_toman_per_million)+' toman');
    if(model.creditWeight!=null)parts.push(t('multiplier')+' ×'+model.creditWeight);
    meta.textContent=parts.join(' · ')||model.id;
    card.append(title,meta);
    return card;
  });
  container.replaceChildren(...nodes);
}

function render(){
  const connected=state?.connected&&state.account;
  const displayName=connected?(state.account.name||t('account')):t('signIn');
  $('account-label').textContent=displayName;
  $('account-avatar').textContent=connected?(String(displayName).trim()[0]||'پ').toUpperCase():(lang==='fa'?'و':'?');
  $('account-summary').hidden=!connected;
  $('login').hidden=!!connected;
  $('connected-actions').hidden=!connected;
  $('identity').hidden=!connected;
  $('pair-phone').hidden=!state?.configured||!window.paastacodeDesktop;
  $('cloud-signed-out').hidden=!!connected;
  $('cloud-content').hidden=!connected;
  $('cloud-pair-btn').hidden=!state?.configured||!window.paastacodeDesktop;
  if(!connected){
    $('pairing').hidden=true;hidePairingCode();
    $('balance').textContent='';$('weekly').textContent='';$('billing-mode').textContent='';
    setProgressBar($('weekly-bar'),0);
    return;
  }
  $('identity').textContent=state.account.name||t('paastaAccount');
  const reconnectLabel=state.dailyLimitToman!=null?t('reconnectNoLimit'):t('refreshConnection');
  $('reconnect').textContent=reconnectLabel;
  $('cloud-reconnect-btn').textContent=reconnectLabel;
  const balText=t('balance')(number(state.account.balanceToman));
  $('balance').textContent=balText;
  const coding=state.billingStatus,week=coding?.credits?.week;
  const weekPct=week&&week.total>0?Math.round((week.remaining/week.total)*100):coding?.quotas?.week?.remainingPercent??0;
  const weeklyText=week?t('weeklyCredits')(number(week.remaining),number(week.total)):coding?.quotas?.week?t('weeklyPercent')(number(coding.quotas.week.remainingPercent)):t('noActiveSub');
  const resetText=week?.resetAt?t('resetAt')(new Date(week.resetAt).toLocaleString(lang==='fa'?'fa-IR':'en-US')):'—';
  $('weekly').textContent=weeklyText;
  $('weekly').title=week?.resetAt?resetText:'';
  setProgressBar($('weekly-bar'),weekPct);
  const modeText=coding?.mode==='subscription'?t('modeSub'):coding?.mode==='payg'?t('modePayg'):t('modePaused');
  $('billing-mode').textContent=modeText;
  $('billing').href=state.billingUrl||'https://console.paasta.cloud/paastacode';
  // Mirror into PaastaCloud Hub
  $('cloud-account-name').textContent=state.account.name||t('paastaAccount');
  $('cloud-workspace-name').textContent=state.workspace||'—';
  $('cloud-balance').textContent=number(state.account.balanceToman)+' '+(lang==='fa'?'تومان':'toman');
  $('cloud-billing-badge').textContent=modeText;
  $('cloud-weekly-value').textContent=weeklyText;
  setProgressBar($('cloud-weekly-bar'),weekPct);
  $('cloud-reset-text').textContent=resetText;
  const builderModel=$('builder-model');
  const models=Array.isArray(state?.models)?state.models:[];
  const prevModel=builderModel.value;
  builderModel.replaceChildren(...(models.length?models.map(m=>new Option(m.name||m.id,m.id)):[new Option(lang==='fa'?'مدل پیش‌فرض حساب':'Account default model','')]));
  if(prevModel&&models.some(m=>m.id===prevModel))builderModel.value=prevModel;
  if(activeView==='cloud')renderCloudModels();
}

// Teams (local persisted teams inspired by Rakazo / Grok Bot layout)
const defaultTeams=[
  {
    id:'eng-release',
    name:'تیم مهندسی و انتشار',
    nameEn:'Engineering & Release',
    avatar:'L',
    subtitle:'آماده تقسیم کار با @Leader',
    subtitleEn:'Coordinated by @Leader',
    members:[
      {role:'Architect',title:'معمار سیستم',titleEn:'System Architect',desc:'طراحی API، دیتابیس و ماژول‌ها',status:'ready',avatar:'A'},
      {role:'DevOps',title:'عملیات پاستاکلود',titleEn:'PaastaCloud DevOps',desc:'بررسی دیپلوی، لاگ و انتشار',status:'online',avatar:'D'},
      {role:'Reviewer',title:'تحقیق و طراحی RTL',titleEn:'RTL & UX Lead',desc:'بهبود تجربهٔ کاربری و فارسی‌سازی',status:'online',avatar:'R'},
      {role:'QA',title:'بازبین و تست',titleEn:'QA & Review',desc:'بررسی متقابل و رفع باگ',status:'ready',avatar:'Q'},
    ],
    messages:[
      {author:'@Leader',text:'@Architect معماری فیچر جدید را بنویس، @DevOps وضعیت دیپلوی را چک کن و @QA تست‌ها را آماده کن.',user:true},
      {author:'معمار سیستم (@Architect)',text:'ساختار ماژول‌ها، قرارداد API و اسکیمای داده بررسی شد. پیشنهاد آمادهٔ انتقال به @DevOps و @QA است.'},
      {author:'عملیات پاستاکلود (@DevOps)',text:'اتصال و بررسی سرویس‌ها آماده است. با دستور شما گزارش وضعیت و انتشار اجرا می‌شود.'},
      {author:'بازبین و تست (@QA)',text:'چک‌لیست تست و بازبینی آماده است؛ روی «شروع در جلسه جدید» بزنید تا دستور تیم در فضای کار اجرا شود.'},
    ],
  },
];
function loadTeams(){
  try{
    const raw=localStorage.getItem('paastacode.teams');
    const parsed=raw?JSON.parse(raw):null;
    if(Array.isArray(parsed)&&parsed.length)return parsed;
  }catch{}
  return defaultTeams;
}
function saveTeams(teams){
  try{localStorage.setItem('paastacode.teams',JSON.stringify(teams));}catch{}
}
let teams=loadTeams();
activeTeamId=teams[0]?.id||null;

function buildBrief(team,extra=''){
  const lines=[
    'Team: '+(lang==='fa'?team.name:team.nameEn||team.name),
    'Members:',
    ...team.members.map(m=>'- @'+m.role+' ('+(lang==='fa'?m.title:m.titleEn||m.title)+'): '+m.desc),
  ];
  if(extra)lines.push('Task: '+extra);
  return lines.join('\n');
}

function renderTeams(){
  const list=$('teams-list');
  const members=$('team-members-list');
  const active=teams.find(item=>item.id===activeTeamId)||teams[0];
  if(active)activeTeamId=active.id;
  list.replaceChildren(...teams.map(team=>{
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='team-item'+(team.id===activeTeamId?' is-active':'');
    const av=document.createElement('span');av.className='team-avatar';av.textContent=team.avatar||'T';
    const tx=document.createElement('div');tx.className='team-item-text';
    const ti=document.createElement('div');ti.className='team-item-title';ti.textContent=lang==='fa'?team.name:team.nameEn||team.name;
    const su=document.createElement('div');su.className='team-item-sub';su.textContent=lang==='fa'?team.subtitle:team.subtitleEn||team.subtitle;
    tx.append(ti,su);
    const st=document.createElement('span');st.className='status-dot is-online';st.textContent=t('statusNow');
    btn.append(av,tx,st);
    btn.onclick=()=>{activeTeamId=team.id;builderOpen=false;renderTeams();};
    return btn;
  }));
  $('team-chat-view').hidden=builderOpen;
  $('team-builder-view').hidden=!builderOpen;
  if(!active)return;
  $('active-team-avatar').textContent=active.avatar||'T';
  $('active-team-name').textContent=lang==='fa'?active.name:active.nameEn||active.name;
  $('active-team-meta').textContent=(lang==='fa'?active.members.length+' هم‌تیمی فعال · الگوی @Leader':active.members.length+' active agents · @Leader pattern');
  members.replaceChildren(...active.members.map(member=>{
    const row=document.createElement('div');row.className='member-item';
    const av=document.createElement('span');av.className='avatar-chip';av.textContent=member.avatar||member.role[0];
    const tx=document.createElement('div');tx.className='team-item-text';
    const ti=document.createElement('div');ti.className='team-item-title';ti.textContent=lang==='fa'?member.title:member.titleEn||member.title;
    const su=document.createElement('div');su.className='team-item-sub';su.textContent=member.desc;
    tx.append(ti,su);
    const st=document.createElement('span');st.className='status-dot'+(member.status==='online'?' is-online':'');
    st.textContent=member.status==='online'?t('statusOnline'):t('statusReady');
    row.append(av,tx,st);
    return row;
  }));
  $('team-messages').replaceChildren(...(active.messages||[]).map(msg=>{
    const card=document.createElement('article');
    card.className='team-msg'+(msg.user?' is-user':'');
    const head=document.createElement('div');head.className='team-msg-head';head.textContent=msg.author;
    const body=document.createElement('p');body.className='team-msg-body';body.textContent=msg.text;
    card.append(head,body);
    return card;
  }));
}

$('team-new-btn').onclick=()=>{builderOpen=true;renderTeams();$('builder-input').focus();};
$('builder-back-btn').onclick=()=>{builderOpen=false;renderTeams();};
$('builder-form').onsubmit=event=>{
  event.preventDefault();
  const text=$('builder-input').value.trim();
  if(!text)return;
  const effort=$('builder-effort').value;
  const modelName=$('builder-model').selectedOptions[0]?.textContent||'';
  const id='team-'+Date.now();
  const newTeam={
    id,
    name:text.slice(0,36),
    nameEn:text.slice(0,36),
    avatar:(text[0]||'T').toUpperCase(),
    subtitle:(modelName?modelName+' · ':'')+effort,
    subtitleEn:(modelName?modelName+' · ':'')+effort,
    members:[
      {role:'Leader',title:'رهبر تیم',titleEn:'Team Leader',desc:'هماهنگی اعضا و تقسیم وظایف',status:'online',avatar:'L'},
      {role:'Architect',title:'معمار',titleEn:'Architect',desc:'طراحی ساختار و قراردادها',status:'ready',avatar:'A'},
      {role:'Builder',title:'سازنده',titleEn:'Builder',desc:'پیاده‌سازی سریع و تمیز',status:'online',avatar:'B'},
      {role:'QA',title:'بازبین و تست',titleEn:'QA Reviewer',desc:'راستی‌آزمایی و رفع خطا',status:'ready',avatar:'Q'},
    ],
    messages:[
      {author:'@User',text,user:true},
      {author:'@Leader',text:(lang==='fa'?'تیم با مدل ':'Team created with ')+(modelName||'default')+(lang==='fa'?' و سطح تفکر «':' and effort ')+effort+(lang==='fa'?'» ساخته شد. برای اجرا روی «شروع در جلسه جدید» بزنید.':' . Click Start in new session to run.')},
    ],
  };
  teams=[newTeam,...teams];
  saveTeams(teams);
  activeTeamId=id;
  builderOpen=false;
  $('builder-input').value='';
  renderTeams();
};
$('team-prompt-form').onsubmit=async event=>{
  event.preventDefault();
  const active=teams.find(item=>item.id===activeTeamId);
  const text=$('team-prompt-input').value.trim();
  if(!active||!text)return;
  active.messages=[...(active.messages||[]),{author:'@User',text,user:true}];
  saveTeams(teams);
  $('team-prompt-input').value='';
  renderTeams();
  await navigator.clipboard.writeText(buildBrief(active,text)).then(
    ()=>{$('team-feedback').textContent=t('teamCopied');},
    ()=>{$('team-feedback').textContent=t('teamCopyFail');},
  );
};
$('team-launch-btn').onclick=async()=>{
  const active=teams.find(item=>item.id===activeTeamId);
  if(!active)return;
  await navigator.clipboard.writeText(buildBrief(active)).catch(()=>{});
  setView('workspace');
};

// Pairing
let pairingLink=null,pairingTimer=null,pairingAttempt=0,pairingBusy=false;
function renderPairingMode(){
  const remote=$('pairing-remote').checked;
  $('pairing-network-label').hidden=remote;
  $('pairing-network').hidden=remote;
  $('pairing-remote-help').hidden=!remote;
  $('pairing-start').disabled=pairingBusy||(!remote&&!$('pairing-network').options.length);
}
function hidePairingCode(){
  clearTimeout(pairingTimer);
  pairingLink=null;
  $('pairing-qr').hidden=true;
  $('pairing-copy').hidden=true;
}
async function refreshPairing(){
  const result=await api('mobile/pairing');
  const selector=$('pairing-network'),previous=selector.value;
  selector.replaceChildren(...result.networks.map(({name,address})=>new Option(name+' ('+address+')',address)));
  if(result.networks.some(network=>network.address===previous))selector.value=previous;
  renderPairingMode();
  $('pairing-stop').hidden=!result.active;
  $('pairing-status').textContent=result.paired?t('pairingPaired'):result.networks.length||$('pairing-remote').checked?'':t('pairingNoNet');
  return result;
}
$('pair-phone').onclick=async()=>{
  $('pairing').hidden=!$('pairing').hidden;
  if(!$('pairing').hidden)try{await refreshPairing();}catch(error){$('pairing-status').textContent=error.message;}
};
$('pairing-remote').onchange=()=>{
  renderPairingMode();
  $('pairing-status').textContent='';
};
$('pairing-start').onclick=async()=>{
  const attempt=++pairingAttempt,remote=$('pairing-remote').checked;
  pairingBusy=true;hidePairingCode();renderPairingMode();$('pairing-remote').disabled=true;$('pairing-stop').hidden=false;
  $('pairing-status').textContent=remote?t('pairingStarting'):t('pairingPreparing');
  try{
    const result=await api('mobile/pairing','POST',{address:$('pairing-network').value,remote},170000);
    if(attempt!==pairingAttempt)return;
    const canvas=$('pairing-qr'),scale=5,border=4;
    canvas.width=canvas.height=(result.modules.length+2*border)*scale;
    const context=canvas.getContext('2d');
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.fillStyle='#000';
    result.modules.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)context.fillRect((x+border)*scale,(y+border)*scale,scale,scale);}));
    pairingLink=result.link;canvas.hidden=false;$('pairing-copy').hidden=false;$('pairing-stop').hidden=false;
    $('pairing-status').textContent=t('pairingScan');
    pairingTimer=setTimeout(()=>{hidePairingCode();void refreshPairing().catch(()=>{});},Math.max(0,result.expiresAt-Date.now()));
  }catch(error){
    if(attempt===pairingAttempt){$('pairing-status').textContent=error.message;$('pairing-stop').hidden=true;}
  }finally{
    if(attempt===pairingAttempt){pairingBusy=false;$('pairing-remote').disabled=false;renderPairingMode();}
  }
};
$('pairing-copy').onclick=async()=>{
  if(pairingLink)await navigator.clipboard.writeText(pairingLink).then(
    ()=>$('pairing-status').textContent=t('pairingCopied'),
    ()=>$('pairing-status').textContent=t('pairingCopyFail'),
  );
};
$('pairing-stop').onclick=async()=>{
  pairingAttempt++;pairingBusy=false;
  $('pairing-remote').disabled=false;
  try{await api('mobile/pairing','DELETE');hidePairingCode();await refreshPairing();}
  catch(error){$('pairing-status').textContent=error.message;}
};

async function refresh(){
  if(refreshing)return refreshing;
  const epoch=generation;
  refreshing=(async()=>{
    const next=await api('state');if(epoch!==generation)return;
    if(state?.accountRevision!==next.accountRevision)disconnectFrame();
    state=next;render();
    if(!state.connected){
      const first=frameRevision!==state.accountRevision;
      await mountWorkbench(epoch);
      if(first){$('account-status').textContent='';showAccount();}
      return;
    }
    if(state.error){disconnectFrame();throw new Error(t('errRefresh'));}
    if(!state.configured&&state.billingStatus?.canConnectWithoutLimit){await api('connect','POST',{});const connected=await api('state');if(epoch!==generation)return;state=connected;render();}
    if(!state.configured){await mountWorkbench(epoch);$('account-status').textContent=t('chooseSub');showAccount();return;}
    await mountWorkbench(epoch);
    if(activeView==='workspace')$('status').hidden=true;
    $('account-status').textContent='';
    $('verification').hidden=true;$('device-code').hidden=true;
    if(dialog.open&&!dialog.dataset.manual)dialog.close();
  })().catch(error=>{if(epoch!==generation)return;hideSplash();$('account-status').textContent=error.message;$('status').textContent=error.message;if(activeView==='workspace')$('status').hidden=false;}).finally(()=>{refreshing=null;});
  return refreshing;
}

// Navigation & UI Controls
$('nav-workspace').onclick=()=>setView('workspace');
$('nav-cloud').onclick=()=>setView('cloud');
$('nav-teams').onclick=()=>setView('teams');
$('sidebar-toggle').onclick=()=>{
  const collapsed=$('sidebar').dataset.collapsed==='true';
  $('sidebar').dataset.collapsed=collapsed?'false':'true';
};
$('lang-toggle').onclick=()=>{
  lang=lang==='fa'?'en':'fa';
  localStorage.setItem('paastacode.lang',lang);
  applyLocale();
  if(state&&frameRevision!==null)void mountWorkbench(generation,true).catch(()=>{});
};
$('cloud-refresh').onclick=()=>void refresh();
$('cloud-manage').onclick=()=>$('billing').click();
$('cloud-login-btn').onclick=()=>{dialog.dataset.manual='true';showAccount();$('login').click();};
$('cloud-pair-btn').onclick=()=>{dialog.dataset.manual='true';showAccount();$('pair-phone').click();};
$('cloud-reconnect-btn').onclick=()=>$('reconnect').click();
$('cloud-logout-btn').onclick=()=>$('logout').click();
$('cloud-model-search').oninput=()=>renderCloudModels();

$('account').onclick=()=>{dialog.dataset.manual='true';showAccount();};
$('close-account').onclick=()=>{delete dialog.dataset.manual;dialog.close();};
$('login').onclick=async()=>{
  $('login').disabled=true;$('account-status').textContent='';
  try{
    const result=await api('login','POST',{});
    $('verification').href=result.url;$('verification').hidden=false;
    $('device-code').textContent=t('deviceCode')(result.code);$('device-code').hidden=false;
    $('verification').click();
    if(polling)clearInterval(polling);
    let pending=false;
    polling=setInterval(async()=>{if(pending)return;pending=true;try{const result=await api('login/poll','POST',{});if(!result.pending){clearInterval(polling);polling=null;delete dialog.dataset.manual;await refresh();}}catch(error){clearInterval(polling);polling=null;$('account-status').textContent=error.message;}finally{pending=false;}},3000);
  }catch(error){$('account-status').textContent=error.message;}finally{$('login').disabled=false;}
};
$('billing').onclick=async event=>{
  const desktop=window.paastacodeDesktop;
  if(!desktop?.billing)return;
  event.preventDefault();
  $('account-status').textContent='';
  try{await desktop.billing('open');}
  catch(error){dialog.dataset.manual='true';showAccount();$('account-status').textContent=error.message;}
};
$('billing-mode').onclick=()=>$('billing').click();
window.paastacodeDesktop?.onBillingClosed?.(()=>void refresh());
$('reconnect').onclick=async()=>{try{if(state.dailyLimitToman!=null){await $('logout').onclick();await $('login').onclick();return;}await api('connect','POST',{});delete dialog.dataset.manual;await refresh();}catch(error){$('account-status').textContent=error.message;}};
$('logout').onclick=async()=>{
  generation++;disconnectFrame();if(polling){clearInterval(polling);polling=null;}
  $('logout').disabled=true;
  try{await api('logout','POST',{});state=null;render();await window.paastacodeDesktop?.billing?.('sign-out').catch(()=>{});$('verification').hidden=true;$('device-code').hidden=true;$('account-status').textContent='';}
  catch(error){$('account-status').textContent=error.message;}
  finally{$('logout').disabled=false;await refreshing;await refresh();}
};
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='paastacode:account'){dialog.dataset.manual='true';showAccount();}});

if(window.paastacodeDesktop?.update){
  const desktop=window.paastacodeDesktop;
  const renderUpdate=next=>{
    const labels=copy[lang].updateLabels;
    $('update-status').textContent=(labels[next.phase]||labels.error)+(next.availableVersion?' · '+next.availableVersion:'');
    $('update-automatic').checked=next.automatic;
    $('update-download').hidden=next.phase!=='available';
    $('update-install').hidden=next.phase!=='ready';
    $('update-check').disabled=['checking','downloading','unavailable'].includes(next.phase);
  };
  const update=async(action,value)=>{try{renderUpdate(await desktop.update(action,value));}catch{$('update-status').textContent=copy[lang].updateLabels.error;}};
  desktop.onUpdate(renderUpdate);$('updates-open').hidden=false;
  $('updates-open').onclick=()=>{dialog.dataset.manual='true';showAccount();$('update-controls').hidden=false;void update('state');};
  for(const action of ['check','download','install'])$('update-'+action).onclick=()=>void update(action);
  $('update-automatic').onchange=()=>void update('automatic',$('update-automatic').checked);
}

applyLocale();
// Safety net so splash never blocks the screen even if startup takes longer than expected.
setTimeout(hideSplash,2600);
if(capability){await refresh();setInterval(()=>void refresh(),15000);window.addEventListener('focus',()=>void refresh());}
else{hideSplash();$('status').textContent=t('openFromApp');$('account').disabled=true;}
