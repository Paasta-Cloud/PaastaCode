const testCommand="node --test --test-isolation=none --test-reporter=tap";
const valid=s=>s.length<=200&&/^[\p{L}\p{N}_][\p{L}\p{N}_.\/-]*\.(?:test|spec)\.(?:js|mjs|cjs)$/u.test(s)&&s.split("/").every(p=>!!p&&!p.startsWith(".")&&!/[. ]$/.test(p));
export function parseOpenCodeV2TestFile(text){
 const m=typeof text==="string"&&/^\/(?:test-file|run-test)(?=\s|$)\s*([\s\S]*)$/i.exec(text.trim());
 if(!m)return null;return {source:valid(m[1])?m[1]:"",invalid:!!m[1]&&!valid(m[1])};
}
export function mountOpenCodeV2TestFile({api,selection,locale=()=>"fa",anchor=document.body}){
 const t=(fa,en)=>locale()==="en"?en:fa;
 const make=(tag,label)=>{const node=document.createElement(tag);if(label!==undefined)node.textContent=label;return node;};
 let active=null;
 function handle(text){
  const cmd=parseOpenCodeV2TestFile(text);if(!cmd)return false;
  active?.close();
  const saved=selection?.();
  const same=()=>{const current=selection?.();return !!saved?.id&&current?.id===saved.id&&current?.scope===saved.scope;};
  const d=make("dialog");d.className="pa-context-dialog pa-v2-test-file";
  const head=make("header");head.className="pa-context-head";
  const close=make("button",t("بستن","Close"));close.type="button";close.onclick=()=>d.close();
  head.append(make("h2",t("اجرای یک فایل تست","Run one test file")),close);
  const body=make("div");body.className="pa-context-body";
  const label=make("label",t("مسیر نسبی فایل تست","Relative test file"));
  const file=make("input");file.type="text";file.dir="ltr";file.maxLength=200;file.placeholder="test/example.test.mjs";file.value=cmd.source;label.append(file);
  const preview=make("button",t("پیش‌نمایش","Preview"));preview.type="button";
  const run=make("button",t("تأیید و اجرای تست","Approve and run test"));run.type="button";
  const details=make("pre");details.dir="ltr";
  const status=make("p");status.setAttribute("role","status");
  const scopeError=()=>t("گفتگو عوض شده یا فعال نیست.","The conversation changed or is not active.");
  let approval=null, rev=0, busy=false;
  const refresh=()=>{preview.disabled=busy||!same()||!valid(file.value.trim());run.disabled=busy||!approval||!same();};
  const clear=()=>{approval=null;details.textContent="";rev++;};
  file.oninput=()=>{clear();status.textContent="";refresh();};
  preview.onclick=async()=>{
   const source=file.value.trim();if(busy||!same()||!valid(source))return;
   clear();const stamp=rev;busy=true;status.textContent="";refresh();
   try{
    const result=await api("v2/terminal/preview","POST",{sessionID:saved.id,action:"node.test-file",source});
    if(!d.open||stamp!==rev||!same())return;
    if(result?.action!=="node.test-file"||result.source!==source||result.sessionID!==saved.id||result.command!==testCommand||result.executesProjectCode!==true||typeof result.ticket!=="string"||!result.ticket)throw Error();
    approval={source,ticket:result.ticket};details.textContent=testCommand+" "+source;
   }catch{if(d.open&&stamp===rev)status.textContent=t("پیش‌نمایش آماده نشد. مسیر فایل را بررسی کنید.","Preview failed. Check the file path.");}
   finally{busy=false;refresh();}
  };
  run.onclick=async event=>{
   if(!event.isTrusted||busy||!approval)return;
   if(!same()){clear();status.textContent=scopeError();refresh();return;}
   const {source,ticket}=approval;clear();busy=true;file.disabled=true;refresh();
   status.textContent=t("در حال اجرا…","Running…");
   try{
    const result=await api("v2/terminal/run","POST",{sessionID:saved.id,action:"node.test-file",ticket,consent:"approve-node-test-once",source});
    if(d.open&&same())status.textContent=result?.result?.passed===true?t("تست موفق بود.","Test passed."):t("تست موفق نبود.","Test did not pass.");
   }catch{if(d.open&&same())status.textContent=t("تست اجرا نشد. برای تلاش دوباره پیش‌نمایش جدید بگیرید.","Test did not run. Get a fresh preview to retry.");}
   finally{busy=false;file.disabled=false;refresh();}
  };
  if(cmd.invalid)status.textContent=t("مسیر نسبی معتبر وارد کنید.","Enter a valid relative test file path.");
  else if(!same())status.textContent=scopeError();
  const warning=make("p",t("این تست کد پروژه و وابستگی‌هایش را اجرا می‌کند و ممکن است فایل‌ها را تغییر دهد. فقط کد قابل اعتماد را اجرا کنید.","This runs project code and its imports, which may change files. Only run code you trust."));
  body.append(label,warning,preview,run,details,status);d.append(head,body);anchor.append(d);active=d;
  d.addEventListener("close",()=>{clear();if(active===d)active=null;d.remove();},{once:true});
  d.showModal();refresh();return true;
 }
 return Object.freeze({handle,close:()=>active?.close()});
}
