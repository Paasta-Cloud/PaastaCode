const endpointValid=value=>{
 const hit=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/mcp$/.exec(value);
 return !!hit&&Number(hit[1])>=1024&&Number(hit[1])<=65535;
};
export function parseOpenCodeV2McpLocal(text){
 const m=typeof text==="string"&&/^\/mcp-local(?=\s|$)\s*([\s\S]*)$/i.exec(text.trim());
 if(!m)return null;
 return {endpoint:endpointValid(m[1])?m[1]:"",invalid:!!m[1]&&!endpointValid(m[1])};
}
export function parseOpenCodeV2McpLocalCalculator(text){
 const m=typeof text==="string"&&/^\/mcp-local-calc(?=\s|$)\s*([\s\S]*)$/i.exec(text.trim());
 if(!m)return null;
 return {endpoint:endpointValid(m[1])?m[1]:"",invalid:!!m[1]&&!endpointValid(m[1])};
}
const operand=value=>{
 const raw=value.trim();
 if(!/^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,15})?$/.test(raw))return null;
 const n=Number(raw);
 return Number.isFinite(n)&&Math.abs(n)<=1_000_000&&!Object.is(n,-0)?n:null;
};
export function mountOpenCodeV2McpLocal({api,selection,locale=()=>"fa",anchor=document.body}){
 const t=(fa,en)=>locale()==="en"?en:fa;
 const make=(tag,label)=>{const node=document.createElement(tag);if(label!==undefined)node.textContent=label;return node;};
 let active=null;
 function handle(text){
  const calc=parseOpenCodeV2McpLocalCalculator(text);
  if(calc)return calculator(calc);
  const cmd=parseOpenCodeV2McpLocal(text);if(!cmd)return false;
  active?.close();
  const saved=selection?.();
  const same=()=>{const current=selection?.();return !!saved?.id&&current?.id===saved.id&&current?.scope===saved.scope;};
  const d=make("dialog");d.className="pa-context-dialog pa-v2-mcp-local";
  const head=make("header");head.className="pa-context-head";
  const title=make("h2",t("فهرست ابزارهای MCP محلی","Local MCP tool catalogue"));
  d.setAttribute("aria-label",title.textContent);
  const close=make("button",t("بستن","Close"));close.type="button";close.onclick=()=>d.close();
  head.append(title,close);
  const body=make("div");body.className="pa-context-body";
  const label=make("label",t("نشانی سرور محلی","Local server address"));
  const endpoint=make("input");endpoint.type="text";endpoint.dir="ltr";endpoint.maxLength=35;endpoint.placeholder="http://127.0.0.1:8080/mcp";endpoint.value=cmd.endpoint;label.append(endpoint);
  const preview=make("button",t("پیش‌نمایش","Preview"));preview.type="button";
  const load=make("button",t("تأیید و دریافت فهرست","Approve and list tools"));load.type="button";
  const details=make("p");details.dir="ltr";
  const list=make("ul");list.dir="ltr";
  const status=make("p");status.setAttribute("role","status");
  const scopeError=()=>t("گفتگو عوض شده یا فعال نیست.","The conversation changed or is not active.");
  let approval=null, rev=0, busy=false;
  const refresh=()=>{preview.disabled=busy||!same()||!endpointValid(endpoint.value.trim());load.disabled=busy||!approval||!same();};
  const clear=()=>{approval=null;details.textContent="";list.replaceChildren();rev++;};
  endpoint.oninput=()=>{clear();status.textContent="";refresh();};
  preview.onclick=async()=>{
   const address=endpoint.value.trim();if(busy||!same()||!endpointValid(address))return;
   clear();const stamp=rev;busy=true;status.textContent="";refresh();
   try{
    const result=await api("v2/mcp/preview","POST",{id:saved.id,endpoint:address});
    if(!d.open||stamp!==rev||!same())return;
    if(result?.endpoint!==address||typeof result.ticket!=="string"||!result.ticket)throw Error();
    approval={endpoint:address,ticket:result.ticket};details.textContent=address;
   }catch{if(d.open&&stamp===rev)status.textContent=t("پیش‌نمایش آماده نشد. نشانی را بررسی کنید.","Preview failed. Check the address.");}
   finally{busy=false;refresh();}
  };
  load.onclick=async event=>{
   if(!event.isTrusted||busy||!approval)return;
   if(!same()){clear();status.textContent=scopeError();refresh();return;}
   const exact=approval;clear();busy=true;endpoint.disabled=true;refresh();
   status.textContent=t("در حال دریافت…","Listing…");
   try{
    const result=await api("v2/mcp/catalogue","POST",{id:saved.id,...exact,confirmed:true});
    if(!d.open||!same())return;
    if(!Array.isArray(result?.tools)||typeof result.truncated!=="boolean")throw Error();
    for(const entry of result.tools.slice(0,100)){
     if(typeof entry?.name!=="string"||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(entry.name)||!Number.isSafeInteger(entry.inputPropertyCount)||entry.inputPropertyCount<0)continue;
     list.append(make("li",entry.name+" ("+entry.inputPropertyCount+")"));
    }
    status.textContent=result.truncated||result.tools.length>100?t("بخشی از فهرست نمایش داده شد.","Showing a limited catalogue."):
      list.children.length?t("فهرست دریافت شد.","Catalogue loaded."):t("ابزاری در فهرست نیست.","No tools listed.");
   }catch{if(d.open&&same())status.textContent=t("فهرست دریافت نشد. برای تلاش دوباره پیش‌نمایش جدید بگیرید.","Could not list tools. Get a fresh preview to retry.");}
   finally{busy=false;endpoint.disabled=false;refresh();}
  };
  if(cmd.invalid)status.textContent=t("فقط نشانی http://127.0.0.1:PORT/mcp پذیرفته می‌شود.","Only http://127.0.0.1:PORT/mcp is accepted.");
  else if(!same())status.textContent=scopeError();
  const warning=make("p",t("با تأیید، فقط فهرست ابزارهای این سرور محلی خوانده می‌شود. هیچ ابزاری اجرا نمی‌شود و فهرست برای مدل ارسال نمی‌شود.","Approval only reads this local server's tool catalogue. No tool is run and the catalogue is not sent to the model."));
  body.append(label,warning,preview,load,details,list,status);d.append(head,body);anchor.append(d);active=d;
  d.addEventListener("close",()=>{clear();if(active===d)active=null;d.remove();},{once:true});
  d.showModal();refresh();return true;
 }
 function calculator(cmd){
  active?.close();
  const saved=selection?.();
  const same=()=>{const current=selection?.();return !!saved?.id&&current?.id===saved.id&&current?.scope===saved.scope;};
  const d=make("dialog");d.className="pa-context-dialog pa-v2-mcp-local pa-v2-mcp-calculator";
  const head=make("header");head.className="pa-context-head";
  const title=make("h2",t("محاسبه‌گر محلی MCP","Local MCP calculator"));
  d.setAttribute("aria-label",title.textContent);
  const close=make("button",t("بستن","Close"));close.type="button";close.onclick=()=>d.close();
  head.append(title,close);
  const body=make("div");body.className="pa-context-body";
  const addressLabel=make("label",t("نشانی سرور محلی","Local server address"));
  const endpoint=make("input");endpoint.type="text";endpoint.dir="ltr";endpoint.maxLength=35;endpoint.placeholder="http://127.0.0.1:8080/mcp";endpoint.value=cmd.endpoint;addressLabel.append(endpoint);
  const toolLabel=make("label",t("ابزار جمع","Addition tool")),tool=make("select");tool.dir="ltr";
  for(const name of ["add","sum"]){const option=make("option",name);option.value=name;tool.append(option);}
  toolLabel.append(tool);
  const aLabel=make("label",t("عدد اول","First number (a)")),a=make("input");
  const bLabel=make("label",t("عدد دوم","Second number (b)")),b=make("input");
  for(const field of [a,b]){field.type="text";field.dir="ltr";field.inputMode="decimal";field.maxLength=24;field.placeholder="0";}
  aLabel.append(a);bLabel.append(b);
  const all=[endpoint,tool,a,b];
  const preview=make("button",t("پیش‌نمایش","Preview"));preview.type="button";
  const run=make("button",t("تأیید و محاسبه","Approve and calculate"));run.type="button";
  const details=make("p");details.dir="ltr";
  const answer=make("output");answer.dir="ltr";
  const status=make("p");status.setAttribute("role","status");
  const scopeError=()=>t("گفتگو عوض شده یا فعال نیست.","The conversation changed or is not active.");
  let approval=null,rev=0,busy=false;
  const fields=()=>{
   const address=endpoint.value.trim(),x=operand(a.value),y=operand(b.value);
   return endpointValid(address)&&["add","sum"].includes(tool.value)&&x!==null&&y!==null?{endpoint:address,tool:tool.value,a:x,b:y}:null;
  };
  const clear=()=>{approval=null;details.textContent="";answer.textContent="";rev++;};
  const refresh=()=>{preview.disabled=busy||!same()||!fields();run.disabled=busy||!approval||!same();for(const field of all)field.disabled=busy;};
  for(const field of all)field.oninput=()=>{clear();status.textContent="";refresh();};
  preview.onclick=async event=>{
   const exact=fields();if(!event.isTrusted||busy||!same()||!exact)return;
   clear();const stamp=rev;busy=true;status.textContent="";refresh();
   try{
    const reply=await api("v2/mcp/calculator/preview","POST",{id:saved.id,...exact});
    if(!d.open||stamp!==rev||!same())return;
    if(reply?.endpoint!==exact.endpoint||reply.tool!==exact.tool||reply.a!==exact.a||reply.b!==exact.b||typeof reply.ticket!=="string"||!reply.ticket)throw Error();
    approval={...exact,ticket:reply.ticket};
    details.textContent=exact.endpoint+" · "+exact.tool+"("+exact.a+", "+exact.b+")";
   }catch{if(d.open&&stamp===rev)status.textContent=t("پیش‌نمایش ناموفق بود. تنظیم سرور محلی را بررسی کنید.","Preview failed. Check the configured local server.");}
   finally{busy=false;refresh();}
  };
  run.onclick=async event=>{
   if(!event.isTrusted||busy||!approval)return;
   const candidate=fields(),exact=approval;
   if(!same()||!candidate||Object.keys(candidate).some(key=>candidate[key]!==exact[key])){clear();status.textContent=scopeError();refresh();return;}
   approval=null;busy=true;refresh();status.textContent=t("در حال محاسبه…","Calculating…");
   try{
    const result=await api("v2/mcp/calculator/run","POST",{id:saved.id,...exact,confirmed:true});
    if(!d.open||!same())return;
    if(!Number.isFinite(result?.value)||Math.abs(result.value)>2_000_000)throw Error();
    answer.textContent=String(result.value);status.textContent=t("نتیجهٔ محاسبه","Calculation result");
   }catch{if(d.open&&same())status.textContent=t("محاسبه انجام نشد. ابزار سازگار و پیش‌نمایش تازه لازم است.","Calculation failed. A supported tool and a fresh preview are required.");}
   finally{busy=false;refresh();}
  };
  if(cmd.invalid)status.textContent=t("فقط نشانی http://127.0.0.1:PORT/mcp پذیرفته می‌شود.","Only http://127.0.0.1:PORT/mcp is accepted.");
  else if(!same())status.textContent=scopeError();
  const warning=make("p",t("با تأیید، فقط این دو عدد به سرور محلیِ نمایش‌داده‌شده فرستاده می‌شوند. داده‌ای از پروژه یا گفتگو ارسال نمی‌شود.","Approval sends only these two numbers to the displayed local server. No project or chat data is sent."));
  body.append(addressLabel,warning,toolLabel,aLabel,bLabel,preview,run,details,answer,status);d.append(head,body);anchor.append(d);active=d;
  d.addEventListener("close",()=>{clear();if(active===d)active=null;d.remove();},{once:true});
  d.showModal();refresh();return true;
 }
 return Object.freeze({handle,close:()=>active?.close()});
}
