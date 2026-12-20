// Isolated V2 card: proposals are selected from a closed list and never dispatched.
const labels=Object.freeze({
 "npm.test":{fa:"اجرای تست‌های پروژه",en:"Run project tests",command:"npm test",runsProjectScripts:true},
 "npm.build":{fa:"بیلد پروژه",en:"Build the project",command:"npm run build",runsProjectScripts:true},
 "node.version":{fa:"نسخهٔ Node.js",en:"Node.js version",command:"node --version"},
 "node.help":{fa:"راهنمای Node.js",en:"Node.js help",command:"node --help"},
 "node.check-module":{fa:"بررسی نحو ماژول جاوااسکریپت",en:"Check JavaScript module syntax",suffix:".mjs"},
 "node.check-commonjs":{fa:"بررسی نحو CommonJS",en:"Check CommonJS syntax",suffix:".cjs"},
});
function safeSource(value,suffix){
 if(typeof value!=="string"||value.length<5||value.length>240||!value.endsWith(suffix))return false;
 const parts=value.split("/");
 return parts.length<=12&&parts.every(part=>/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}$/.test(part)&&!part.endsWith(".")&&
   !/^(?:node_modules|con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part));
}
export function prepareManualDeveloperCommand(input){
 if(!input||typeof input!=="object"||Array.isArray(input)||typeof input.action!=="string"||!Object.hasOwn(labels,input.action))
   throw new TypeError("Unsupported manual developer command");
 const item=labels[input.action];
 if(Object.keys(input).sort().join(",")!==(item.suffix?"action,source":"action")||item.suffix&&!safeSource(input.source,item.suffix))
   throw new TypeError("Only a supported project-relative source file is allowed");
 return Object.freeze({action:input.action,manualOnly:true,label:Object.freeze({fa:item.fa,en:item.en}),
   command:item.command||"node --check -- "+input.source,...(item.runsProjectScripts?{runsProjectScripts:true}:{}),...(item.suffix?{source:input.source}:{})});
}
export function createManualDeveloperCommandCard(input,{document=globalThis.document,clipboard=globalThis.navigator?.clipboard,language="fa",onCopy}={}){
 const review=prepareManualDeveloperCommand(input);
 if(!document||typeof document.createElement!=="function")throw new TypeError("A document is required");
 const locale=String(language).toLowerCase().startsWith("en")?"en":"fa";
 const loc=(fa,en)=>locale==="fa"?fa:en;
 const box=document.createElement("section");box.className="permission chat-surface pc-manual-command";
 const title=document.createElement("h3");title.textContent=review.label[locale];
 const help=document.createElement("p");help.textContent=loc(
  "این دستور اجرا نشده. فقط بعد از بررسی، کپی‌اش کن و اگر خواستی خودت در ترمینال پروژه واردش کن.",
  "This command has not run. Review it, then copy and paste it into the project terminal yourself if you want to run it.");
 const warning=document.createElement("p");warning.textContent=loc("این دستور می‌تواند اسکریپت‌های تعریف‌شدهٔ پروژه را اجرا کند. اول package.json را در محیط مورد اعتمادت بررسی کن.","This can run scripts defined by the project. Review package.json and only run it in a workspace you trust.");
 const text=document.createElement("pre");text.dir="ltr";text.tabIndex=0;text.textContent=review.command;
 const label=document.createElement("label"),check=document.createElement("input");check.type="checkbox";
 label.append(check,document.createTextNode(review.runsProjectScripts?
   loc("می‌دانم این دستور می‌تواند اسکریپت‌های پروژه را اجرا کند.","I understand this can run project-defined scripts."):
   loc("دستور را خواندم و می‌خواهم آن را کپی کنم.","I’ve reviewed the command and want to copy it.")));
 const action=document.createElement("button");action.type="button";action.disabled=true;action.textContent=loc("کپی دستور","Copy command");
 const status=document.createElement("p");status.setAttribute("role","status");
 let busy=false;
 const sync=()=>{action.disabled=!check.checked||busy;};check.addEventListener("change",sync);
 action.addEventListener("click",async event=>{
  if(!event.isTrusted||!check.checked||busy)return;
  busy=true;sync();status.textContent="";
  try{
   if(typeof clipboard?.writeText!=="function")throw Error("Clipboard unavailable");
   await clipboard.writeText(review.command);
   check.checked=false;status.textContent=loc("کپی شد. هیچ دستوری اجرا نشد.","Copied. Nothing was run.");
   onCopy?.(review);
  }catch{status.textContent=loc("کپی نشد؛ متن دستور را انتخاب و دستی کپی کن.","Could not copy. Select the command and copy it manually.");}
  finally{busy=false;sync();}
 });
 box.append(title,help,...(review.runsProjectScripts?[warning]:[]),text,label,action,status);
 return box;
}
