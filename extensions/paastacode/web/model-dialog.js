import {uiText,uiLocale} from "./locale.js";
import {modelForPricing,creditWeight,creditAmount,asCredits,referenceCredits,referenceTokens} from "./credit-pricing.js";
import {providerBadge} from "./provider-marks.js";
import {modelPickerTraits} from "./model-policy.js";
import {modelSelect} from "./model-select.js";
import {modelCost,estimateModelCost,agentCost,agentUsage,toman} from "./model-cost.js";

const fmt=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:6});
const compact=new Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:1,notation:"compact",compactDisplay:"long"});
const normalize=text=>String(text??"").normalize("NFKC").toLowerCase().replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d]/g," ").replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));
const features=[["recommended","پیشنهادی"],["reasoning","استدلال"],["tools","کدنویسی"],["local","میزبانی ایران"],["vision","تصویر"],["files","فایل و PDF"],["structured","خروجی ساختاریافته"],["audio","صوت"],["video","ویدیو"],["free","رایگان"],["paid","پولی"],["unpriced","تعرفه نامشخص"]];
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,cls)=>Object.assign(el("button",text,cls),{type:"button"});
const choice=(select,label,value)=>select.add(new Option(uiText(label),value));
const finite=value=>(typeof value==="number"||typeof value==="string"&&value.trim())&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;

const bilingual=(fa,en)=>uiLocale()==="en"?en:fa;
const capabilityGlyphs={image:"media",file:"document",tools:"toolbox"};
export function modelCapabilityFlags(model,scope){
 if(!model||typeof model.id!=="string"||!scope)return {image:false,file:false,directPdf:false,tools:false};
 const allowed=(key)=>scope.local===true&&Array.isArray(scope[key])&&scope[key].includes(model.id);
 const directPdf=allowed("directPdfModels");
 const listedFile=model.input_modalities_source==="paasta-subscription"&&modelPickerTraits(model).files;
 return {image:allowed("directImageModels"),file:directPdf||listedFile,directPdf,tools:modelPickerTraits(model).tools};
}
export function openCodeModelPicker(select,models,{icon,labelDialog,profile,estimateProject,pricing,quota,capabilities}){
  const credit=pricing?.mode==="subscription";
  const funding=credit?"کردیت اشتراک":pricing?.mode==="payg"?"کیف پول":"حساب پاستا";
  const trigger=document.activeElement, byId=new Map((models||[]).map(model=>[model.id,model]));
  const items=[...select.options].filter(o=>!o.disabled&&!o.hidden&&!o.parentElement.disabled&&byId.has(o.value)).map((option,index)=>{
    const original=byId.get(option.value), model=modelForPricing(original,pricing), raw=modelPickerTraits(original), priced=modelPickerTraits(model);
    raw.free||=!!option.dataset.modelGroup?.startsWith("free");
    raw.unpriced=priced.input===null||priced.output===null;
    const name=String(model.name||option.label||option.value), short=name.replace(/^[^:]{1,28}:\s+/,"").replace(/\s*[·—-]\s*(?:🇮🇷\s*)?(مصرف بالا|تعرفهٔ بالاتر|میزبانی ایران)\s*$/u,"").trim()||name;
    return {id:option.value,name,short,original,model,raw,priced,index,weight:creditWeight(pricing,option.value),
      search:normalize([name,option.value,raw.provider,...features.filter(([key])=>raw[key]).map(([,label])=>label)].join(" "))};
  });
  const readPrompt=()=>{
    const draft=document.getElementById("desk-draft");
    return (draft&&!document.getElementById("onboarding")?.hidden?draft:document.getElementById("prompt"))?.value.trim()||"";
  };
  const supported=item=>[...select.options].find(o=>o.value===item?.id&&!o.disabled&&!o.hidden&&!o.parentElement.disabled);
  const related=()=>items.find(item=>item.id===select.value)||items[0];
  const shell=el("dialog","","picker pa-model-shell");
  shell.id="pa-model-shell-"+crypto.randomUUID();
  shell.dir=uiLocale()==="en"?"ltr":"rtl";
  shell.style.setProperty("--pa-list-height",Math.max(292,Math.min(565,170+items.length*37))+"px");
  shell.style.setProperty("--pa-rate-height",Math.max(350,Math.min(565,232+items.length*37))+"px");
  shell.innerHTML='<header><div class="pa-picker-title"><h2>مدل گفتگو</h2><span></span></div><button type="button" class="pa-picker-close" aria-label="بستن"></button></header>'+
   '<nav aria-label="بخش‌های مدل"><button type="button" data-panel="models">مدل‌ها</button><button type="button" data-panel="rates">تعرفه‌ها</button><button type="button" data-panel="estimate">برآورد</button></nav>'+
   '<div class="pa-screen" data-screen="models"></div><div class="pa-screen" data-screen="rates" hidden></div><div class="pa-screen" data-screen="estimate" hidden></div>';
  for(const label of shell.querySelectorAll("h2,nav button"))label.textContent=uiText(label.textContent);
  for(const label of shell.querySelectorAll("[aria-label]"))label.setAttribute("aria-label",uiText(label.getAttribute("aria-label")));
  const $=sel=>shell.querySelector(sel);
  $(".pa-picker-title span").textContent=funding;
  const close=$(".pa-picker-close");close.append(icon("close"));close.onclick=()=>shell.close();
  const panes=Object.fromEntries([...shell.querySelectorAll("[data-screen]")].map(node=>[node.dataset.screen,node]));
  let active="models",rateBasis="mixed",ratedScenario=null,estimateMode="message",estimateModel=related(),estimateEpoch=0;
  let rememberedRateFocus=null,tabsUI;

  function searchField(label,placeholder,onChange){
    const wrap=el("div","","pa-search"),field=el("input"),clear=btn("","pa-search-clear");
    field.type="search";field.dir="auto";field.placeholder=uiText(placeholder);field.setAttribute("aria-label",uiText(label));field.setAttribute("autocomplete","off");
    clear.append(icon("close"));clear.setAttribute("aria-label",uiText("پاک کردن جست‌وجو"));clear.hidden=true;
    const refresh=()=>{clear.hidden=!field.value;onChange();};
    field.oninput=refresh;clear.onclick=()=>{field.value="";refresh();field.focus();};
    wrap.append(icon("search"),field,clear);return {wrap,field};
  }
  function matches(item,value){
    const words=normalize(value).trim().split(/\s+/).filter(Boolean);
    return words.every(word=>item.search.includes(word));
  }
  function modelLabel(item){
    const wrap=el("span","","pa-model-name"),name=el("bdi",item.short);
    name.dir="auto";name.title=item.name;
    wrap.append(providerBadge(item.raw.provider||item.name,item.id,"pa-model-mark"),name);return wrap;
  }
  const capabilityLabel={
    image:()=>bilingual("تصویر مستقیم","Direct image"),
    file:()=>bilingual("فایل و PDF","Files and PDF"),
    tools:()=>bilingual("ابزارها","Tools"),
  };
  function capabilityDescription(kind,flags){
    if(kind==="image")return flags.image
      ?bilingual("این مدل برای دریافت مستقیم تصویر روی اشتراک فعلی تأیید شده است. در حالت اجرا، یک PNG، JPEG یا WebP تا 4 مگابایت پیوست کنید و ارسال را بزنید. فایل اصلی بدون فشرده‌سازی ارسال می‌شود.","Verified for direct images on the current subscription. In Build mode, attach one PNG, JPEG or WebP up to 4 MB, then press Send. The original is sent without compression.")
      :bilingual("ارسال مستقیم تصویر برای این مدل در حساب و مسیر فعلی تأیید نشده است. پشتیبانی فایل یا PDF به معنی پشتیبانی تصویر نیست.","Direct images are not verified for this model on the current account and route. File or PDF support does not imply image support.");
    if(kind==="file")return flags.directPdf
      ?bilingual("ارسال مستقیم PDF برای حساب فعلی تأیید شده است. از دکمهٔ «PDF مستقیم» کنار پیوست استفاده کنید. این مسیر جدا از ارسال تصویر است.","Direct PDF is verified for the current account. Use Direct PDF next to the attachment button. This is separate from direct images.")
      :flags.file
      ?bilingual("کاتالوگ اشتراک، ورودی فایل را اعلام کرده است؛ ارسال اصل PDF در این مسیر تأیید نشده. اگر استخراج محلی فعال باشد، پیوست معمولی PDF فقط متن استخراج‌شده را می‌فرستد.","The subscription catalogue lists file input; sending an original PDF is not verified on this route. Ordinary PDF attachments send extracted text only when local extraction is available.")
      :bilingual("ارسال فایل اصلی برای این مدل در مسیر فعلی تأیید نشده است.","Sending original files is not verified for this model on the current route.");
    return flags.tools
      ?bilingual("کاتالوگ این مدل فراخوانی ابزار را اعلام کرده است. ابزارهای قابل استفاده به حالت گفتگو، محیط اجرا و دسترسی‌ها بستگی دارند.","The catalogue declares tool calling. Available tools depend on the chat mode, runtime and permissions.")
      :bilingual("قابلیت فراخوانی ابزار برای این مدل در کاتالوگ فعلی اعلام نشده است.","The current catalogue does not declare tool calling for this model.");
  }
  let capabilityDialog=null;
  function showCapabilities(item,flags,selected,button){
    capabilityDialog?.close();
    const modal=el("dialog","","pa-model-capability-dialog");
    capabilityDialog=modal;
    modal.id=shell.id+"-capabilities";
    modal.dir=shell.dir;
    const header=el("header"),heading=el("div"),title=el("h2",bilingual("قابلیت‌های مدل","Model capabilities")),name=el("bdi",item.name);
    name.dir="auto";
    const dismiss=btn("","pa-model-cap-close");
    dismiss.setAttribute("aria-label",bilingual("بستن","Close"));dismiss.append(icon("close"));dismiss.onclick=()=>modal.close();
    heading.append(title,name);header.append(heading,dismiss);modal.append(header);
    const list=el("div","","pa-model-cap-body");
    for(const kind of [selected,...Object.keys(capabilityGlyphs).filter(key=>key!==selected)]){
      const section=el("section","","pa-model-cap-section"),label=el("h3");
      section.dataset.kind=kind;
      label.append(icon(capabilityGlyphs[kind]),document.createTextNode(capabilityLabel[kind]()));
      section.append(label,el("p",capabilityDescription(kind,flags)));
      list.append(section);
    }
    modal.append(list);
    modal.onclose=()=>{modal.remove();if(capabilityDialog===modal)capabilityDialog=null;if(shell.open&&button.isConnected)button.focus({preventScroll:true});};
    document.body.append(modal);labelDialog(modal);modal.showModal();dismiss.focus({preventScroll:true});
  }
  function go(key,{focus=true}={}){
    const order=["models","rates","estimate"], previous=active;
    active=key;shell.dataset.active=key;tabsUI?.update();
    if(previous!==key)shell.dataset.tabMotion=String(order.indexOf(key)>order.indexOf(previous)?-1:1);
    for(const control of shell.querySelectorAll(".pa-custom-select"))control.dispatchEvent(new Event("pa-close-select"));
    for(const [name,pane] of Object.entries(panes))pane.hidden=name!==key;
    for(const tab of shell.querySelectorAll("nav button"))tab.dataset.panel===key?tab.setAttribute("aria-current","page"):tab.removeAttribute("aria-current");
    if(key==="estimate")renderEstimate();
    else {
      ++estimateEpoch;
      panes.estimate.replaceChildren();
      if(key==="rates")renderRates();
    }
    if(focus){
      const target=key==="models"?modelSearch.field:key==="rates"?rateSearch.field:shell.querySelector('nav [data-panel=estimate]');
      if(key==="estimate"&&tabsUI)tabsUI.focus(key);else target?.focus({preventScroll:true});
    }
  }
  for(const tab of shell.querySelectorAll("nav button"))tab.onclick=()=>go(tab.dataset.panel);

  const modelHead=el("div","","pa-screen-controls"),modelTools=el("div","","pa-category-bar");
  const modelSearch=searchField(uiText("جست‌وجوی مدل‌ها"),"نام مدل یا سازنده",()=>renderModels());
  const modelList=el("div","","pa-model-list"),category=el("select");
  modelList.setAttribute("role","group");modelList.setAttribute("aria-label",uiText("مدل‌های قابل انتخاب"));
  const categoryWrap=el("div","","pa-category-select"),categoryNote=el("p","","pa-category-note");
  categoryWrap.append(category);categoryNote.hidden=true;categoryNote.setAttribute("role","status");
  choice(category,"همهٔ مدل‌ها","");
  const categories=[
    ["مقایسهٔ هزینه", [["cheap","ارزان‌ترین","کمترین نرخ برای حجم برابر"],["economic","اقتصادی‌ترین","کمترین هزینهٔ تخمینی برای یک مرحله"],["expensive","گران‌ترین","بیشترین نرخ برای حجم برابر"],["free","رایگان"]]],
    ["برای چه کاری؟", [["tools","کدنویسی"],["writing","متن و مقاله"],["reasoning","تحلیل و استدلال"],["vision","تحلیل تصویر"],["files","فایل و PDF"]]],
    ["سایر فیلترها",features.filter(([key])=>["recommended","paid","audio","video","structured","local","unpriced"].includes(key)&&items.some(item=>item.raw[key]))]
  ];
  for(const [group,values] of categories){
    if(!values.length)continue;
    const options=el("optgroup");options.label=uiText(group);
    for(const [id,title,hint] of values){const option=new Option(uiText(title),id);if(hint)option.dataset.hint=uiText(hint);options.append(option);}
    category.append(options);
  }
  category.onchange=()=>renderModels();
  modelTools.append(modelSearch.wrap,categoryWrap);modelHead.append(modelTools,categoryNote);panes.models.append(modelHead,modelList);
  modelSelect(category,{label:"دسته‌بندی مدل‌ها"});
  function renderModels(){
    const selectedCategory=category.value;
    const tariff=["cheap","economic","expensive"].includes(selectedCategory);
    const usage=tariff&&selectedCategory==="economic"?agentUsage(profile,readPrompt()):null;
    const rank=item=>selectedCategory==="economic"?(usage?agentCost(item.model,usage.input,usage.output,profile):null):valueOf(item,"mixed");
    let visible=items.filter(item=>matches(item,modelSearch.field.value));
    if(tariff){
      visible=visible.map(item=>({item,price:rank(item)})).filter(({price})=>price!==null&&Number.isFinite(price))
        .sort((a,b)=>(selectedCategory==="expensive"?b.price-a.price:a.price-b.price)||a.item.index-b.item.index).map(({item})=>item);
    }else{
      if(selectedCategory==="writing")visible=visible.filter(({raw,original})=>raw.textOutput||!original.output_modalities?.length);
      else if(selectedCategory)visible=visible.filter(item=>item.raw[selectedCategory]);
      if(!modelSearch.field.value.trim())visible.sort((a,b)=>Number(b.id===select.value)-Number(a.id===select.value)||a.index-b.index);
    }
    const unit=credit?"کردیت":"تومان";
    const notes={cheap:unit+" برای هر 1 میلیون توکن · از کم به زیاد",expensive:unit+" برای هر 1 میلیون توکن · از زیاد به کم",
      economic:unit+" برای یک مرحلهٔ ایجنت · "+(usage?.samples?"تخمین با سابقهٔ مصرف":"تخمین با الگوی پایه"),
      writing:"مدل‌های دارای خروجی متنی؛ نه رتبه‌بندی کیفیت."};
    categoryNote.textContent=notes[selectedCategory]||"";categoryNote.hidden=!categoryNote.textContent;
    const rows=visible.map(item=>{
      const row=btn("","pa-model-option");row.dataset.modelId=item.id;
      const chosen=select.value===item.id;row.setAttribute("aria-pressed",String(chosen));row.setAttribute("aria-label",item.name);
      const mark=el("span","","pa-chosen");mark.setAttribute("aria-hidden","true");if(chosen)mark.append(icon("check"));
      row.append(modelLabel(item));
      if(tariff){
        const score=rank(item),number=selectedCategory==="economic"&&credit?asCredits(score):score;
        const price=el("bdi",fmt.format(number),"pa-model-category-price");price.dir="ltr";price.title=fmt.format(number)+" "+unit;
        row.classList.add("pa-ranked-option");row.append(price);
        row.setAttribute("aria-description",fmt.format(number)+" "+unit);
      }
      row.append(mark);row.onclick=()=>{
        const option=supported(item);
        if(!option||select.disabled){row.disabled=true;listNotice(modelList,"این مدل دیگر در دسترس نیست. فهرست را دوباره باز کن.");return;}
        shell.close();
        if(select.selectedIndex!==option.index){
          select.selectedIndex=option.index;
          for(const event of ["input","change"])select.dispatchEvent(new Event(event,{bubbles:true}));
        }
      };
      const flags=modelCapabilityFlags(item.original,capabilities);
      const kinds=Object.keys(capabilityGlyphs).filter(kind=>flags[kind]);
      if(!kinds.length)return row;
      const wrap=el("div","","pa-model-option-wrap"),symbols=el("div","","pa-model-cap-symbols");
      symbols.setAttribute("role","group");
      symbols.setAttribute("aria-label",bilingual("قابلیت‌های مدل","Model capabilities"));
      for(const kind of kinds){
        const details=btn("","pa-model-cap-icon");
        details.dataset.capability=kind;details.title=capabilityLabel[kind]();
        details.setAttribute("aria-label",details.title+": "+item.name);
        details.setAttribute("aria-haspopup","dialog");
        details.append(icon(capabilityGlyphs[kind]));
        details.onclick=()=>showCapabilities(item,flags,kind,details);
        symbols.append(details);
      }
      wrap.append(row,symbols);
      return wrap;
    });
    modelList.replaceChildren(...rows);
    if(!rows.length)listNotice(modelList,tariff?"مدل دارای تعرفهٔ مشخص پیدا نشد.":selectedCategory==="free"&&!items.some(item=>item.raw.free)?"مدل رایگانی برای این اتصال در دسترس نیست.":"مدلی پیدا نشد.");
    modelList.scrollTop=0;
  }
  function listNotice(target,text){const note=el("p",text,"pa-picker-empty");note.setAttribute("role","status");target.append(note);}

  const rateList=el("div","","pa-rate-list"),rateSearch=searchField(uiText("جست‌وجوی تعرفه‌ها"),"نام یا شناسهٔ مدل",()=>renderRates()), rateControls=el("div","","pa-screen-controls");
  rateList.setAttribute("role","group");rateList.setAttribute("aria-label",uiText("نرخ مدل‌ها"));
  const bases=el("div","","pa-rate-modes"),unit=el("p","","pa-rate-unit");
  const rateModes=[["mixed","ترکیبی"],["input","ورودی"],["output","خروجی"]];
  const scenarioButton=btn("از برآورد");
  const resetScenario=btn("برداشتن برآورد");resetScenario.hidden=true;resetScenario.onclick=()=>{ratedScenario=null;rateBasis="mixed";renderRates();};
  function valueOf(item,basis){
    if(basis==="input"||basis==="output")return credit?asCredits(item.priced[basis]):item.priced[basis];
    if(basis==="scenario"&&ratedScenario){
      const {inputTokens,outputTokens,cachedTokens,runs}=ratedScenario;
      const total=estimateModelCost({input:item.priced.input,output:item.priced.output,cache:finite(item.model.cache_read_toman_per_million)},{
        input:inputTokens,output:outputTokens,cached:cachedTokens||0,runs
      }).total;
      return credit?asCredits(total):total;
    }
    if(credit)return referenceCredits(item.original,pricing);
    return item.priced.input===null||item.priced.output===null?null:0.9*item.priced.input+0.1*item.priced.output;
  }
  for(const [key,title] of rateModes){const choice=btn(title);choice.dataset.rate=key;choice.onclick=()=>{rateBasis=key;renderRates();};bases.append(choice);}
  scenarioButton.dataset.rate="scenario";scenarioButton.hidden=true;scenarioButton.onclick=()=>{rateBasis="scenario";renderRates();};bases.append(scenarioButton,resetScenario);
  rateControls.append(rateSearch.wrap,bases,unit);panes.rates.append(rateControls,rateList);
  function renderRates(){
    scenarioButton.hidden=!ratedScenario;resetScenario.hidden=!ratedScenario;
    for(const button of bases.querySelectorAll("[data-rate]"))button.setAttribute("aria-pressed",String(button.dataset.rate===rateBasis));
    const symbol=credit?"کردیت":"تومان";
    unit.textContent=rateBasis==="scenario"?symbol+"، بر اساس اندازهٔ پیام انتخابی":symbol+" برای هر 1 میلیون توکن"+(rateBasis==="mixed"?" · 90٪ ورودی، 10٪ خروجی":"");
    const rows=items.filter(item=>matches(item,rateSearch.field.value)).map(item=>({item,value:valueOf(item,rateBasis)}))
      .sort((a,b)=>(a.value??Infinity)-(b.value??Infinity)||a.item.index-b.item.index).map(({item,value})=>{
        const row=btn("","pa-rate-option");row.dataset.modelId=item.id;row.setAttribute("aria-label","برآورد "+item.name);
        const price=el("bdi",value===null?"نامشخص":fmt.format(value),"pa-tariff");price.dir=value===null?"rtl":"ltr";
        row.append(modelLabel(item),price);
        row.onclick=()=>{rememberedRateFocus=item.id;estimateModel=item;estimateMode="message";go("estimate");};
        return row;
      });
    rateList.replaceChildren(...rows);if(!rows.length)listNotice(rateList,"مدلی پیدا نشد.");
  }

  function renderEstimate(){
    const epoch=++estimateEpoch;
    const controls=el("div","","pa-estimate-tools"),body=el("div","","pa-estimate-scroll");
    const message=btn("یک پیام"),project=btn("کل پروژه");
    for(const [key,button] of [["message",message],["project",project]])button.setAttribute("aria-pressed",String(estimateMode===key));
    message.onclick=()=>{estimateMode="message";renderEstimate();panes.estimate.querySelector("button")?.focus({preventScroll:true});};
    project.onclick=()=>{estimateMode="project";renderEstimate();panes.estimate.querySelector('button:nth-child(2)')?.focus({preventScroll:true});};
    controls.append(message);if(estimateProject)controls.append(project);
    if(rememberedRateFocus){
      const back=btn("بازگشت به تعرفه‌ها","pa-estimate-back");
      back.onclick=()=>{go("rates",{focus:false});[...rateList.querySelectorAll("button")].find(b=>b.dataset.modelId===rememberedRateFocus)?.focus();};
      controls.append(back);
    }
    panes.estimate.replaceChildren(controls,body);
    if(estimateMode==="project"&&estimateProject){
      const ready=()=>epoch===estimateEpoch&&active==="estimate"&&shell.open&&body.isConnected;
      Promise.resolve(estimateProject({value:readPrompt()},estimateModel?.id||select.value,shell,{container:body,isOpen:ready,models:items.map(item=>item.original)})).catch(()=>{
        if(ready())listNotice(body,"برآورد باز نشد. دوباره امتحان کن.");
      });
      return;
    }
    if(!items.length){listNotice(body,"مدل قابل استفاده‌ای وجود ندارد.");return;}
    estimateModel=supported(estimateModel)?estimateModel:related();
    const model=el("select");model.dataset.paNativeSelect="true";model.dir="ltr";
    for(const item of items){choice(model,item.short,item.id);model.options[model.options.length-1].dataset.search=item.search;}
    model.value=estimateModel?.id||"";
    const view=el("div","","pa-estimate-result");
    const field=el("div",uiText("مدل برای برآورد"),"pa-estimate-model");field.append(model);body.append(field,view);
    modelSelect(model,{label:"مدل برای برآورد",search:true});
    function show(){
      const item=items.find(i=>i.id===model.value),option=supported(item);
      view.replaceChildren();
      if(!option||select.disabled){listNotice(view,"این مدل دیگر در دسترس نیست.");return;}
      estimateModel=item;
      const detail=modelCost({initialText:readPrompt(),credit,compact:true,pricingModel:item.model,onCompare:scenario=>{
        ratedScenario=scenario;rateBasis="scenario";go("rates");
      }});
      detail.update(option);
      for(const select of detail.element.querySelectorAll("select"))modelSelect(select,{label:"اندازهٔ پاسخ"});
      const advanced=detail.element.querySelector(".pa-model-cost-manual");
      const exp=el("details","","model-agent-assumption"),usage=agentUsage(profile,readPrompt()),example=agentCost(item.model,usage.input,usage.output,profile);
      exp.append(el("summary","برآورد یک مرحلهٔ ایجنت"),el("p",(credit?creditAmount(asCredits(example)):toman(example))+" · "+fmt.format(usage.input)+" ورودی و "+fmt.format(usage.output)+" خروجی. پاسخ واقعی و مراحل بعد متغیرند."));
      advanced.append(exp);
      const identity=el("details","","model-agent-assumption"),id=el("bdi",item.id);id.dir="ltr";
      identity.append(el("summary","شناسه و قابلیت‌ها"),id,el("p",features.filter(([key])=>item.raw[key]).map(([,label])=>label).join("، ")));
      advanced.append(identity);
      const reference=credit?referenceCredits(item.original,pricing):null;
      if(reference!==null){
        const capacity=el("details","","credit-reference");capacity.append(el("summary","ظرفیت تقریبی اشتراک"),el("strong","نرخ ترکیبی: "+creditAmount(reference)+" در هر 1 میلیون توکن"));
        for(const [key,tag] of [["period","کل دوره"],["week","هفتگی"],["burst","5 ساعته"]]){
          const amount=referenceTokens(quota?.credits?.[key]?.total,reference);
          if(amount!==null)capacity.append(el("span",tag+" ≈ "+compact.format(amount)+" توکن"));
        }
        capacity.append(el("small","90٪ ورودی و 10٪ خروجی، بدون کش. این ظرفیت‌ها با هم جمع نمی‌شوند."));
        advanced.append(capacity);
      }
      detail.element.querySelector(".pa-model-cost-name")?.remove();
      view.append(detail.element);
    }
    model.onchange=show;show();
  }
  shell.onkeydown=event=>{
    if(event.isComposing)return;
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();shell.close();return;}
    const field=active==="models"?modelSearch.field:active==="rates"?rateSearch.field:null,list=active==="models"?modelList:rateList;
    if(!field||!(event.target===field||list.contains(event.target))||event.target.closest(".pa-model-cap-icon"))return;
    const choices=[...list.querySelectorAll("button:is(.pa-model-option,.pa-rate-option):enabled")],i=choices.indexOf(document.activeElement);
    if(event.key==="Enter"&&event.target===field){event.preventDefault();choices[0]?.click();}
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();
      const next=i+(event.key==="ArrowDown"?1:-1);
      if(next<0)field.focus();else choices[next]?.focus();
    }
  };
  shell.onclose=()=>{
    capabilityDialog?.close();++estimateEpoch;tabsUI?.unmount();shell.remove();select.setAttribute("aria-expanded","false");
    if(select.getClientRects().length&&!select.disabled)select.focus({preventScroll:true});else if(trigger?.isConnected)trigger.focus({preventScroll:true});
  };
  document.body.append(shell);labelDialog(shell);renderModels();go("models",{focus:false});shell.showModal();modelSearch.field.focus({preventScroll:true});select.setAttribute("aria-expanded","true");
  void import("./farsify-model-tabs.js").then(({mountModelTabs})=>mountModelTabs($("nav"),()=>active,go)).then(ui=>{if(shell.isConnected)tabsUI=ui;else ui?.unmount();}).catch(()=>{});
}
