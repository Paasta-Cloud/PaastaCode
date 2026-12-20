export function setupMentions(prompt,load,{icon}={}){
  const menu=make("div","prompt-mentions slash-palette mention-palette");
  menu.id="prompt-mentions";menu.hidden=true;
  const list=make("div","slash-list");list.id=menu.id+"-list";list.role="listbox";
  list.setAttribute("aria-label","انتخاب مهارت یا MCP");
  const status=make("div","mention-status");status.setAttribute("role","status");
  menu.append(make("strong","slash-label","مهارت‌ها و MCP"),status,list);
  document.body.append(menu);
  prompt.setAttribute("aria-controls",[prompt.getAttribute("aria-controls"),list.id].filter(Boolean).join(" "));
  let entries=[],active=0,token=null,revision=0,dismissed=null,pending=null,loaded=null;
  const normalize=value=>String(value??"").normalize("NFKC").toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\s‌]+/gu," ").trim();
  const hint=text=>{status.hidden=!text;status.textContent=text;};
  function activeToken(){
    const end=prompt.selectionStart;
    if(end!==prompt.selectionEnd)return null;
    const match=/(?:^|\s)@([\p{L}\p{N}\p{M}._:‌-]*)$/u.exec(prompt.value.slice(0,end));
    if(!match)return null;
    const suffix=/^[\p{L}\p{N}\p{M}._:‌-]*/u.exec(prompt.value.slice(end))[0];
    const start=end-1-match[1].length;
    return {start,end,endWithSuffix:end+suffix.length,query:match[1],key:JSON.stringify([prompt.value,end])};
  }
  function close(){
    revision++;token=null;menu.hidden=true;
    if(prompt.getAttribute("aria-activedescendant")?.startsWith(list.id+"-"))prompt.removeAttribute("aria-activedescendant");
  }
  function place(){placePalette(prompt,menu,list);}
  window.addEventListener("resize",place);
  window.visualViewport?.addEventListener("resize",place);
  window.visualViewport?.addEventListener("scroll",place);
  function mark(keepVisible){
    for(const [index,row] of [...list.children].entries())row.setAttribute("aria-selected",String(index===active));
    const selected=list.children[active];
    if(!selected){
      if(prompt.getAttribute("aria-activedescendant")?.startsWith(list.id+"-"))prompt.removeAttribute("aria-activedescendant");
      return;
    }
    prompt.setAttribute("aria-activedescendant",selected.id);
    if(keepVisible){
      const a=selected.offsetTop,b=a+selected.offsetHeight;
      if(a<list.scrollTop)list.scrollTop=a;
      else if(b>list.scrollTop+list.clientHeight)list.scrollTop=b-list.clientHeight;
    }
  }
  function pick(index){
    const current=activeToken(),item=entries[index];
    if(!token||!item||current?.key!==token.key)return;
    prompt.setRangeText("@"+item.kind+":"+item.name+" ",token.start,token.endWithSuffix,"end");
    close();prompt.focus({preventScroll:true});prompt.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function localEntries(data,query){
    const servers=Array.isArray(data?.servers)?data.servers:[];
    const skills=Array.isArray(data?.skills)?data.skills:[];
    const entries=[...servers.filter(row=>row.type!=="messenger").map(row=>({...row,kind:"mcp"})),...skills.map(row=>({...row,kind:"skill"}))];
    const parts=normalize(query).split(/[-_ ]+/u).filter(Boolean);
    return entries.filter(row=>row.enabled===true&&typeof row.name==="string"&&/^[\w.-]+$/.test(row.name)&&parts.every(part=>
      normalize([row.kind+":"+row.name,row.description,row.title,row.label,row.keywords,row.kind==="mcp"?"MCP اتصال ابزار":"Skill مهارت اسکیل"].join(" ")).includes(part)
    )).sort((a,b)=>{const target=normalize(query);const rank=row=>normalize(row.name)===target?0:normalize(row.name).startsWith(target)?1:2;return rank(a)-rank(b);});
  }
  function render(rows){
    entries=rows;active=0;
    list.replaceChildren(...entries.map((item,index)=>{
      const b=commandButton("","slash-row"),group=make("span","slash-copy"),name=make("bdi","",item.title||item.label||item.name),
        command=make("bdi","slash-key mention-kind",item.kind==="skill"?"مهارت":"MCP");
      b.role="option";b.tabIndex=-1;b.id=list.id+"-"+index;
      name.dir="auto";
      const head=make("strong");head.append(name);
      group.append(head,make("small","mention-description",item.description||"@"+item.kind+":"+item.name));
      if(typeof icon==="function")b.append(icon(item.kind==="skill"?"book":"network"));
      else b.append(make("span"));
      b.append(group,command);b.onpointerdown=e=>e.preventDefault();b.onclick=()=>pick(index);
      return b;
    }));
    hint(entries.length?"":"مورد فعالی با این جست‌وجو پیدا نشد.");
    place();mark(false);
  }
  async function update(){
    const next=activeToken();
    if(!next||next.key===dismissed||document.activeElement!==prompt){close();return;}
    if(token?.key===next.key&&!menu.hidden)return;
    const key=++revision;token=next;menu.hidden=false;entries=[];list.replaceChildren();mark(false);
    hint("در حال خواندن ابزارها و مهارت‌ها…");place();
    try{
      if(!loaded)pending??=Promise.resolve().then(load).finally(()=>{pending=null;});
      const data=loaded??await pending;
      if(key!==revision||activeToken()?.key!==next.key||document.activeElement!==prompt)return;
      loaded=data;render(localEntries(data,next.query));
    }catch(error){
      if(key!==revision)return;
      if(error?.stale){close();return;}
      hint("خواندن فهرست این گفتگو ممکن نشد.");place();
    }
  }
  prompt.addEventListener("input",()=>{if(activeToken()?.key!==dismissed)dismissed=null;void update();});
  prompt.addEventListener("click",update);
  prompt.addEventListener("blur",()=>{dismissed=null;loaded=null;close();});
  prompt.addEventListener("keydown",event=>{
    if(event.isComposing||event.defaultPrevented)return;
    if(event.key==="Escape"&&!menu.hidden){dismissed=activeToken()?.key;close();event.preventDefault();return;}
    if(!menu.hidden&&entries.length&&["ArrowUp","ArrowDown"].includes(event.key)){
      event.preventDefault();active=(active+(event.key==="ArrowDown"?1:-1)+entries.length)%entries.length;mark(true);return;
    }
    if(!menu.hidden&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&
       (event.key==="Enter"||event.key==="Tab"&&entries.length)){
      event.preventDefault();event.stopImmediatePropagation();
      if(entries.length&&!event.repeat)pick(active);
    }
  },true);
  return {open(){
    prompt.focus({preventScroll:true});
    const existing=activeToken();
    if(existing){dismissed=null;void update();return;}
    const start=prompt.selectionEnd,end=start;
    const prefix=prompt.value.slice(0,start);
    prompt.setRangeText((prefix&&!/\s$/u.test(prefix)?" ":"")+"@",start,end,"end");
    prompt.dispatchEvent(new Event("input",{bubbles:true}));
  }};
}

const slashEntries=[
  ["syntax","بررسی نحو JavaScript","مسیر فایل را بده؛ کد اجرا نمی‌شود","document",true],
  ["edit","ویرایش دقیق","مسیر و شماره خط را مشخص کنید: src/app.js:10-12","document",true],
  ["edit-team","تیم ویرایش موازی","فایل‌های انتخابی؛ پیشنهاد هم‌زمان و اعمال پس از تأیید","spark",true],
  ["desktop-show","نمایش پنجره پاستاکد","فقط آوردن همین پنجره به جلو","document",true],
 ["browser-layout","اندازه‌گیری چیدمان مرورگر","فقط ابعاد پیش‌نمایش محلی، بدون عکس یا متن","document",true],
 ["qa-backend","پیش‌نمایش بک‌اند","بازبینی و اجرای محلی بک‌اند پروژه در مرورگر داخلی","document",true],
 ["qa-preview","پیش‌نمایش پروژه","شروع، نمایش، توقف یا بررسی محلیِ خروجی ساخته‌شده","document",true],
 ["qa","بازبینی تصویری","بازبینی پیش‌نمایش باز با تأیید ارسال تصویر","document",true],
 ["tool-draft","ابزار اختصاصی پروژه","پیشنهاد، بررسی و اجرای محلی ابزار متن یا JSON","document",true],
 ["mcp-local-calc","ماشین‌حساب MCP محلی","جمع دو عدد با تأیید دقیق کاربر","document",true],
 ["mcp-local","فهرست MCP محلی","بازبینی آدرس سرویس محلی؛ بدون فراخوانی ابزار","document",true],
  ["test-file","اجرای فایل تست","مسیر فایل تست؛ پس از دیدن پیش‌نمایش و تأیید","document",true],
  ["skill","مهارت‌های آماده","نام مهارت و شرح کار؛ یا انتخاب با @","book",true],
  ["project-context","استفاده از یادداشت پروژه","ارسال یادداشت‌های ذخیره‌شده فقط برای همین درخواست","document",true],
  ["vibefarsi-theme","رنگ‌های تم وایب‌فارسی","برای نمونه graphite یا lapis؛ فقط رنگ‌ها","sliders",true],
  ["discover","پیدا کردن ابزار و مهارت","نوع کار را بنویس تا ابزارهای مرتبط پیشنهاد شوند","spark",true],
  ["web-research","جست‌وجوی عمومی وب","عبارت عمومی را وارد کن؛ متن پروژه را ننویس","search",true],
  ["git-metadata","شاخه فعلی Git","وضعیت فقط‌خواندنی مخزن همین پروژه","branch"],
  ["checks","بررسی محیط توسعه","نسخه Node و مشخصات پروژه","sliders"],
  ["ask-user","سؤال از کاربر","اولویت، جزئیات، دامنه یا شیوهٔ تغییر","document"],
  ["dicode-context","ظرفیت زمینهٔ دیکد","ظرفیت، سیستم، پیام‌ها، خروجی (چهار عدد)","textWrap",true],
  ["dicode-cost","هزینهٔ API دیکد","ورودی، خروجی، نرخ ورودی، نرخ خروجی، تعداد (پنج عدد)","sliders",true],
  ["aura","گزارش اجرا","مصرف، آزمون‌ها و پیشنهاد مدل","sliders"],
  ["diagnostics","گزارش درخواست مدل","وضعیت HTTP و ساختار؛ بدون متن چت","document"],
  ["binary","بررسی فایل اجرایی","خواندن مشخصات ساخت بدون اجرا یا ارسال فایل","book"],
  ["context","زمینهٔ گفتگو","حجم فعلی و فضای باقی‌مانده","sliders"],
  ["compact","خلاصه‌سازی گفتگو","سبک‌کردن زمینه بدون حذف پیام‌ها","textWrap"],
  ["checkpoints","نقاط بازگشت","ادامه از قبلِ خلاصه در یک گفتگوی جدا","undo"],
  ["clear","گفتگوی تازه","شروع بدون زمینهٔ قبلی؛ گفتگو حذف نمی‌شود","plus"],
  ["plan","فقط برنامه‌ریزی","شرح کار را بعد از فرمان بنویس","book",true],
  ["team","ساخت تیم ایجنت","ماموریت تیم را بعد از فرمان بنویس","spark",true],
];
const make=(tag,cls="",label="")=>{const el=document.createElement(tag);if(cls)el.className=cls;if(label)el.textContent=label;return el;};
const commandButton=(label,cls)=>{const b=make("button",cls,label);b.type="button";return b;};
const commandNumber=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:4});
function placePalette(prompt,menu,list){
  if(menu.hidden)return;
  const rect=prompt.getBoundingClientRect(),vp=window.visualViewport;
  const top=vp?.offsetTop??0,left=vp?.offsetLeft??0,right=left+(vp?.width??innerWidth),bottom=top+(vp?.height??innerHeight);
  const above=rect.top-top-9,below=bottom-rect.bottom-9,up=above>=Math.min(190,below);
  const width=Math.max(0,Math.min(rect.width,right-left-16,520));
  menu.style.width=width+"px";
  menu.style.left=Math.max(left+8,Math.min(rect.right-width,right-width-8))+"px";
  const limit=Math.max(30,Math.min(up?above:below,280));
  list.style.maxHeight=Math.max(16,limit-37)+"px";
  menu.style.top=Math.max(top+4,up?rect.top-menu.offsetHeight-6:rect.bottom+6)+"px";
}
export function setupSlashCommands(prompt,{icon,available,submit}){
  const menu=make("div","prompt-mentions slash-palette");
  menu.id="prompt-slash";menu.hidden=true;
  const list=make("div","slash-list");list.id=menu.id+"-list";list.role="listbox";list.setAttribute("aria-label","فرمان‌های گفتگو");
  menu.append(make("strong","slash-label","فرمان‌های گفتگو"),list);
  document.body.append(menu);
  prompt.setAttribute("aria-controls",[prompt.getAttribute("aria-controls"),list.id].filter(Boolean).join(" "));
  let entries=[],active=0,dismissed=null;
  function close(){
    if(!menu.hidden&&prompt.getAttribute("aria-activedescendant")?.startsWith(list.id+"-"))prompt.removeAttribute("aria-activedescendant");
    menu.hidden=true;
  }
  function place(){placePalette(prompt,menu,list);}
  window.addEventListener("resize",place);
  window.visualViewport?.addEventListener("resize",place);
  window.visualViewport?.addEventListener("scroll",place);
  function mark(keepVisible){
    [...list.children].forEach((el,i)=>el.setAttribute("aria-selected",String(i===active)));
    const selected=list.children[active];if(!selected)return;
    prompt.setAttribute("aria-activedescendant",selected.id);
    if(keepVisible){const a=selected.offsetTop,b=a+selected.offsetHeight;if(a<list.scrollTop)list.scrollTop=a;if(b>list.scrollTop+list.clientHeight)list.scrollTop=b-list.clientHeight;}
  }
  function pick(index,activate){
    const row=entries[index];if(!row)return;
    prompt.value="/"+row[0]+(row[4]?" ":"");dismissed=prompt.value;close();prompt.focus({preventScroll:true});
    prompt.setSelectionRange(prompt.value.length,prompt.value.length);prompt.dispatchEvent(new Event("input",{bubbles:true}));
    if(activate&&!row[4])submit();
  }
  function update(){
    const match=/^\/([\p{L}\p{N}_-]*)$/u.exec(prompt.value);
    if(!match||prompt.value===dismissed||prompt.selectionStart!==prompt.value.length||document.activeElement!==prompt){close();return;}
    const q=match[1].toLowerCase();
    entries=slashEntries.filter(row=>available(row[0])&&[row[0],row[1]].some(value=>value.toLowerCase().includes(q)));
    if(!entries.length){close();return;}
    active=Math.max(0,entries.findIndex(row=>row[0]===q));
    list.replaceChildren(...entries.map(([key,title,desc,symbol],i)=>{
      const b=commandButton("","slash-row"),group=make("span","slash-copy"),cmd=make("bdi","slash-key","/"+key);
      b.role="option";b.tabIndex=-1;b.id=list.id+"-"+i;cmd.dir="ltr";
      group.append(make("strong","",title),make("small","",desc));b.append(icon(symbol),group,cmd);
      b.onpointerdown=e=>e.preventDefault();b.onclick=()=>pick(i,true);return b;
    }));menu.hidden=false;place();mark(true);
  }
  prompt.addEventListener("input",()=>{if(prompt.value!==dismissed)dismissed=null;update();});
  prompt.addEventListener("click",update);
  prompt.addEventListener("blur",()=>{dismissed=null;close();});
  prompt.addEventListener("keydown",event=>{
    if(menu.hidden||event.isComposing||event.defaultPrevented)return;
    if(event.key==="Escape"){dismissed=prompt.value;close();event.preventDefault();return;}
    if(event.key==="ArrowUp"||event.key==="ArrowDown"){
      event.preventDefault();active=(active+(event.key==="ArrowDown"?1:-1)+entries.length)%entries.length;mark(true);return;
    }
    if(!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&["Enter","Tab"].includes(event.key)){
      event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)pick(active,event.key==="Enter");
    }
  },true);
}
export function mountContextView({api,icon,selection,openSession,feedback,canRestore,cost}){
  const dialog=make("dialog","pa-context-dialog");dialog.setAttribute("aria-labelledby","pa-context-title");
  const header=make("header","pa-context-head"),title=make("h2","","زمینهٔ گفتگو"),content=make("div","pa-context-body"),close=commandButton("","pa-context-close");
  title.id="pa-context-title";close.setAttribute("aria-label","بستن");close.append(icon("close"));close.onclick=()=>dialog.close();
  header.append(title,close);dialog.append(header,content);document.body.append(dialog);
  let target=null,revision=0,busy=false,poll=null,focusBack,wantPoints=false;
  const amount=v=>typeof v==="number"&&Number.isFinite(v)?commandNumber.format(v):"—";
  const nonnegative=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
  function stopPoll(){clearTimeout(poll);poll=null;}
  function same(marker){return dialog.open&&revision===marker&&target?.id===selection()?.id;}
  dialog.addEventListener("close",()=>{if(dialog.open)return;revision++;stopPoll();busy=false;focusBack?.focus({preventScroll:true});});
  function line(text){return make("p","pa-context-helper",text);}
  function render(data={}){
    const stats=make("section","pa-context-stats"),bar=make("progress","pa-context-meter");
    const hasLimit=nonnegative(data.contextLimit)&&data.contextLimit>0,hasUsed=nonnegative(data.usedTokens);
    const header=make("div","pa-context-stat-head"),count=make("bdi","",amount(data.usedTokens)+(hasLimit?" / "+amount(data.contextLimit):""));
    count.dir="ltr";header.append(make("strong","","حجم زمینه"),count);
    stats.append(header);
    if(hasLimit&&hasUsed){bar.max=data.contextLimit;bar.value=Math.min(data.usedTokens,bar.max);bar.setAttribute("aria-label","فضای زمینهٔ مصرف‌شده");stats.append(bar);}
    const desc=hasUsed?(data.estimated?"برآورد توکن‌های زمینه":"توکن‌های زمینه طبق گزارش موتور"):"مصرف زمینه هنوز گزارش نشده.";
    const reserve=nonnegative(data.outputReserve)?data.outputReserve:0;
    stats.append(line(desc+(reserve>0?" · "+amount(reserve)+" توکن رزرو برای پاسخ":"")));
    if(hasLimit&&hasUsed)stats.append(line("فضای باقی‌مانده برای پیام و ابزار ≈ "+amount(Math.max(0,data.contextLimit-data.usedTokens-reserve))+" توکن"));
    if(data.breakdown&&Object.values(data.breakdown).some(v=>v>0)){
      const more=make("details","pa-context-breakdown"),label=make("summary","","تفکیک تقریبی محتوای گفتگو");
      more.append(label,line("پیام‌ها "+amount(data.breakdown.messages)+" · ابزارها "+amount(data.breakdown.tools)+" · پیوست‌ها "+amount(data.breakdown.attachments)+" توکن"));stats.append(more);
    }
    if(data.planning?.state==="tight"||data.planning?.state==="over"||data.pressureAfterCompaction>=2){
      stats.append(line("فضای زمینه کم است. قبل از ادامه، خروجی ابزارها و متن درخواست بعدی را کوتاه‌تر کن."));
    }
    if(nonnegative(data.cache?.inputTokens)&&data.cache.inputTokens>0){
      const cache=make("details","pa-context-breakdown");
      cache.append(make("summary","","کش آخرین فراخوان"),line(amount(data.cache.cacheReadTokens)+" توکن بازیابی‌شده از "+amount(data.cache.inputTokens)+" توکن ورودی"));
      stats.append(cache);
    }
    if(!busy&&data.status==="compacting")stats.append(line("خلاصه‌سازی در حال اجراست…"));
    if(!busy&&data.status==="failed")stats.append(line("خلاصهٔ اخیر کامل نشد. پیام‌های گفتگو حفظ شده‌اند."));

    const auto=make("div","pa-context-auto");auto.append(icon("spark"),make("span","",data.auto===true?"نزدیک سقف مدل، گفتگو خودکار خلاصه می‌شود.":"وضعیت خلاصه‌سازی خودکار در دسترس نیست."));
    const compact=commandButton(busy?"در حال خلاصه‌سازی…":"خلاصه کن","pa-context-action");
    compact.disabled=busy||!data.canCompact||!target?.model;
    compact.onclick=()=>void compress(data);
    const tools=make("div","pa-context-toolbar");tools.append(auto,compact);
    const points=make("section","pa-context-points");
    const pointsTitle=make("h3","","نقاط بازگشت");pointsTitle.tabIndex=-1;points.append(pointsTitle);
    points.append(line("هر نقطه، زمینهٔ قبل از خلاصه را در گفتگوی جدا باز می‌کند. فایل‌های پروژه دست نمی‌خورند."));
    const items=Array.isArray(data.checkpoints)?data.checkpoints:[];
    if(!items.length)points.append(line("هنوز نقطه‌ای ثبت نشده."));
    for(const entry of items){
      const row=make("div","pa-context-point"),text=make("div","pa-context-info");
      const date=new Date(entry.createdAt);
      text.append(make("strong","",entry.automatic===true?"خلاصهٔ خودکار":entry.automatic===false?"خلاصهٔ دستی":"خلاصهٔ گفتگو"));
      if(Number.isFinite(date.valueOf()))text.append(make("small","",new Intl.DateTimeFormat("fa-IR-u-nu-latn",{dateStyle:"short",timeStyle:"short"}).format(date)));
      const usage=usageText(entry),price=cost?.(entry);if(usage)text.append(line(usage));if(price)text.append(line(price));
      const restore=commandButton("ادامه از اینجا","pa-context-action");restore.disabled=busy;
      restore.onclick=async()=>{
        if(restore.dataset.confirm!=="yes"){
          for(const other of points.querySelectorAll("button[data-confirm]")){other.removeAttribute("data-confirm");other.textContent="ادامه از اینجا";}
          restore.dataset.confirm="yes";restore.textContent="ساخت گفتگوی جدا";return;
        }
        if(canRestore&&!canRestore()){const note=line("اول پیش‌نویس و پیوست‌ها را ارسال یا بردار؛ چیزی تغییر نکرد.");note.setAttribute("role","alert");row.append(note);return;}
        if(row.querySelector("[role=alert]"))row.querySelector("[role=alert]").remove();
        const marker=revision;restore.disabled=true;
        try{
          const next=await api("context/restore","POST",{id:target.id,checkpoint:entry.id});
          if(!same(marker)||!next?.id)return;
          focusBack=null;dialog.close();await openSession(next.id);feedback("گفتگوی جدا از نقطهٔ بازگشت باز شد.");
        }catch(error){if(!error.stale){feedback(error.message,true);if(same(marker)){restore.disabled=false;const note=line(error.message);note.setAttribute("role","alert");row.append(note);}}}
      };
      row.append(text,restore);points.append(row);
    }
    content.replaceChildren(stats,tools,points);
    if(wantPoints){wantPoints=false;pointsTitle.focus({preventScroll:true});pointsTitle.scrollIntoView({block:"nearest"});}
  }
  async function load(marker){
    if(!target?.id){content.replaceChildren(line("اول یک گفتگو را شروع کن تا مصرف زمینه و نقاط بازگشتش نمایش داده شود."));return null;}
    const data=await api("context?id="+encodeURIComponent(target.id)+(target.model?"&model="+encodeURIComponent(target.model):""));
    if(!same(marker))return null;
    render(data);
    if(!busy&&data.status==="compacting"){
      stopPoll();poll=setTimeout(()=>void load(marker).catch(error=>errorMessage(error,marker)),1800);
    }
    return data;
  }
  function errorMessage(error,marker){if(!error.stale&&same(marker)){const note=line(error.message);note.setAttribute("role","alert");content.prepend(note);}}
  function open({points=false,compact=false}={}){
    stopPoll();target=selection();busy=false;wantPoints=points;const marker=++revision;
    if(!dialog.open){focusBack=document.activeElement;dialog.showModal();}
    content.replaceChildren(line("در حال خواندن زمینه…"));
    void load(marker).then(data=>{
      if(!compact||!data||!same(marker))return;
      if(data.canCompact&&target?.model)void compress(data);
      else{const note=line("زمینهٔ کافی برای خلاصه‌سازی نیست یا گفتگو در حال اجراست.");note.setAttribute("role","status");content.prepend(note);}
    }).catch(error=>errorMessage(error,marker));
  }
  async function compress(data){
    if(busy||!target?.id||!target.model)return;
    const marker=revision,previous=new Set((data.checkpoints||[]).map(x=>x.id));busy=true;render(data);
    try{
      await api("context/compact","POST",{id:target.id,model:target.model});
      const deadline=Date.now()+120000;
      async function wait(){
        if(!same(marker))return;
        try{
          const next=await load(marker);if(!next)return;
          if(next.checkpoints?.some(x=>!previous.has(x.id))){busy=false;render(next);feedback("زمینه خلاصه شد. تاریخچهٔ گفتگو باقی ماند.");return;}
          if(next.status==="failed"){busy=false;render(next);return;}
          if(Date.now()>deadline){busy=false;render(next);const note=line("هنوز خلاصه‌ای ثبت نشده. وضعیت گفتگو را دوباره بررسی کن.");note.setAttribute("role","status");content.prepend(note);return;}
          poll=setTimeout(()=>void wait(),1500);
        }catch(error){busy=false;render(data);errorMessage(error,marker);}
      }
      await wait();
    }catch(error){if(!same(marker))return;busy=false;render(data);errorMessage(error,marker);}
  }
  function usageText(entry){
    const details=[];
    if(nonnegative(entry.inputTokens))details.push(amount(entry.inputTokens)+" ورودی");
    if(nonnegative(entry.cachedInputTokens)&&entry.cachedInputTokens>0)details.push(amount(entry.cachedInputTokens)+" از کش");
    if(nonnegative(entry.outputTokens))details.push(amount(entry.outputTokens)+" خروجی");
    return details.length?details.join(" · ")+" توکن":"";
  }
  return {open,usageText};
}
