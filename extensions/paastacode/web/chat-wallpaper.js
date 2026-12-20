const presets=[
 ["none","بدون تصویر"],["terminal-ridge","خط‌الرأس ترمینال"],["circuit-blueprint","نقشهٔ مدار"],["branch-orbit","مدار شاخه‌ها"]
];
const key="paastacode-chat-wallpaper-v1";
const desktop=window.paastacodeDesktop?.chatWallpaper;
const media=matchMedia("(forced-colors:active), (prefers-reduced-transparency:reduce)");
const database=()=>new Promise((resolve,reject)=>{
 const request=indexedDB.open(key,1);
 request.onupgradeneeded=()=>request.result.createObjectStore("images");
 request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
});
async function imageStore(operation,blob){
 if(desktop){
  const result=await desktop(operation,blob?new Uint8Array(await blob.arrayBuffer()):undefined);
  return operation==="get"&&result?new Blob([result],{type:"image/webp"}):result;
 }
 const db=await database();
 try{return await new Promise((resolve,reject)=>{
  const transaction=db.transaction("images",operation==="get"?"readonly":"readwrite");
  const collection=transaction.objectStore("images");
  const request=operation==="get"?collection.get("chosen"):operation==="delete"?collection.delete("chosen"):collection.put(blob,"chosen");
  transaction.oncomplete=()=>resolve(request.result);
  transaction.onabort=transaction.onerror=()=>reject(transaction.error);
 });}finally{db.close();}
}
export function mountChatWallpaper(parent,main){
 const root=document.documentElement;
 const d=(name,cls,txt)=>{const el=document.createElement(name);if(cls)el.className=cls;if(txt)el.textContent=txt;return el;};
 let saved={};try{saved=JSON.parse(localStorage.getItem(key)||"{}")||{};}catch{}
 let selected=presets.some(([id])=>id===saved.selected)||saved.selected==="custom"?saved.selected:"none";
 let blur=Number.isInteger(saved.blur)?Math.min(18,Math.max(0,saved.blur)):0;
 let preferenceRevision=0;
 let frost=saved.frost===true,custom,objectUrl,loading,revision=0;
 const layer=d("div","pc-chat-wallpaper"),photo=d("img"),veil=d("span","pc-chat-wallpaper-veil");
 layer.hidden=true;layer.setAttribute("aria-hidden","true");photo.alt="";photo.decoding="async";layer.append(photo,veil);main.prepend(layer);
 const card=d("section","pc-wallpaper-settings"),title=d("h3","","پس‌زمینهٔ چت"),caption=d("p","muted","فقط در فضای گفتگو دیده می‌شود. پس‌زمینه‌های آماده 4K هستند؛ تصویر شخصی فقط روی همین دستگاه ذخیره می‌شود.");
 const grid=d("div","pc-wallpaper-presets");grid.setAttribute("role","group");grid.setAttribute("aria-label","انتخاب پس‌زمینهٔ چت");
 const controls=d("div","pc-wallpaper-controls"),blurLabel=d("label","", "محوشدگی"),range=d("input"),value=d("output");
 range.type="range";range.min="0";range.max="18";range.step="1";range.id="chat-wallpaper-blur";blurLabel.htmlFor=range.id;value.htmlFor=range.id;
 const frostLabel=d("label","pc-wallpaper-frost"),check=d("input");check.type="checkbox";check.setAttribute("role","switch");frostLabel.append(check,d("span","","روکش شیشه‌ای"));
 controls.append(blurLabel,range,value,frostLabel);
 const files=d("div","pc-wallpaper-files"),file=d("input"),upload=d("button","","انتخاب تصویر از دستگاه"),useCustom=d("button","","تصویر شخصی"),remove=d("button","","حذف تصویر شخصی"),status=d("p","pc-wallpaper-status");
 file.type="file";file.accept="image/png,image/jpeg,image/webp";file.hidden=true;
 for(const button of [upload,useCustom,remove])button.type="button";
 status.setAttribute("role","status");files.append(upload,useCustom,remove,file);card.append(title,caption,grid,files,controls,status);parent.append(card);
 const buttons=presets.map(([id,label])=>{
  const button=d("button","pc-wallpaper-option");button.type="button";button.dataset.wallpaper=id;
  if(id!=="none"){const thumb=d("img");thumb.loading="lazy";thumb.alt="";thumb.width=480;thumb.height=270;thumb.src="/chat-wallpapers/"+id+"-thumb.webp";button.append(thumb);}
  else button.append(d("span","pc-wallpaper-blank","—"));
  button.append(d("span","",label));button.onclick=()=>choose(id);grid.append(button);return button;
 });
 function save(){
  preferenceRevision++;
  const preferences={selected,blur,frost};
  if(desktop){void desktop("save",preferences).catch(()=>{status.textContent="ذخیرهٔ تنظیمات در این محیط در دسترس نیست.";});return;}
  try{localStorage.setItem(key,JSON.stringify(preferences));}catch{status.textContent="ذخیرهٔ تنظیمات در این محیط در دسترس نیست.";}
 }
 function choose(id){selected=id;save();render();}
 function render(){
  const url=selected==="custom"?objectUrl:selected==="none"?"":"/chat-wallpapers/"+selected+".webp";
  const active=!!url&&!media.matches;
  const target=active&&root.dataset.prefGlass==="liquid"?main.parentElement:main;
  if(layer.parentElement!==target)target.prepend(layer);
  if(active){
   if(photo.getAttribute("src")!==url)photo.src=url;
   root.dataset.chatWallpaper=selected;
  }else{photo.removeAttribute("src");delete root.dataset.chatWallpaper;}
  layer.hidden=!active;layer.dataset.frost=String(frost);
  photo.style.filter=blur?"blur("+blur+"px)":"none";
  photo.style.transform=blur?"scale("+ (1+blur/250) +")":"none";
  for(const button of buttons)button.setAttribute("aria-pressed",String(button.dataset.wallpaper===selected));
  useCustom.hidden=remove.hidden=!custom;
  useCustom.setAttribute("aria-pressed",String(selected==="custom"));
  range.value=String(blur);range.disabled=check.disabled=selected==="none"||media.matches;
  check.checked=frost;value.value=blur+"px";
 }
 function replaceCustom(blob){
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  custom=blob;objectUrl=blob?URL.createObjectURL(blob):undefined;
 }
 async function loadCustom(){
  const started=revision,startedPreferences=preferenceRevision;
  if(desktop){
   try{
    const prefs=await desktop("preferences");
    if(prefs&&startedPreferences===preferenceRevision){
     ({selected,blur,frost}=prefs);render();
    }
   }catch{}
  }
  try{
   const blob=await imageStore("get");
   if(started!==revision)return;
   if(blob instanceof Blob&&blob.type==="image/webp")replaceCustom(blob);
   else if(selected==="custom"){selected="none";save();}
  }catch{if(started===revision&&selected==="custom")selected="none";}
  render();
 }
 upload.onclick=()=>file.click();
 useCustom.onclick=()=>choose("custom");
 remove.onclick=async()=>{
  if(loading)return;revision++;loading=true;upload.disabled=remove.disabled=true;
  try{await imageStore("delete");replaceCustom();if(selected==="custom")choose("none");else render();status.textContent="تصویر شخصی حذف شد.";}
  catch{status.textContent="حذف تصویر ممکن نشد.";}
  finally{loading=false;upload.disabled=remove.disabled=false;}
 };
 file.onchange=async()=>{
  const input=file.files?.[0];file.value="";
  if(!input||loading)return;
  if(!["image/png","image/jpeg","image/webp"].includes(input.type)||input.size>10*1024*1024){status.textContent="یک تصویر PNG، JPEG یا WebP تا 10 مگابایت انتخاب کن.";return;}
  loading=true;revision++;upload.disabled=remove.disabled=true;status.textContent="در حال آماده‌کردن تصویر…";
  let bitmap;
  try{
   bitmap=await createImageBitmap(input);
   if(bitmap.width*bitmap.height>48_000_000)throw Error("image dimensions");
   const canvas=d("canvas"),ratio=Math.min(1,3840/bitmap.width,2160/bitmap.height);
   canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
   const ctx=canvas.getContext("2d",{alpha:false});ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",.87));
   if(!blob||blob.type!=="image/webp")throw Error("image encoding");
   await imageStore("put",blob);replaceCustom(blob);choose("custom");status.textContent="تصویر روی همین دستگاه ذخیره شد.";
  }catch{status.textContent="تصویر آماده یا ذخیره نشد. یک فایل کوچک‌تر امتحان کن.";}
  finally{bitmap?.close();loading=false;upload.disabled=remove.disabled=false;}
 };
 range.oninput=()=>{blur=Number(range.value);render();};range.onchange=save;
 check.onchange=()=>{frost=check.checked;save();render();};
 media.addEventListener("change",render);
 new MutationObserver(render).observe(root,{attributes:true,attributeFilter:["data-pref-glass"]});
 render();void loadCustom();
 return ()=>{selected="none";blur=0;frost=false;save();render();};
}
