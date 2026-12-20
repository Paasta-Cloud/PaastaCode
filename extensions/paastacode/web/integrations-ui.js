// Shared settings for the local web app, desktop, hosted workspace and native VS Code panel.
globalThis.paastacodeIntegrations=function({api:request,button,openExternal,importSkill,page,scopedDirectory=()=>false}){
  const symbols={login:'M14 4h6v16h-6m-2-12 4 4-4 4M3 12h13',remove:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7',enable:'M8 5v14l11-7z',disable:'M9 5v14m6-14v14',chevron:'m9 6 6 6-6 6',search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6',tools:'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zm7 10v4',design:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',book:'M12 5v15M3 4h5l4 2 4-2h5v15h-5l-4 2-4-2H3z',tasks:'m3 6 2 2 3-4m3 2h10M3 13h3m5 0h10M3 20h3m5 0h10',desktop:'M3 3h18v14H3zm4 18h10m-5-4v4',text:'M4 5h16m-8 0v15m-4 0h8',code:'m8 6-6 6 6 6m8-12 6 6-6 6',network:'M12 2v5m0 10v5M2 12h5m10 0h5M8 8h8v8H8z',browser:'M3 3h18v18H3zm0 5h18',close:'m6 6 12 12M6 18 18 6',plus:'M12 4v16M4 12h16',refresh:'M20 7a8 8 0 1 0 0 10M20 3v5h-5'};
  function glyph(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'integration-icon'}))svg.setAttribute(key,value);const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',symbols[name]||symbols.tools);svg.append(path);return svg;}
  // First-party application marks only; catalogue data cannot supply image URLs.
  const logos={github:'svg',telegram:'svg',bale:'png',rubika:'png',eitaa:'png','microsoft-learn':'png'};
  function presetMark(item){
    if(!Object.hasOwn(logos,item.id))return glyph(item.icon);
    const img=document.createElement('img');img.className='integration-brand';img.alt='';img.width=24;img.height=24;
    img.src='/mcp-icons/'+item.id+'.'+logos[item.id];img.dataset.brand=item.id;
    img.addEventListener('error',()=>img.replaceWith(glyph(item.icon)),{once:true});return img;
  }
  if(!button.querySelector('svg'))button.prepend(glyph(page==='tools'?'book':'tools'));
  const dialog=document.createElement('dialog');dialog.className='integrations-dialog';dialog.setAttribute('aria-labelledby','integrations-title');
  dialog.innerHTML=`<div class="integrations-heading"><h2 id="integrations-title">ابزارها و مهارت‌ها</h2><button type="button" data-close aria-label="بستن تنظیمات ابزارها">بستن</button></div><p class="integrations-hint">تنظیمات این پروژه برای حساب فعلی شماست. ابزارهای متصل در اجرای درخواست‌ها در دسترس پاستاکد قرار می‌گیرند.</p><p class="integrations-message" role="status"></p><nav class="integrations-tabs" aria-label="نوع ابزار"><button type="button" data-tab="mcp" aria-pressed="true">سرورهای MCP</button><button type="button" data-tab="skills" aria-pressed="false">مهارت‌ها</button><button type="button" data-tab="browser" aria-pressed="false">مرورگر</button><button type="button" data-tab="network" aria-pressed="false">پراکسی</button></nav>
  <section data-panel="mcp"><h3>اتصال‌های آماده</h3><p class="integrations-hint">فقط ابزار موردنیاز را فعال کنید. دسترسی هر سرویس را هنگام ورود انتخاب می‌کنید.</p><div data-mcp-catalog class="integration-catalog"></div><div class="integrations-heading"><h3>سرورهای متصل</h3><button type="button" data-refresh>تازه‌سازی</button></div><div data-servers></div><details><summary>افزودن سرور MCP</summary><form data-mcp-form><label>نام اتصال<input name="name" dir="ltr" required maxlength="64" placeholder="figma"></label><label>نوع اتصال<select name="type"><option value="remote">راه دور · HTTPS</option><option value="local">محلی · فرمان</option></select></label><label data-remote>نشانی سرور<input name="url" dir="ltr" type="url" placeholder="https://mcp.figma.com/mcp"></label><label data-local hidden>برنامه و آرگومان‌ها · آرایهٔ JSON<textarea name="command" dir="ltr" placeholder='["npx", "-y", "your-mcp-server"]' rows="3"></textarea></label><details><summary>هدر یا متغیر محیطی</summary><label>JSON · فقط برای این اتصال<textarea name="secrets" dir="ltr" rows="3" autocomplete="off" spellcheck="false" placeholder='{"Authorization":"Bearer …"}'></textarea></label><p>این مقدارها به حساب ابری گفتگو فرستاده نمی‌شوند و پس از ذخیره نمایش داده نمی‌شوند.</p></details><p>سرور محلی با دسترسی شما اجرا می‌شود. فقط سروری را اضافه کنید که به آن اعتماد دارید.</p><button type="submit">ذخیره و اتصال</button><button type="button" data-figma>پر کردن تنظیمات Figma</button></form></details><section data-oauth hidden><h3>تأیید اتصال</h3><p>ورود را در مرورگر انجام دهید. اگر صفحهٔ بازگشت باز نشد، نشانی کامل همان صفحه را اینجا وارد کنید.</p><a data-auth-link target="_blank" rel="noopener noreferrer">باز کردن صفحهٔ ورود</a><form data-auth-form><label>نشانی بازگشت<input name="callback" dir="ltr" type="url" required autocomplete="off"></label><button type="submit">تکمیل اتصال</button></form></section></section>
  <section data-panel="skills" hidden><div data-workspace-tools></div><h3>مهارت‌های آماده</h3><p class="integrations-hint">راهنمای تخصصی برای کارهای پرتکرار؛ با انتخاب شما به همین پروژه اضافه می‌شود.</p><div data-skill-catalog class="integration-catalog"></div><h3>مهارت‌های پروژه</h3><p>مهارت، دستورالعمل تخصصی و فایل‌های همراه آن است. پاستاکد بر اساس توضیح مهارت، زمان استفاده از آن را تشخیص می‌دهد.</p><div data-skills></div><details><summary>افزودن مهارت</summary><form data-skill-form><div class="integrations-heading"><button type="button" data-import-skill>انتخاب SKILL.md</button><label class="integrations-file"><span class="sr-only">پوشهٔ مهارت</span><input data-skill-directory aria-label="پوشهٔ مهارت" type="file" webkitdirectory multiple></label></div><input data-skill-file type="file" accept=".md,text/markdown" hidden><label>نام مهارت<input name="name" required dir="ltr" maxlength="64" placeholder="frontend-review"></label><label>چه زمانی از این مهارت استفاده شود؟<input name="description" required maxlength="1024"></label><label>دستورالعمل‌ها<textarea name="instructions" required rows="8" maxlength="128000"></textarea></label><p data-skill-files></p><button type="submit">ذخیرهٔ مهارت</button></form></details></section>
  <section data-panel="browser" hidden><h3>مرورگر برای توسعه و تست</h3><p>پاستاکد می‌تواند صفحه را باز کند، کلیک کند، فرم را پر کند، خطاها را بررسی کند و تصویر بگیرد. خروجی ابزارها در همان گفتگو دیده می‌شود.</p><p data-browser-status></p><button type="button" data-browser-toggle></button><p>یک پروفایل موقت و جدا باز می‌شود؛ تب‌ها و ورودهای مرورگر شخصی شما در اختیار عامل قرار نمی‌گیرند. در حالت «با تأیید شما»، اجرای ابزارها نیاز به تأیید دارد.</p><p>روی ویندوز از Edge و روی مک و لینوکس از Chrome استفاده می‌شود. مرورگر در فضای ابری هنوز در دسترس نیست.</p></section>
  <section data-panel="network" hidden><h3>پراکسی اتصال‌های بیرونی</h3><p>اگر دسترسی به سرویس‌هایی مثل Figma محدود است، پراکسی خودتان را وارد کنید. این تنظیم برای موتور همین پروژه است؛ اتصال به پاستا و سرویس‌های محلی مستقیم می‌ماند.</p><form data-proxy-form><label class="integration-check"><input type="checkbox" role="switch" name="enabled">استفاده از پراکسی</label><label>نشانی پراکسی<input name="url" dir="ltr" required value="http://127.0.0.1:2080" placeholder="socks5://127.0.0.1:2080" autocomplete="off" spellcheck="false"></label><p class="integrations-hint">HTTP، HTTPS یا SOCKS5؛ نمونه: <bdi dir="ltr">socks5://127.0.0.1:2080</bdi></p><details><summary>پراکسی دارای رمز</summary><label>نام کاربری<input name="username" dir="ltr" autocomplete="off" maxlength="255"></label><label>رمز عبور<input name="password" type="password" dir="ltr" autocomplete="new-password" maxlength="255"></label><p data-proxy-password-note></p><label class="integration-check"><input type="checkbox" name="clearPassword">پاک کردن رمز ذخیره‌شده</label></details><button type="submit">ذخیرهٔ تنظیمات پراکسی</button></form><p>پراکسی باید روی دستگاهی که موتور پروژه را اجرا می‌کند در دسترس باشد. نشانی <bdi dir="ltr">127.0.0.1</bdi> به همان دستگاه اشاره می‌کند. صفحهٔ ورود در مرورگر از تنظیمات شبکهٔ مرورگر استفاده می‌کند.</p><p>این گزینه پراکسی نصب نمی‌کند. برنامهٔ پراکسی را جداگانه اجرا کنید. اگر اتصال ناموفق بود، نشانی، پورت و وضعیت برنامه را بررسی کنید و در برگهٔ MCP «تازه‌سازی» را بزنید.</p></section>`;
  const parked=document.createDocumentFragment(), initial=page==='tools'?'skills':'mcp';
  if(page){
    dialog.id=page+'-page';
    dialog.dataset.integrationsPage=page;
    const h=dialog.querySelector('h2');h.id=dialog.id+'-title';h.textContent=page==='mcp'?'اتصال‌های MCP':'ابزارها و مهارت‌ها';
    dialog.setAttribute('aria-labelledby',h.id);
    dialog.querySelector('.integrations-heading').classList.add('dialog-heading');
    const close=dialog.querySelector('[data-close]');close.textContent='بازگشت';close.setAttribute('aria-label','بازگشت');
    dialog.querySelector('.integrations-hint').classList.add('integration-intro');
  }
  document.body.append(dialog);for(const [selector,name] of [['[data-close]','close'],['[data-tab=mcp]','tools'],['[data-tab=skills]','book'],['[data-tab=browser]','browser'],['[data-tab=network]','network'],['[data-refresh]','refresh'],['[data-import-skill]','book']])dialog.querySelector(selector).prepend(glyph(name));let current,authName,files=[],serial=0;
  const managedScopedNames=new Set(['filesystem','git','firecrawl']);
  const api=async(...args)=>{if((scopedDirectory()||current?.restricted===true)&&args[1]==='POST'&&(args[0]!=='integrations'||args[2]?.kind!=='mcp'||args[2].action!=='toggle'||!managedScopedNames.has(args[2].name)||typeof args[2].enabled!=='boolean'))throw new Error('این عملیات در فهرست محدود MCP در دسترس نیست.');const version=serial,result=await request(...args);if(version!==serial)throw new Error('تنظیمات این پنجره تغییر کرده است.');return result;};
  const q=value=>dialog.querySelector(value)||parked.querySelector(value),message=text=>{q('[role=status]').textContent=text;};
  const statuses={template:'قالب آفلاین',configured:'پیکربندی شده',verified:'تأیید شده',connected:'متصل',disabled:'غیرفعال',disconnected:'قطع',failed:'اتصال ناموفق؛ تنظیمات و دسترسی شبکه را بررسی کنید',needs_auth:'نیاز به ورود',needs_client_registration:'نیاز به ثبت برنامه در سرویس مقصد'};
  const action=(text,work)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=()=>run(b,work);return b;};
  function lock(value){for(const node of dialog.querySelectorAll('button,input,textarea,select'))if(!node.hasAttribute('data-close')&&!node.hasAttribute('data-tab')&&!node.hasAttribute('data-settings-panel'))node.disabled=value||node.dataset.installed==='true'||node.dataset.unavailable==='true';}
  async function run(control,work,{quiet=false}={}){if(control?.disabled)return;const version=serial;let feedback;lock(true);if(control)control.setAttribute('aria-busy','true');message('در حال انجام…');try{feedback=await work();if(version===serial)message(feedback?.message||(quiet?'':'تنظیمات به‌روز شد.'));}catch(error){if(version===serial)message(error.message||'عملیات انجام نشد؛ دوباره تلاش کنید.');}finally{if(version===serial&&current){lock(false);const focus=feedback?.focus||control;if(focus?.isConnected){focus.focus();focus.scrollIntoView({block:'nearest'});}}if(control)control.removeAttribute('aria-busy');}}
  function guidedConnection(item,existing,anchor){
    q('[data-mcp-setup]')?.remove();
    const form=document.createElement('form');form.className='mcp-guided-setup';form.dataset.mcpSetup='';
    const title=document.createElement('h4');title.textContent='تنظیم اتصال '+item.name;
    const hint=document.createElement('p');hint.textContent=item.setup;
    const heading=document.createElement('label'),token=document.createElement('input');
    heading.textContent=item.setupKind==='github'?'توکن دسترسی GitHub (فقط‌خواندنی)':'توکن ربات';
    token.type='password';token.dir='ltr';token.autocomplete='new-password';token.required=true;token.spellcheck=false;heading.append(token);
    const destination=document.createElement('textarea');destination.rows=2;destination.dir='ltr';destination.spellcheck=false;
    const label=document.createElement('label');label.textContent='شناسهٔ مقصدهای مجاز (هر خط یکی)';label.append(destination);
    form.append(title,hint,heading);
    if(item.setupKind==='messenger'){
      destination.value=(existing?.destinations||[]).join('\\n');destination.required=true;form.append(label);
    }
    const actions=document.createElement('div');actions.className='integration-actions';
    const submit=document.createElement('button'),cancel=document.createElement('button');
    submit.type='submit';submit.textContent='ذخیرهٔ اتصال';cancel.type='button';cancel.textContent='انصراف';
    cancel.onclick=()=>{token.value='';form.remove();if(anchor?.isConnected)anchor.focus();};
    actions.append(submit,cancel);form.append(actions);
    form.onsubmit=event=>{
      event.preventDefault();const secret=token.value.trim(),destinations=destination.value.split(/[,،\\n]+/).map(x=>x.trim()).filter(Boolean);
      if(!secret||item.setupKind==='messenger'&&!destinations.length){message('توکن و مقصدهای لازم را وارد کنید.');return;}
      token.value='';
      void run(submit,async()=>{
        if(item.setupKind==='github')await update({kind:'mcp',action:'preset',name:item.id,token:secret});
        else{await api('integrations/messenger','POST',{provider:item.id,action:'save',token:secret,destinations});await load();}
        form.remove();return {message:'تنظیمات اتصال ذخیره شد.'};
      });
    };
    q('[data-panel=mcp]').insertBefore(form,q('[data-servers]'));form.scrollIntoView({block:'nearest'});token.focus();
  }
  function iconControl(button,label,mark,actionName){
    button.classList.add('integration-icon-control');
    button.dataset.integrationAction=actionName;
    button.setAttribute('aria-label',label);
    button.title=label;
    button.replaceChildren(glyph(mark));
    return button;
  }
  iconControl(q('[data-refresh]'),'تازه‌سازی','refresh','refresh');
  function rows(selector,entries,kind){const list=q(selector);list.replaceChildren();if(!entries.length){const p=document.createElement('p');p.className='integrations-hint';p.textContent=kind==='mcp'?'هنوز سروری اضافه نشده است.':'هنوز مهارتی اضافه نشده است.';list.append(p);}for(const item of entries){const row=document.createElement('div');row.className='integration-row';row.dataset.name=item.name;const text=document.createElement('div'),name=document.createElement('bdi'),detail=document.createElement('p');name.dir=item.displayName?'auto':'ltr';name.textContent=item.displayName||item.name;detail.textContent=kind==='mcp'?(statuses[item.status]||'نامشخص')+' · '+item.endpoint:item.description;text.append(name,detail);const controls=document.createElement('div');controls.className='integration-actions';
    if(kind==='mcp'&&item.type==='messenger'){
      const preset=(current?.catalog?.mcp||[]).find(entry=>entry.id===item.name),edit=document.createElement('button');
      edit.type='button';edit.textContent='ویرایش';edit.onclick=()=>preset&&guidedConnection(preset,item,edit);
      detail.textContent=(statuses[item.status]||'پیکربندی شده')+' · '+(item.destinations?.length||0).toLocaleString('fa-IR-u-nu-latn')+' مقصد';
      controls.append(edit);if(item.status!=='template')controls.append(action('آزمایش اتصال',async()=>{
        const result=await api('integrations/messenger','POST',{provider:item.name,action:'test'});await load();
        return {message:result?.verified===true?'ارتباط API تأیید شد.':result?.message||'ارتباط API تأیید نشد.'};
      }));controls.append(iconControl(action('حذف',async()=>{if(!window.confirm('این اتصال و توکن ذخیره‌شده حذف شود؟'))return {message:''};await api('integrations/messenger','POST',{provider:item.name,action:'remove'});await load();}),'حذف','remove','remove'));
      row.append(text,controls);list.append(row);continue;
    }
    const toggle=action(item.enabled?'غیرفعال':'فعال',async()=>update({kind,name:item.name,action:'toggle',enabled:!item.enabled}));controls.append(kind==='mcp'?iconControl(toggle,item.enabled?'غیرفعال':'فعال',item.enabled?'disable':'enable','toggle'):toggle);if(kind==='mcp'&&item.type==='remote'&&item.enabled&&['needs_auth','needs_client_registration'].includes(item.status))controls.append(iconControl(action('ورود',async()=>{const loginName=item.name,version=serial;const result=await api('integrations/auth','POST',{name:loginName});if(version!==serial)return;authName=loginName;q('[data-oauth]').hidden=false;q('[data-auth-link]').href=result.url;if(openExternal)await openExternal(result.url);else window.open(result.url,'_blank','noopener,noreferrer');}),'ورود','login','login'));const remove=action('حذف',()=>{if(kind==='mcp'&&!window.confirm('این اتصال حذف شود؟'))return {message:''};return update({kind,name:item.name,action:'remove'});});controls.append(kind==='mcp'?iconControl(remove,'حذف','remove','remove'):remove);row.append(text,controls);list.append(row);}}
  const catalogKey=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ');
  function filterMcpCatalog(){
    const search=q('[data-mcp-search]'),list=q('[data-mcp-catalog]');
    if(!search||!list)return;
    const terms=catalogKey(search.value).trim().split(/\s+/).filter(Boolean);
    let matched=0;
    for(const row of list.querySelectorAll('[data-catalog-key]')){
      row.hidden=!terms.every(term=>row.dataset.catalogKey.includes(term));
      if(!row.hidden)matched++;
    }
    const empty=q('[data-mcp-search-empty]');empty.hidden=matched>0||!terms.length;
  }
  function appendGuideSteps(container,text){
    const steps=String(text||'').trim().split(/(?<=[.!؟؛])\s+/u).filter(Boolean);
    const list=document.createElement('ul');list.className='mcp-guide-steps';
    for(const step of steps){
      const row=document.createElement('li');
      for(const token of step.split(/(@[A-Za-z0-9_]+|\/[A-Za-z][A-Za-z0-9_]*|\b[A-Za-z][A-Za-z0-9_-]*(?:: [A-Za-z]+)?(?: [A-Za-z][A-Za-z0-9_-]*)*\b)/g)){
        if(/^(?:[@/]|[A-Za-z])/.test(token)){
          const part=document.createElement('bdi');part.dir='ltr';part.textContent=token;row.append(part);
        }else row.append(document.createTextNode(token));
      }
      list.append(row);
    }
    container.append(list);
  }
  function catalog(selector,entries,installed,kind){
    const list=q(selector);list.replaceChildren();
    if(!entries.length){const hint=document.createElement('p');hint.className='integrations-hint';hint.textContent='برای فهرست آماده، موتور پروژه را به بتای 19 یا جدیدتر ارتقا دهید.';list.append(hint);}
    const skillGroup={code:'کد و بازبینی',design:'طراحی رابط',text:'نگارش'};
    const groups=new Map();
    for(const item of entries){
      const card=document.createElement('article');card.className='integration-preset';
      const heading=document.createElement('div');heading.className='integration-preset-heading';
      const title=document.createElement('h4');const name=document.createElement('bdi');name.dir='ltr';name.textContent=item.name;title.append(name);heading.append(presetMark(item),title);
      const description=document.createElement('p');description.textContent=item.description;
      const detail=document.createElement('p');detail.className='integrations-hint';detail.textContent=item.setup+(item.version?' · '+item.version+' · '+item.license:'');
      const source=document.createElement('a');source.textContent='راهنما';source.href=item.source;source.target='_blank';source.rel='noopener noreferrer';if(openExternal)source.onclick=event=>{event.preventDefault();void run(null,()=>openExternal(item.source));};
      const exists=installed.some(row=>row.name===item.id),add=action(exists?'اضافه شده':'افزودن و فعال‌سازی',()=>update({kind,name:item.id,action:'preset'}));add.prepend(glyph('plus'));add.dataset.installed=String(exists);add.disabled=exists;add.setAttribute('aria-label',(exists?'اضافه شده: ':'افزودن و فعال‌سازی ')+item.name);
      if(page==='tools'&&kind==='skill'){
        const category=skillGroup[item.icon]||'عمومی';
        if(!groups.has(category)){
          const group=document.createElement('section'),title=document.createElement('h4');
          group.className='skill-library-group';title.textContent=category;group.append(title);list.append(group);groups.set(category,group);
        }
        const identity=document.createElement('div');identity.className='skill-library-identity';identity.append(heading,description);
        const more=document.createElement('details'),caption=document.createElement('summary');
        more.className='skill-library-details';caption.append(glyph('chevron'),'راهنما و مشخصات');
        const info=document.createElement('div');info.className='skill-library-info';
        detail.textContent=item.setup;info.append(detail);
        const facts=document.createElement('dl');facts.className='skill-library-facts';
        for(const [label,value] of [['نسخه',item.version],['مجوز',item.license]]){
          if(!value)continue;
          const pair=document.createElement('div'),term=document.createElement('dt'),data=document.createElement('dd'),isolated=document.createElement('bdi');
          term.textContent=label;isolated.dir='ltr';isolated.textContent=value;data.append(isolated);pair.append(term,data);facts.append(pair);
        }
        source.textContent='مستندات و منبع';source.prepend(glyph('book'));
        if(facts.childElementCount)info.append(facts);
        info.append(source);more.append(caption,info);
        const actions=document.createElement('div');actions.className='skill-library-actions';
        add.textContent=exists?'افزوده شده':'افزودن';if(!exists)add.prepend(glyph('plus'));
        actions.append(add);card.classList.add('skill-library-item');card.append(identity,actions,more);groups.get(category).append(card);continue;
      }
      if(page==='mcp'&&kind==='mcp'){
        const identity=document.createElement('div');identity.className='mcp-preset-identity';identity.append(heading,description);
        const installedItem=installed.find(row=>row.name===item.id),badge=document.createElement('span');badge.className='mcp-preset-status';
        badge.dataset.status=installedItem?.status||'available';
        badge.textContent=installedItem?(statuses[installedItem.status]||'افزوده شده'):'آمادهٔ افزودن';
        add.textContent=exists?'افزوده شده':'افزودن';if(!exists)add.prepend(glyph('plus'));
        if(item.setupKind&&!exists){add.textContent='تنظیم';add.setAttribute('aria-label','تنظیم '+item.name);add.onclick=()=>guidedConnection(item,null,add);}

        const actions=document.createElement('div');actions.className='mcp-preset-actions';actions.append(badge,add,source);
        source.title=detail.textContent;card.classList.add('mcp-preset');card.dataset.catalogKey=catalogKey([item.id,item.name,item.description,item.setup,item.keywords].join(' '));
        const guide=document.createElement('details'),caption=document.createElement('summary');caption.append(glyph('chevron'),'راهنمای راه‌اندازی');guide.className='mcp-preset-guide';source.textContent='مستندات رسمی';guide.append(caption);appendGuideSteps(guide,item.setup);guide.append(source);
        actions.append(add);card.append(identity,actions,guide);list.append(card);continue;
      }
      const controls=document.createElement('div');controls.className='integration-preset-actions';controls.append(source,add);if(page){const more=document.createElement('details'),summary=document.createElement('summary');summary.textContent='جزئیات';more.append(summary,detail);card.append(heading,description,controls,more);}else card.append(heading,description,detail,controls);list.append(card);
    }
    if(page==='mcp'&&kind==='mcp')filterMcpCatalog();
  }
  function builtInWorkspace(result){
    const mount=q("[data-workspace-tools]");
    if(!mount)return;
    mount.replaceChildren();
    const names=result?.workspaceTools?.names;
    if(!Array.isArray(names)||!names.length)return;
    const descriptions={dependency_inventory:"فهرست وابستگی‌های پروژه",diagnose_build_log:"خلاصهٔ خطاهای لاگ بیلد",find_references:"جست‌وجوی ارجاع‌های کد",source_outline:"ساختار فایل کد",change_file:"ایجاد، ویرایش، کپی، جابه‌جایی و حذف فایل (با پیش‌نمایش در حالت بازبینی)",workspace_batch:"اجرای گروهیِ ابزارهای مستقل",project_brief:"خلاصهٔ ساختار پروژه",project_scripts:"اسکریپت‌های ساخت و تست",
      code_map:"نقشهٔ کد",git_changes:"خلاصهٔ تغییرات گیت",read_ranges:"خواندن بخش‌های چند فایل",list_tree:"مرور ساختار پوشه",
      file_overview:"مشخصات فایل‌ها",find_text:"جست‌وجوی متن در چند فایل",test_inventory:"فهرست تست‌ها",compare_files:"مقایسهٔ فایل‌ها",find_project_paths:"جست‌وجوی نام و مسیر فایل",text_file_metrics:"اندازه و تعداد خطوط فایل",check_json_file:"بررسی اعتبار JSON",inspect_text_hygiene:"بررسی نشانه‌های ادغام و فاصلهٔ اضافه"};
    const card=document.createElement("details"),summary=document.createElement("summary"),info=document.createElement("p"),list=document.createElement("ul");
    summary.textContent="ابزارهای داخلی ایجنت";
    info.className="integrations-hint";
    const count=Number.isSafeInteger(result.workspaceTools.parallel)?result.workspaceTools.parallel:4;
    info.textContent="این ابزارهای خواندنی نیاز به نصب ندارند. ایجنت می‌تواند تا "+count+" کار مستقل را هم‌زمان انجام دهد.";
    for(const name of names){
      if(!Object.hasOwn(descriptions,name))continue;
      const item=document.createElement("li");item.textContent=descriptions[name];list.append(item);
    }
    card.append(summary,info,list);mount.append(card);
  }
  function render(result){current=result;builtInWorkspace(result);const browser=q('[data-browser-toggle]');browser.dataset.unavailable=String(result.browser.available===false);browser.disabled=result.browser.available===false;q('.integrations-hint').textContent=page==='mcp'?'سرویس‌های بیرونی را به ایجنت همین پروژه وصل کن.':page==='tools'?'ابزارهای همین پروژه را مدیریت کن.':result.cloud?'تنظیمات روی همین پروژهٔ ابری ذخیره می‌شوند. سرورهای MCP و مهارت‌ها در فضای کار ابری اجرا می‌شوند.':'تنظیمات این پروژه برای حساب فعلی شماست. ابزارهای متصل در اجرای درخواست‌ها در دسترس پاستاکد قرار می‌گیرند.';q('[data-tab=network]').disabled=!result.proxy;settingsTabs?.update();q('[data-tab=network]').title=result.proxy?'':'پراکسی به موتور بتای 19 یا جدیدتر نیاز دارد.';
    catalog('[data-mcp-catalog]',result.catalog?.mcp||[],result.servers,'mcp');catalog('[data-skill-catalog]',result.catalog?.skills||[],result.skills,'skill');
    const settings=result.proxy||{};proxy.elements.enabled.checked=!!settings.enabled;proxy.elements.url.value=settings.url||'http://127.0.0.1:2080';proxy.elements.username.value=settings.username||'';proxy.elements.password.value='';proxy.elements.clearPassword.checked=false;q('[data-proxy-password-note]').textContent=settings.hasPassword?'رمز ذخیره شده است. برای نگه‌داشتن آن، این کادر را خالی بگذارید.':'رمز فقط روی دستگاه اجرای پروژه ذخیره می‌شود.';rows('[data-servers]',result.servers,'mcp');rows('[data-skills]',result.skills,'skill');q('[data-browser-status]').textContent=result.browser.available===false?'مرورگر ابری هنوز در دسترس نیست؛ از MCP و مهارت‌ها استفاده کنید.':statuses[result.browser.status]||'وضعیت نامشخص';q('[data-browser-toggle]').textContent=result.browser.enabled?'غیرفعال کردن مرورگر':'فعال کردن مرورگر';}
  // Restricted V2 has a separate directory: legacy forms never enter its active DOM.
  const scopedPanel=document.createElement('section');
  scopedPanel.dataset.scopedDirectory='';
  function displayScoped(enabled){
    if(page!=='mcp')return;
    const legacy=q('[data-panel=mcp]');
    if(enabled){if(legacy.parentNode!==parked)parked.append(legacy);if(!scopedPanel.isConnected)dialog.append(scopedPanel);}
    else{scopedPanel.remove();if(legacy.parentNode===parked)dialog.append(legacy);}
  }
  function renderScoped(result){
    if(!result||result.restricted!==true)throw new Error('فهرست محدود MCP در دسترس نیست.');
    current=result;displayScoped(true);scopedPanel.replaceChildren();
    q('.integrations-hint').textContent='ابزارهای داخلی فقط در پروژهٔ فعلی کار می‌کنند. موارد پیشنهادی نصب یا متصل نشده‌اند.';
    const node=(tag,text,className)=>{const entry=document.createElement(tag);if(text)entry.textContent=text;if(className)entry.className=className;return entry;};
    const heading=node('div',null,'integrations-heading');
    const refresh=action('تازه‌سازی',load);refresh.prepend(glyph('refresh'));
    heading.append(node('h3','ابزارها و اتصال‌های موجود'),refresh);scopedPanel.append(heading);
    const list=node('div',null,'integration-catalog');scopedPanel.append(list);
    const servers=Array.isArray(result.servers)?result.servers:[];
    for(const entry of servers){
      if(typeof entry?.name!=='string')continue;
      const managed=entry.managedScoped===true&&managedScopedNames.has(entry.name)&&typeof entry.enabled==='boolean';
      const row=node('article',null,'integration-preset mcp-preset');
      const identity=node('div',null,'mcp-preset-identity'),title=node('h4'),name=node('bdi',managed?(entry.label||entry.name):entry.name);
      name.dir='auto';title.append(name);identity.append(title);
      if(managed&&entry.name==='firecrawl')identity.append(node('p','فقط برای عبارت عمومی که خودت برای جست‌وجو می‌نویسی.','integrations-hint'));
      const controls=node('div',null,'mcp-preset-actions');
      const status=managed?(entry.enabled?(entry.name==='firecrawl'?'جست‌وجوی عمومی فعال':'فعال در پروژه'):'غیرفعال'):'تنظیمات ذخیره شده · فقط مشاهده';
      controls.append(node('span',status,'mcp-preset-status'));
      if(managed){
        const toggle=action(entry.enabled?'غیرفعال کردن':'فعال کردن',async()=>{
          if(!scopedDirectory()||current?.restricted!==true)return;
          const changed=await api('integrations','POST',{kind:'mcp',name:entry.name,action:'toggle',enabled:!entry.enabled});
          renderScoped(changed);
          return {focus:[...scopedPanel.querySelectorAll('[data-scoped-toggle]')].find(button=>button.dataset.scopedToggle===entry.name)};
        });
        toggle.dataset.scopedToggle=entry.name;toggle.setAttribute('role','switch');toggle.setAttribute('aria-checked',String(entry.enabled));
        toggle.setAttribute('aria-label',(entry.label||entry.name)+' · دسترسی پروژه');controls.append(toggle);
      }
      row.append(identity,controls);list.append(row);
    }
    const suggestions=node('details',null,'integration-discover mcp-discover');
    const candidates=Array.isArray(result.catalog?.mcp)?result.catalog.mcp.filter(entry=>entry?.referenceOnly===true&&typeof entry.name==='string'):[];
    suggestions.append(node('summary','پیشنهادها و پیش‌نیازهای اتصال'));
    const cards=node('div',null,'integration-catalog');suggestions.append(cards);
    for(const entry of candidates){
      const row=node('article',null,'integration-preset');
      const title=node('h4'),name=node('bdi',entry.name);name.dir='auto';title.append(name);
      row.append(title,node('span','متصل نیست · نیازمند نشانی رسمی و بررسی دسترسی','mcp-preset-status'));
      if(typeof entry.description==='string')row.append(node('p',entry.description));
      if(typeof entry.setup==='string')row.append(node('p',entry.setup,'integrations-hint'));
      cards.append(row);
    }
    if(candidates.length)scopedPanel.append(suggestions);
  }
  async function load(){const version=serial,result=await api('integrations');if(version!==serial)return;if(page==='mcp'&&(scopedDirectory()||result?.restricted===true))renderScoped(result);else if(result?.restricted!==true)render(result);}
  async function update(input){if(scopedDirectory()||current?.restricted===true)throw new Error('این عملیات در فهرست محدود MCP در دسترس نیست.');const version=serial,result=await api('integrations','POST',input);if(version!==serial)return;render(result);
    if(input.kind==='mcp'||input.kind==='skill'){
      const list=q(input.kind==='mcp'?'[data-servers]':'[data-skills]'),row=[...list.children].find(node=>node.dataset.name===input.name),entry=(input.kind==='mcp'?result.servers:result.skills).find(item=>item.name===input.name);
      const login=entry?.enabled&&['needs_auth','needs_client_registration'].includes(entry.status);
      return {message:login?'اتصال اضافه شد؛ برای ادامه، «ورود» را بزنید.':'تنظیمات به‌روز شد.',focus:row?.querySelectorAll('button')[login?1:0]||q(input.kind==='mcp'?'[data-refresh]':'[data-import-skill]')};
    }
  }
  function reset(){serial++;scopedPanel.replaceChildren();if(page==='mcp')displayScoped(scopedDirectory());q('[data-mcp-setup]')?.remove();if(page==='mcp')q('[data-mcp-search]').value='';q('[data-tab='+initial+']').click();if(page)for(const detail of dialog.querySelectorAll('details[open]'))detail.open=false;current=null;authName=null;files=[];mcp.reset();skill.reset();proxy.reset();q('[data-proxy-password-note]').textContent='';q('[data-mcp-catalog]').replaceChildren();q('[data-skill-catalog]').replaceChildren();q('[data-skill-files]').textContent='';q('[data-browser-status]').textContent='';q('[data-browser-toggle]').textContent='فعال کردن مرورگر';q('[data-oauth]').hidden=true;q('[data-auth-form]').reset();q('[data-auth-link]').removeAttribute('href');q('[data-servers]').replaceChildren();q('[data-skills]').replaceChildren();message('');lock(true);}
  button.onclick=()=>{
    if(page=== 'mcp')displayScoped(scopedDirectory()||current?.restricted===true);
    if(page)window.paastaSidebarPage?.(dialog,button.id);
    if(dialog.open&&!dialog.classList.contains('settings-embedded'))return;
    const alreadyOpen=dialog.open;dialog.showModal();mountToolTabs();if(alreadyOpen)return;
    if(!page)q('[data-close]').focus();
    void run(null,load,{quiet:Boolean(page)});
  };
  q('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(dialog.open)return;reset();if(!page){const menu=button.closest('details');(menu&&!menu.open?menu.querySelector('summary'):button)?.focus();}});
  const tabList=[...dialog.querySelectorAll('[data-tab]')];
  let settingsTabs, loadingTabs, selectedTab=initial;
  function mountToolTabs(){
    if(page!=='tools'||settingsTabs||loadingTabs||!location.protocol.startsWith('http'))return;
    const nav=q('.integrations-tabs'),live=tabList.filter(tab=>nav.contains(tab));
    for(const tab of live)tab.dataset.settingsSource=tab.dataset.tab;
    loadingTabs=import('/farsify-model-tabs.js').then(({mountSettingsTabs})=>
      mountSettingsTabs(nav,()=>selectedTab,id=>live.find(tab=>tab.dataset.tab===id)?.click())
    ).then(mount=>{settingsTabs=mount;}).catch(()=>{}).finally(()=>{loadingTabs=null;});
  }
  for(const tab of tabList)tab.onclick=()=>{selectedTab=tab.dataset.tab;dialog.dataset.tabMotion='true';settingsTabs?.update();for(const b of tabList)b.setAttribute('aria-pressed',String(b===tab));for(const panel of dialog.querySelectorAll('section[data-panel]'))panel.hidden=panel.dataset.panel!==tab.dataset.tab;};
  if(page){
    for(const node of [...dialog.querySelectorAll('[data-panel],[data-tab]')]){
      const group=node.dataset.panel||node.dataset.tab;
      if((page==='mcp')!==(group==='mcp'))parked.append(node);
    }
    q('.integrations-tabs').hidden=page==='mcp';
    q('[data-tab='+initial+']').click();
    if(page==='tools'){
      for(const node of q('[data-panel=skills]').querySelectorAll(':scope>p'))node.remove();
      const p=[...q('[data-panel=browser]').querySelectorAll('p')];
      p[0].textContent='پس از فعال‌سازی، از ایجنت بخواه پیش‌نمایش پروژه را باز کند یا صفحه را تست کند. تب‌ها و حساب‌های مرورگر شخصی جدا می‌مانند.';
      p.slice(2).forEach(node=>node.remove());
      for(const node of [...q('[data-panel=network]').children].filter(n=>n.matches('p')))node.remove();
      const wrap=q('[data-panel=network]');wrap.insertBefore(Object.assign(document.createElement('p'),{textContent:'فقط اتصال بیرونی ابزارها از پراکسی می‌گذرد؛ اتصال پاستا مستقیم می‌ماند.'}),q('[data-proxy-form]'));
    }else q('[data-panel=mcp]>p')?.remove();
    const form=q(page==='tools'?'[data-skill-form]':'[data-mcp-form]'),create=form.parentElement;
    const toggle=create.querySelector('summary');create.classList.add('integration-create');
    toggle.prepend(glyph('plus'));
    if(page==='tools'){
      const section=q('[data-panel=skills]'),installed=section.querySelector('[data-skills]');
      section.insertBefore(create,installed.previousElementSibling);
      create.classList.add('skill-create');
      const imports=form.querySelector('.integrations-heading');imports.classList.add('skill-import-actions');
      const intro=document.createElement('p');intro.className='skill-create-help';intro.textContent='مهارت را دستی بنویس یا فایل SKILL.md و پوشهٔ مهارت را وارد کن.';
      form.prepend(intro);
    }
    const recommended=q(page==='mcp'?'[data-mcp-catalog]':'[data-skill-catalog]');
    const section=recommended.parentElement,heading=section.querySelector('h3');
    const discover=document.createElement('details'),caption=document.createElement('summary');
    caption.textContent=heading.textContent;
    heading.remove();discover.className='integration-discover';discover.append(caption);
    if(page==='mcp'){
      discover.classList.add('mcp-discover');caption.prepend(glyph('chevron'));
      const search=document.createElement('input'),label=document.createElement('label'),empty=document.createElement('p');
      search.type='search';search.placeholder='جست‌وجوی سرویس…';search.setAttribute('aria-label','جست‌وجوی اتصال آماده');search.dataset.mcpSearch='';search.dir='auto';search.oninput=filterMcpCatalog;
      label.className='mcp-catalog-search';label.append(glyph('search'),search);
      empty.dataset.mcpSearchEmpty='';empty.hidden=true;empty.textContent='سرویسی با این عبارت پیدا نشد.';
      discover.append(label,recommended,empty);
    }else discover.append(recommended);
    section.append(discover);
  }
  q('[data-refresh]').onclick=()=>run(null,load);q('[data-browser-toggle]').onclick=event=>run(event.currentTarget,()=>update({kind:'browser',enabled:!current.browser.enabled}));
  const mcp=q('[data-mcp-form]');mcp.elements.type.onchange=()=>{q('[data-remote]').hidden=mcp.elements.type.value!=='remote';q('[data-local]').hidden=mcp.elements.type.value!=='local';};
  const desktop=document.createElement('button');desktop.type='button';desktop.textContent='تنظیمات Figma Desktop';desktop.onclick=()=>{mcp.elements.name.value='figma-desktop';mcp.elements.type.value='remote';mcp.elements.url.value='http://127.0.0.1:3845/mcp';mcp.elements.type.onchange();};mcp.append(desktop);
  if(page==='mcp'){
    const shortcutGroup=document.createElement('div'),actionBar=document.createElement('div'),heading=document.createElement('span');
    shortcutGroup.className='mcp-fill-actions';actionBar.className='mcp-editor-actions';
    heading.className='muted';heading.textContent='پر کردن نمونهٔ تنظیمات';
    const figma=q('[data-figma]'),submit=mcp.querySelector('[type=submit]');
    figma.textContent='Figma آنلاین';desktop.textContent='Figma دسکتاپ';
    figma.prepend(presetMark({id:'figma',icon:'design'}));desktop.prepend(glyph('desktop'));
    mcp.querySelector('summary')?.prepend(glyph('chevron'));
    shortcutGroup.append(heading,figma,desktop);
    submit.classList.add('primary');actionBar.append(submit);mcp.append(shortcutGroup,actionBar);
  }
  q('[data-figma]').onclick=()=>{mcp.elements.name.value='figma';mcp.elements.type.value='remote';mcp.elements.url.value='https://mcp.figma.com/mcp';mcp.elements.type.onchange();};
  mcp.onsubmit=event=>{event.preventDefault();void run(mcp.querySelector('[type=submit]'),async()=>{const type=mcp.elements.type.value,secrets=JSON.parse(mcp.elements.secrets.value||'{}');await update({kind:'mcp',action:'save',name:mcp.elements.name.value,config:{type,...(type==='remote'?{url:mcp.elements.url.value,headers:secrets}:{command:JSON.parse(mcp.elements.command.value),environment:secrets})}});mcp.elements.secrets.value='';});};
  q('[data-auth-form]').onsubmit=event=>{event.preventDefault();void run(event.submitter,async()=>{await api('integrations/auth','POST',{name:authName,callback:q('[data-auth-form]').elements.callback.value});q('[data-oauth]').hidden=true;q('[data-auth-form]').reset();await load();});};
  const skill=q('[data-skill-form]');
  async function readSkill(selected){
    const version=serial;
    if(!selected.length)return;if(selected.length>65||selected.reduce((n,f)=>n+f.size,0)>750000)throw new Error('حداکثر 750 کیلوبایت و 65 فایل برای مهارت انتخاب کنید.');
    const main=selected.find(f=>f.name==='SKILL.md');if(!main)throw new Error('فایل SKILL.md در پوشه پیدا نشد.');const text=await main.text(),match=text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);if(!match)throw new Error('فایل SKILL.md باید نام و توضیح YAML داشته باشد.');
    const name=match[1].match(/^name:\s*["']?([a-z0-9-]+)["']?\s*$/m)?.[1];const description=match[1].match(/^description:\s*(.+)(?:\r?\n[ \t]+[^\r\n]+)*/m)?.[0].replace(/^description:\s*/,'').replace(/^[>|][-+]?\s*/,'').replace(/\s*\r?\n\s*/g,' ').replace(/^["']|["']$/g,'');
    const imported=[];
    const root=main.webkitRelativePath?.slice(0,-'SKILL.md'.length)||'';
    for(const file of selected.filter(f=>f!==main)){if(!file.webkitRelativePath?.startsWith(root))continue;const bytes=new Uint8Array(await file.arrayBuffer());if(version!==serial)return;let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);imported.push({path:file.webkitRelativePath.slice(root.length),data:btoa(binary)});}
    if(version!==serial)return;skill.elements.name.value=name||'';skill.elements.description.value=description||'';skill.elements.instructions.value=match[2];files=imported;
    q('[data-skill-files]').textContent=files.length?files.length.toLocaleString('fa-IR-u-nu-latn')+' فایل همراه انتخاب شد.':'';
  }
  q('[data-import-skill]').onclick=event=>{if(importSkill)void run(event.currentTarget,async()=>{const version=serial,imported=await importSkill();if(version!==serial||!imported)return;await readSkill(imported);});else q('[data-skill-file]').click();};
  for(const selector of ['[data-skill-file]','[data-skill-directory]'])q(selector).onchange=event=>run(q('[data-import-skill]'),()=>readSkill([...event.target.files]));
  skill.onsubmit=event=>{event.preventDefault();void run(event.submitter,async()=>{await update({kind:'skill',action:'save',name:skill.elements.name.value,description:skill.elements.description.value,instructions:skill.elements.instructions.value,files});skill.reset();files=[];q('[data-skill-files]').textContent='';});};
  const proxy=q('[data-proxy-form]');proxy.onsubmit=event=>{event.preventDefault();void run(event.submitter,()=>update({kind:'proxy',enabled:proxy.elements.enabled.checked,url:proxy.elements.url.value,username:proxy.elements.username.value,...(proxy.elements.clearPassword.checked?{password:''}:proxy.elements.password.value?{password:proxy.elements.password.value}:{})}));};
  return {openBrowser(){if(button.disabled||page==="mcp")return;button.onclick();q("[data-tab=browser]")?.click();},clear(){reset();if(dialog.open)dialog.close();}};
};
