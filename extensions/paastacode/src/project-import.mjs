import {lstat,realpath,readdir,open} from "node:fs/promises";
import {resolve,join,relative,isAbsolute} from "node:path";
import {constants} from "node:fs";
import {createHash} from "node:crypto";

const sources=["codex","claude","cursor","vscode","grok"],limit=90000;
const ruleSources=new Set(["codex","claude","cursor"]);
const jsonlSources=new Set(["codex","claude"]);
const labels={codex:"Codex",claude:"Claude Code",cursor:"Cursor",vscode:"VS Code",grok:"Grok"};
// Import only explicit text. No settings, hooks, credentials, databases or linked files.
async function safeText(root,name){
  const path=resolve(root,name);let info;
  const parts=name.split("/");
  for(let i=1;i<parts.length;i++){
    try{
      const parent=await lstat(join(root,...parts.slice(0,i)));
      if(parent.isSymbolicLink()||!parent.isDirectory())throw new Error("پیوند یا مسیر نامعتبر قابل ورود نیست.");
    }catch(error){if(error.code==="ENOENT")return null;throw error;}
  }
  try{info=await lstat(path);}catch(error){if(error.code==="ENOENT")return null;throw error;}
  const rel=relative(root,await realpath(path));
  if(info.isSymbolicLink()||isAbsolute(rel)||rel===".."||rel.startsWith("..\\")||rel.startsWith("../"))throw new Error("فایل پیوندی یا خارج از پروژه وارد نمی‌شود.");
  if(!info.isFile()||info.size>limit)throw new Error("فایل قواعد بیش از حد بزرگ یا نامعتبر است.");
  const file=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{
    const opened=await file.stat();
    if(!opened.isFile()||opened.dev!==info.dev||opened.ino!==info.ino||opened.nlink!==1||await realpath(path)!==path)throw new Error("مسیر فایل قوانین ایمن نیست.");
    const bytes=Buffer.alloc(limit+1),{bytesRead}=await file.read(bytes,0,bytes.length,0);if(bytesRead>limit)throw new Error("فایل قواعد بیش از حد بزرگ است.");const text=bytes.subarray(0,bytesRead).toString("utf8");if(text.includes("\0"))throw new Error("فقط فایل متنی وارد می‌شود.");return text;}finally{await file.close();}
}
const apparentSecret=/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9_-]{20,}|\b(?:api[_ -]?key|password|token)\s*[:=]\s*["']?[A-Za-z0-9_./+\-]{16,})/i;
export function cursorRule(text){
  const block=/^\uFEFF?---[ \t]*\r?\n([\s\S]{0,8192}?)^---[ \t]*(?:\r?\n|$)/m.exec(text);
  const fields=Object.create(null);
  if(!block||block.index!==0)return {scope:"unsupported"};
  let key;
  for(const line of block[1].split(/\r?\n/)){
    if(!line.trim()||line.trimStart().startsWith("#"))continue;
    const field=/^(description|globs|alwaysApply):[ \t]*(.*)$/.exec(line);
    if(field){
      key=field[1];if(Object.hasOwn(fields,key))return {scope:"unsupported"};
      fields[key]=field[2].trim();
    }else if(key==="globs"&&/^\s+-\s+\S/.test(line)){
      fields.globs+=","+line.trim().slice(1).trim();
    }else return {scope:"unsupported"};
  }
  if(fields.alwaysApply&&!["true","false"].includes(fields.alwaysApply))return {scope:"unsupported"};
  const unquote=value=>value.replace(/^(['"])(.*)\1$/,"$2");
  const description=unquote(fields.description||"");
  const globs=(fields.globs||"").replace(/^\[(.*)\]$/,"$1").split(",").map(value=>unquote(value.trim())).filter(Boolean);
  if(description.length>500||/^[>|&!]/.test(description)||globs.length>32||
     globs.some(pattern=>pattern.length>150||/[\\:]/.test(pattern)||pattern.startsWith("/")||pattern.split("/").includes("..")))
    return {scope:"unsupported"};
  const scope=globs.length?"path":fields.alwaysApply==="true"?"always":description?"suggested":"manual";
  return {scope,description,globs,...(scope==="always"?{content:text.slice(block[0].length)}:{})};
}
function conversation(text,source,format){
  if(text===undefined||text==="")return [];
  if(typeof text!=="string"||Buffer.byteLength(text)>900000)throw new Error("فایل گفتگو بیش از حد بزرگ است.");
  if(text.includes("\0"))throw new Error("فقط فایل متنی UTF-8 وارد می‌شود.");
  const verifyVisible=value=>{
    if(apparentSecret.test(value))throw new Error("متن احتمالاً اطلاعات ورود دارد. آن‌ها را از نسخهٔ خروجی حذف کن و دوباره فایل را انتخاب کن.");
    return value;
  };
  if(format==="text")return text.trim()?[{role:"user",text:"متن خروجی گفتگوی "+labels[source]+":\n"+verifyVisible(text)}]:[];
  if(format!=="jsonl"||!jsonlSources.has(source))throw new Error("قالب گفتگو پشتیبانی نمی‌شود؛ خروجی متنی یا Markdown انتخاب کنید.");
  const messages=[];
  for(const line of text.split(/\r?\n/).filter(s=>s.trim())){
    let value;try{value=JSON.parse(line);}catch{throw new Error("فایل JSONL معتبر نیست.");}
    // Codex rollout response_item and Claude message records; omit tool calls/results and metadata.
    const message=source==="codex"&&value?.type==="response_item"&&value.payload?.type==="message"?value.payload:source==="claude"&&["user","assistant"].includes(value?.type)?value.message:null;
    if(!message||!["user","assistant"].includes(message.role))continue;
    const content=typeof message.content==="string"?message.content:Array.isArray(message.content)?message.content.filter(p=>["text","input_text","output_text"].includes(p?.type)&&typeof p.text==="string").map(p=>p.text).join("\n"):"";
    if(content.trim())messages.push({role:message.role,text:verifyVisible(content)});
  }
  if(!messages.length)throw new Error("متن گفتگویی در این فایل پیدا نشد؛ خروجی متنی یا Markdown انتخاب کنید.");
  return messages;
}
export async function previewImport(workspace,input){
  if(!input||typeof input!=="object"||!sources.includes(input.source))throw new Error("ابزار مبدأ معتبر نیست.");
  if(input.rules!==undefined&&typeof input.rules!=="boolean")throw new Error("گزینهٔ قواعد معتبر نیست.");
  const root=await realpath(workspace),files=[],messages=[],skippedRules=[];
  if(input.rules!==false&&ruleSources.has(input.source)){
    let names=input.source==="codex"?["AGENTS.override.md","AGENTS.md"]:input.source==="claude"?["CLAUDE.md",".claude/CLAUDE.md"]:[".cursorrules"];
    if(input.source==="cursor"){
      const parent=join(root,".cursor"),directory=join(parent,"rules");
      try{const base=await lstat(parent);if(!base.isDirectory()||base.isSymbolicLink())throw new Error("پیوند در پوشهٔ قوانین مجاز نیست.");const info=await lstat(directory),rel=relative(root,await realpath(directory));if(!info.isDirectory()||info.isSymbolicLink()||rel.startsWith("..")||isAbsolute(rel))throw new Error("پوشهٔ قواعد باید داخل پروژه باشد.");const entries=await readdir(directory,{withFileTypes:true});names.push(...entries.filter(e=>e.isFile()&&/\.mdc$/i.test(e.name)).map(e=>".cursor/rules/"+e.name).sort());}catch(error){if(error.code!=="ENOENT")throw error;}
    }
    if(names.length>50)throw new Error("تعداد فایل‌های قواعد بیش از حد مجاز است.");
    let total=0;
    for(const name of names){let text=await safeText(root,name);if(text===null)continue;
      if(input.source==="cursor"&&/\.mdc$/i.test(name)){
        if(apparentSecret.test(text)){skippedRules.push({path:name,scope:"redacted"});continue;}
        const {scope,description,globs,content}=cursorRule(text);
        if(scope!=="always"||!content.trim()){skippedRules.push({path:name,scope,description,globs});continue;}
        text=content;
      }
      total+=text.length;if(total>limit)throw new Error("قواعد برای ورود یکجا بیش از حد طولانی است.");files.push(name);messages.push({role:"user",text:"قواعد واردشده از "+labels[input.source]+" («"+name+"»). محدودهٔ مسیر و شرط‌های خود فایل را حفظ کن؛ ارجاع فایل و هوک را خودکار اجرا نکن:\n"+text});if(input.source==="codex")break;}
  }
  messages.push(...conversation(input.text,input.source,input.format||"text"));
  if(!messages.length&&!skippedRules.length)throw new Error("قواعدی در ریشهٔ پروژه پیدا نشد. پوشهٔ پروژه را باز کنید یا فایل خروجی گفتگو را انتخاب کنید.");
  if(messages.reduce((sum,m)=>sum+m.text.length,0)>limit)throw new Error("متن برای ورود یکجا بیش از حد طولانی است؛ خروجی کوتاه‌تری انتخاب کنید.");
  const digest=createHash("sha256").update(JSON.stringify({source:input.source,messages})).digest("hex");
  return {source:input.source,title:"ورود از "+labels[input.source],files,messages,skippedRules,digest};
}
