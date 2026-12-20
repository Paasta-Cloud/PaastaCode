// Read presentation data from the dedicated workspace tools, never raw metadata.
const shapes={
  find_references:{kind:"references",title:"ارجاع‌های کد",glyph:"search"},
  source_outline:{kind:"outline",title:"ساختار فایل کد",glyph:"code"},
  locate_symbols:{kind:"outline",title:"اعلان‌های کد",glyph:"code"},
  source_imports:{kind:"imports",title:"ماژول‌های واردشده",glyph:"code"},
  file_overview:{kind:"overview",title:"مشخصات فایل‌ها",glyph:"document"},
  list_tree:{kind:"tree",title:"ساختار پروژه",glyph:"folder"},
  dependency_inventory:{kind:"deps",title:"وابستگی‌های پروژه",glyph:"toolbox"},
  diagnose_build_log:{kind:"diagnose",title:"تشخیص خطای ساخت",glyph:"alert"},
  change_file:{kind:"change",title:"تغییر فایل پروژه",glyph:"edit"}
};
const actions={
 create:{title:"ایجاد فایل",glyph:"plus"},replace:{title:"ویرایش فایل",glyph:"edit"},
 copy:{title:"کپی فایل",glyph:"copy"},move:{title:"جابه‌جایی فایل",glyph:"folder"},remove:{title:"حذف فایل",glyph:"trash"}
};
const failures={
 "blocked-path":"این مسیر برای خواندن مجاز نیست.","not-available":"فایل یا پوشه در دسترس نبود.",
 "not_utf8":"محتوای فایل UTF-8 معتبر نیست.","non-text":"این فایل متن UTF-8 نیست.","changed":"محتوای فایل هنگام بررسی تغییر کرد.",
 "too-large":"فایل برای این بررسی بیش از حد بزرگ است.","file_too_large":"فایل برای این عملیات بیش از حد بزرگ است.",
 "file_changed":"فایل نسبت به نسخهٔ بررسی‌شده تغییر کرده است.","invalid_path":"مسیر فایل نامعتبر است.",
 "unavailable_path":"مسیر فایل در دسترس نیست.","access_denied":"دسترسی به فایل مجاز نیست.",
 "destination_exists":"یک فایل در مسیر مقصد وجود دارد.","replacement_not_unique":"متن جایگزینی پیدا نشد یا بیش از یک بار تکرار شده است.",
 "file_busy":"فایل در حال استفاده است.","storage_full":"فضای ذخیره‌سازی کافی نیست.",
 "unsupported-source":"این بررسی تنها برای JS، TS و Python است.","unsupported-manifest":"این بررسی به package.json نیاز دارد.",
 "invalid-json":"فایل JSON معتبر نیست.","invalid-manifest":"ساختار فایل وابستگی‌ها معتبر نیست.",
 "unsupported-log":"فقط فایل‌های متنی لاگ قابل بررسی‌اند.","invalid-range":"محدودهٔ درخواست معتبر نیست."
};
const dependencyRoles={dependencies:"اصلی",devDependencies:"توسعه",peerDependencies:"همتا",optionalDependencies:"اختیاری"};
const logKinds={
 "missing-module":"ماژول پیدا نشد",typecheck:"خطای نوع",syntax:"خطای نوشتاری کد",
 "tests-failed":"تست ناموفق",permission:"خطای دسترسی","out-of-memory":"کمبود حافظه",timeout:"پایان مهلت اجرا",
 deprecated:"استفاده از گزینهٔ قدیمی","unclassified-error":"خطای دسته‌بندی‌نشده","unclassified-warning":"هشدار دسته‌بندی‌نشده"
};
const declarations={class:"کلاس",function:"تابع","function*":"تابع مولد",def:"تابع",interface:"رابط",type:"نوع",enum:"شمارشی",const:"ثابت",let:"متغیر",var:"متغیر",namespace:"فضای نام"};
const num=(n,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=1e7;
const count=(n,label)=>n.toLocaleString("fa-IR-u-nu-latn")+" "+label;
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const known=(table,k)=>typeof k==="string"&&Object.hasOwn(table,k)?table[k]:null;
const text=(v,max=160)=>typeof v==="string"&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v)?v:"";
const path=(v,root=false)=>{
 const raw=text(v,240);if(root&&raw===".")return raw;
 if(!raw||/[:\\]/.test(raw)||raw.split("/").some(part=>!part||part.startsWith(".")||/^(?:secrets?|credentials?|private|keys?|certs?)$/i.test(part)||
   /(?:^|[.\-_])(?:secrets?|credentials?|tokens?|private[-_.]?key|passwords?)(?:[.\-_]|$)|\.(?:pem|pfx|p12|key)$/i.test(part)))return "";
 return raw;
};
const cell=(value,mono=false,tone)=>({value,mono,tone});
const section=(heading,rows,empty,notes=[])=>({heading,rows,empty,notes});
const error=(value,heading="")=>section(heading,[],known(failures,value)||"ابزار نتوانست این مورد را بررسی کند.");
const malformed="نتیجهٔ معتبر برای نمایش ثبت نشده است.";
const morePages=value=>num(value,1);
const resultPath=r=>path(r?.path);
const declarationsRows=symbols=>symbols.flatMap(item=>{
 const name=text(item?.name,100),label=known(declarations,text(item?.kind,20).replace(/\s+/g,""));
 return name&&label&&num(item?.line,1)?[[cell(name,true),cell(label),cell(count(item.line,"خط"))]]:[];
});
function changeView(view,data,input){
 view.error=true;
 const mode=input?.action,action=known(actions,mode),source=path(data?.path),destination=path(data?.destination);
 if(!action||!object(data)||typeof data.ok!=="boolean")return view;
 const needsDestination=mode==="copy"||mode==="move";
 const match=!!source&&data.action===mode&&source===path(input.path)&&
   (needsDestination?!!destination&&destination===path(input.destination):data.destination===undefined);
 const pair=data.lineChanges?.exact===true&&num(data.lineChanges.added)&&num(data.lineChanges.removed)?
   {additions:data.lineChanges.added,deletions:data.lineChanges.removed}:null;
 if(!data.ok){
  if(match&&mode==="move"&&data.status==="copied_source_retained_or_changed"){
   view.sections=[section("نتیجهٔ جابه‌جایی",[[cell(source,true),cell("حذف مبدأ تأیید نشد")],
     [cell(destination,true),cell("نسخه در مقصد ایجاد شد")]],"",["فایل مقصد کپی شده، اما جابه‌جایی کامل نشده است."])];
   view.hint=destination;
   view.change={files:[{path:destination,counts:pair}]};
  }else view.sections=[error(data.status??data.error)];
  return view;
 }
 if(!match||data.unchanged===true&&mode!=="replace")return view;
 view.error=false;
 const unchanged=data.unchanged===true;
 const sourceLabel=unchanged?"بدون تغییر":({create:"ایجاد شد",replace:"ویرایش شد",remove:"حذف شد",copy:"فایل مبدأ",move:"مبدأ جابه‌جایی"})[mode];
 const rows=[[cell(source,true),cell(sourceLabel)]];
 if(needsDestination)rows.push([cell(destination,true),cell("مسیر مقصد")]);
 const notes=unchanged?["محتوای فایل تغییری نکرد."]:!pair?["تعداد دقیق خط‌های اضافه یا حذف‌شده ثبت نشد."]:[];
 view.hint=needsDestination?destination:source;
 view.sections=[section("مسیرهای ثبت‌شده",rows,"",notes)];
 if(!unchanged)view.change={files:[{path:needsDestination?destination:source,counts:pair},...(mode==="move"?[{path:source,counts:pair?{additions:0,deletions:0}:null}]:[])]};
 return view;
}
export function codingToolView(part){
 const key=typeof part?.tool==="string"&&part.tool.startsWith("paasta_workspace_")?part.tool.slice("paasta_workspace_".length):"";
 const spec=known(shapes,key);if(!spec)return null;
 const state=part.state??{},input=state.input??{},action=key==="change_file"?known(actions,input.action):null;
 const view={...spec,...action,error:false,hint:"",facts:[],sections:[]};
 if(state.status==="pending"||state.status==="running")return {...view,sections:[section("",[],"هنوز نتیجه‌ای ثبت نشده است.")]};
 if(state.status!=="completed")return {...view,error:true,sections:[section("",[],"اجرای ابزار کامل نشد. جزئیات خام نمایش داده نمی‌شود.")]};
 const fallback={...view,error:true,sections:[section("",[],malformed)]};
 const raw=state.output;
 if(typeof raw!=="string"||raw.length>48000)return fallback;
 let result;try{result=JSON.parse(raw);}catch{return fallback;}
 if(!object(result))return fallback;
 if(key==="change_file")return changeView(fallback,result,input);
 if(result.error)return {...view,error:true,sections:[error(result.error)]};
 if(key==="list_tree"){
  const folder=path(result.path,true);
  if(!folder||!Array.isArray(result.entries)||result.entries.length>100)return fallback;
  const rows=result.entries.flatMap(r=>{const target=path(r?.path);return target&&["file","directory"].includes(r.kind)?
   [[cell(target,true),cell(r.kind==="directory"?"پوشه":"فایل")]]:[];});
  view.hint=folder==="."?"":folder;
  view.facts=[count(rows.length,"مورد در این بخش")];
  view.sections=[section("فهرست پروژه",rows,result.entries.length?malformed:"فایل یا پوشه‌ای در این بخش نیست.",
   result.scanLimited===true||morePages(result.nextOffset)?["فهرست کامل نیست؛ این فقط بخشی از پروژه است."]:[])];
  return view;
 }
 if(!Array.isArray(result.results)||result.results.length>20)return fallback;
 if(key==="find_references"){
  const folder=path(result.folder,true);
  if(!folder||!num(result.filesChecked)||!num(result.skippedFiles))return fallback;
  const symbol=text(input.symbol,80);
  view.hint=/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(symbol)?symbol:"";
  let matches=0;
  for(const entry of result.results){
   const file=resultPath(entry);if(!file||!Array.isArray(entry.locations)||entry.locations.length>4)continue;
   const rows=entry.locations.flatMap(at=>num(at?.line,1)&&num(at?.column,1)?
     [[cell(String(at.line)+":"+String(at.column),true),cell("خط:ستون")]]:[]);
   matches+=rows.length;
   view.sections.push(section(file,rows,malformed,entry.moreInFile===true?["این فایل ارجاع‌های دیگری هم دارد."]:[]));
  }
  view.facts=[count(result.filesChecked,"فایل بررسی‌شده"),count(matches,"ارجاع ثبت‌شده")];
  if(result.skippedFiles)view.facts.push(count(result.skippedFiles,"فایل ردشده"));
  view.sections.unshift(section("",[],view.sections.length?
    "این جست‌وجو متنی است؛ نظرها و رشته‌ها هم ممکن است مطابق باشند.":
    result.results.length?malformed:"در این بخش ارجاعی پیدا نشد.",
    result.scanLimited===true||morePages(result.nextOffset)?["تمام پروژه بررسی نشد؛ این فقط یک بخش از جست‌وجوست."]:[]));
  return view;
 }
 let verified=0,issues=0;
 for(const entry of result.results){
  const file=resultPath(entry);
  if(entry?.error){issues++;view.sections.push(error(entry.error,file));continue;}
  if(!file){issues++;view.sections.push(section("",[],malformed));continue;}
  let group;
  if(key==="file_overview"&&num(entry.bytes)&&num(entry.lines)){
   group=section(file,[[cell(count(entry.lines,"خط")),cell(count(entry.bytes,"بایت"))]],"");
  }else if((key==="source_outline"||key==="locate_symbols")&&Array.isArray(entry.symbols)&&entry.symbols.length<=12){
   group=section(file,declarationsRows(entry.symbols),entry.symbols.length?malformed:"در این بخش اعلانی پیدا نشد.",
     morePages(entry.nextStart)?["این فهرست کامل نیست."]:[]);
  }else if(key==="source_imports"&&Array.isArray(entry.imports)&&entry.imports.length<=20){
   const rows=entry.imports.flatMap(row=>num(row?.line,1)&&Array.isArray(row.modules)&&row.modules.length<=8?row.modules.flatMap(name=>{
     const specifier=text(name,120);return /^[\p{ID_Continue}@+./_-]+$/u.test(specifier)?[[cell(specifier,true),cell(count(row.line,"خط"))]]:[];
   }):[]);
   group=section(file,rows,entry.imports.length?malformed:"ماژول واردشده‌ای در این بخش دیده نشد.",
     morePages(entry.nextStart)?["این فهرست کامل نیست."]:[]);
  }else if(key==="dependency_inventory"&&entry.directOnly===true&&num(entry.total)&&Array.isArray(entry.dependencies)&&entry.dependencies.length<=32){
   const rows=entry.dependencies.flatMap(row=>{
    const pkg=text(row?.name,160),role=known(dependencyRoles,row?.group),version=text(row?.version,80);
    if(!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(pkg)||!role)return [];
    return [[cell(pkg,true),cell(role),cell(/^(?:[~^*<>=|.xX\d\s-]+(?:-[a-zA-Z0-9.-]+)?|latest|next|beta|alpha|canary)$/.test(version)?version:"نسخهٔ رجیستری ثبت نشده",!!version)]];
   });
   group=section(file,rows,entry.dependencies.length?malformed:"وابستگی مستقیمی در این بخش پیدا نشد.",
    [count(entry.total,"وابستگی مستقیم"),...(morePages(entry.nextOffset)?["فهرست ادامه دارد."]:[])]);
  }else if(key==="diagnose_build_log"&&entry.classificationOnly===true&&num(entry.totalLines)&&Array.isArray(entry.signals)&&entry.signals.length<=20){
   const rows=entry.signals.flatMap(row=>{
    const kind=known(logKinds,row?.kind),code=/^(?:TS|CS)\d{3,5}$/.test(row?.code||"")?row.code:"";
    if(!kind||!["error","warning"].includes(row?.severity)||!num(row.firstLine,1)||!num(row.count,1))return [];
    return [[cell(kind),...(code?[cell(code,true)]:[]),cell(row.severity==="error"?"خطا":"هشدار",false,row.severity),
      cell(count(row.firstLine,"خط نخست")),cell(count(row.count,"رخداد"))]];
   });
   group=section(file,rows,entry.signals.length?malformed:"در این بخش خطا یا هشداری شناسایی نشد.",
    [count(entry.totalLines,"خط در فایل"),...(morePages(entry.nextStart)?["همهٔ گروه‌های این لاگ بررسی نشده‌اند."]:[])]);
  }
  if(group){verified++;view.sections.push(group);}else{issues++;view.sections.push(section(file,[],malformed));}
 }
 if(!view.sections.length)return fallback;
 view.error=verified===0&&issues>0;
 view.partial=verified>0&&issues>0;
 view.facts=[count(verified,"فایل با نتیجه"),...(issues?[count(issues,"فایل بی‌نتیجه")]:[])];
 view.hint=result.results.length===1?resultPath(result.results[0]):"";
 return view;
}
export function renderCodingTool(body,view,make,resultBar){
 const lines=view.sections.flatMap(group=>[group.heading,...group.rows.map(row=>row.map(item=>item.value).join(" · ")),...group.notes].filter(Boolean));
 const canCopy=view.sections.some(group=>group.rows.length>0);
 body.append(resultBar("جزئیات نتیجه",view.glyph,canCopy?[...view.facts,...lines].join("\n"):null).row);
 const panel=make("div","tool-output pc-coding-content");
 panel.tabIndex=0;
 panel.setAttribute("role","region");
 panel.setAttribute("aria-label",view.title);
 if(view.facts.length){
  const facts=make("ul","pc-coding-facts");
  for(const fact of view.facts)facts.append(make("li","",fact));
  panel.append(facts);
 }
 for(const part of view.sections){
  const group=make("section","pc-coding-section");
  if(part.heading){
   const h=make("h4",""),label=make("bdi","",part.heading);
   label.dir=path(part.heading)&&/[.\/]/.test(part.heading)?"ltr":"auto";
   h.append(label);group.append(h);
  }
  if(part.rows.length){
   const rows=make("ul","pc-coding-rows");
   for(const values of part.rows){
    const row=make("li","pc-coding-row");
    for(const {value,mono,tone} of values){
      const item=make("bdi",mono?"pc-coding-code":"",value);
      if(mono)item.dir="ltr";
      if(tone)item.dataset.tone=tone;
      row.append(item);
    }
    rows.append(row);
   }
   group.append(rows);
  }else if(part.empty)group.append(make("p","pc-coding-note",part.empty));
  for(const note of part.notes)group.append(make("p","pc-coding-note",note));
  panel.append(group);
 }
 body.append(panel);
}
