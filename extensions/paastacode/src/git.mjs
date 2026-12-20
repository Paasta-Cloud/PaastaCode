import {spawn} from "node:child_process";
import {resolve,relative,isAbsolute} from "node:path";
import {open,realpath,lstat} from 'node:fs/promises';
function safeDraftPath(value) {
  if (typeof value !== "string" || !value || value.length > 512) return false;
  if (value.startsWith("/") || value.startsWith("\\") || /^[a-zA-Z]:/.test(value)) return false;
  return !value.split(/[\\/]+/).some(part => {
    const low = part.toLowerCase();
    return !part || part === "." || part === ".." || part === ".git"
      || low === ".env" || low.startsWith(".env.")
      || low.endsWith(".pem") || low.endsWith(".key") || low.endsWith(".p12") || low.endsWith(".pfx")
      || low === "id_rsa" || low === "id_ed25519";
  });
}
import {linePair} from "../web/change-metrics.js";

export class WorkspaceGit {
  constructor(workspace){this.workspace=resolve(workspace);this.queue=Promise.resolve();}
  async call(args,{allowFailure=false}={}){
    return new Promise((done,fail)=>{
      const child=spawn("git",["-c","core.quotepath=false",...args],{cwd:this.workspace,windowsHide:true,stdio:["ignore","pipe","pipe"],env:{...process.env,GIT_TERMINAL_PROMPT:"0",GCM_INTERACTIVE:"never",GIT_SSH_COMMAND:"ssh -o BatchMode=yes"}});
      let output="",size=0,finished=false;
      const timer=setTimeout(()=>{finished=true;child.kill();fail(new Error("عملیات گیت طول کشید؛ اتصال و دسترسی مخزن را بررسی کنید."));},45000);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data",chunk=>{size+=Buffer.byteLength(chunk);if(size>1_000_000){finished=true;child.kill();clearTimeout(timer);fail(new Error("خروجی بزرگ است؛ فایل کوچک‌تری انتخاب کنید."));}else output+=chunk;});
      child.stderr.resume(); // Remote URLs, credential helpers and hooks may print secrets.
      child.once("error",()=>{clearTimeout(timer);if(!finished)fail(new Error("گیت در دسترس نیست؛ Git را نصب و دوباره تلاش کنید."));});
      child.once("close",code=>{clearTimeout(timer);if(finished)return;if(code&&!allowFailure)fail(new Error("عملیات گیت کامل نشد. تغییرات محلی را نگه دارید و دسترسی مخزن یا تعارض فایل‌ها را بررسی کنید."));else done({code,output});});
    });
  }
  async root(){const r=await this.call(["rev-parse","--show-toplevel"],{allowFailure:true});if(r.code)return false;const normalize=p=>process.platform==="win32"?resolve(p).toLowerCase():resolve(p);if(normalize(await realpath(r.output.trim()))!==normalize(await realpath(this.workspace)))throw new Error("پوشهٔ بازشده ریشهٔ مخزن نیست؛ پوشهٔ اصلی مخزن را باز کنید.");return true;}
  async status({includeLineCounts=false}={}){
    if(!await this.root())return {repository:false,files:[]};
    const raw=(await this.call(["status","--porcelain=v1","-z","--untracked-files=all"])).output.split("\0"),files=[];
    for(let i=0;i<raw.length;i++){const entry=raw[i];if(!entry)continue;const status=entry.slice(0,2),path=entry.slice(3);const previous=/[RC]/.test(status)?raw[++i]:undefined;files.push({path,status,previous});}
    const branch=(await this.call(["symbolic-ref","--quiet","--short","HEAD"],{allowFailure:true})).output.trim()||"HEAD";
    const upstream=(await this.call(["rev-parse","--abbrev-ref","--symbolic-full-name","@{u}"],{allowFailure:true})).output.trim();
    const count=upstream?(await this.call(["rev-list","--left-right","--count","HEAD...@{u}"],{allowFailure:true})).output.trim().split(/\s+/).map(Number):[0,0];
    const remotes=(await this.call(["remote"])).output.trim().split("\n").filter(Boolean);
    const lineCounts=includeLineCounts?await this.lineCounts(files):undefined;
    return {repository:true,branch,upstream,ahead:count[0]||0,behind:count[1]||0,remotes,files,...(lineCounts?{lineCounts}:{})};
  }
  async lineCounts(files){
    // Compare the working tree with its committed baseline, rather than
    // adding staged and unstaged diffs which would count repeated edits.
    const committed=new Map(),untracked=files.filter(file=>file.status==="??"&&safeDraftPath(file.path)).slice(0,40);
    if(files.some(file=>file.status!=="??"))try{
      const head=await this.call(["rev-parse","--verify","HEAD"],{allowFailure:true});
      if(!head.code){
        const {output}=await this.call(["diff","--numstat","-z","--find-renames","--no-ext-diff","--no-textconv","HEAD","--"]);
        for(const [path,counts] of parseNumstat(output))committed.set(path,counts);
      }
    }catch{/* Leave the unavailable rows uncounted. */}
    for(const file of files)if(file.status!=="??"&&safeDraftPath(file.path)&&(!file.previous||safeDraftPath(file.previous))&&!/[U]/.test(file.status))
      file.lineCounts=committed.get(file.path)??null;
    const project=await realpath(this.workspace);
    const countNew=async file=>{
      const target=resolve(project,file.path);
      try{
        const info=await lstat(target),physical=await realpath(target),inside=relative(project,physical);
        if(!inside||inside.startsWith("..")||isAbsolute(inside)||info.isSymbolicLink()||!info.isFile()||info.nlink!==1||info.size>256000)return;
        const handle=await open(physical,"r");
        try{
          const info=await handle.stat();
          if(!info.isFile()||info.nlink!==1||info.size>256000)return;
          const buffer=Buffer.alloc(256001),{bytesRead}=await handle.read(buffer,0,buffer.length,0);
          if(bytesRead>256000)return;
          const sample=buffer.subarray(0,bytesRead);
          if(sample.includes(0))return;
          const text=new TextDecoder("utf-8",{fatal:true}).decode(sample);
          const lines=text?text.split("\n").length-Number(text.endsWith("\n")):0;
          file.lineCounts=sample.length>0&&text===""?{additions:1,deletions:0}:{additions:lines,deletions:0};
        }finally{await handle.close();}
      }catch{/* Missing, binary, protected, or oversized means no count. */}
    };
    for(let i=0;i<untracked.length;i+=4)await Promise.all(untracked.slice(i,i+4).map(countNew));
    let additions=0,deletions=0,counted=0;
    for(const file of files){file.lineCounts=linePair(file.lineCounts);if(file.lineCounts){additions+=file.lineCounts.additions;deletions+=file.lineCounts.deletions;counted++;}}
    return {additions:counted?additions:null,deletions:counted?deletions:null,counted,complete:counted===files.length};
  }
  async diff(path){
    const base={path,worktree:'',staged:'',untracked:''};
    const done=(kind,text)=>({...base,kind,text});
    if(!safeDraftPath(path))throw Object.assign(Error('مقایسهٔ فایل محرمانه برای حفاظت از محتوای آن در دسترس نیست.'),{code:'WORKSPACE_PRIVATE_PATH'});
    const state=await this.status(),file=state.files.find(f=>f.path===path);
    if(!state.repository)return done('unavailable','این فضای کار مخزن Git نیست.');
    if(!file)return done('unchanged','این فایل تغییر ثبت‌نشده‌ای در Git ندارد.');
    if(file.previous&&!safeDraftPath(file.previous))throw Object.assign(Error('نام قبلی این فایل محرمانه است. پیش‌نمایش تغییرات پنهان شد.'),{code:'WORKSPACE_PRIVATE_PATH'});
    const paths=file.previous?[file.previous,path]:[path];
    const args=['--no-ext-diff','--no-textconv','--',...paths];
    const worktree=(await this.call(['--literal-pathspecs','diff',...args])).output;
    const staged=(await this.call(['--literal-pathspecs','diff','--cached',...args])).output;
    let untracked='';
    if(file.status==='??'){
      const target=resolve(this.workspace,path),info=await lstat(target),within=relative(await realpath(this.workspace),await realpath(target));
      if(info.isSymbolicLink()||!info.isFile()||info.nlink!==1||within.startsWith('..')||isAbsolute(within))return done('unavailable','پیش‌نمایش این مسیر در دسترس نیست.');
      if(info.size>256000)return done('unavailable','این فایل برای نمایش یکجای تغییرات بزرگ است.');
      const handle=await open(target,'r');
      try{
        const bytes=Buffer.alloc(256001),{bytesRead}=await handle.read(bytes,0,bytes.length,0);
        if(bytesRead>256000)return done('unavailable','این فایل برای نمایش یکجای تغییرات بزرگ است.');
        const bytesUsed=bytes.subarray(0,bytesRead);let content;
        try{
          if(bytesUsed.includes(0))throw Error();
          content=new TextDecoder('utf-8',{fatal:true}).decode(bytesUsed);
        }catch{return done('binary','فایل دودویی است و تغییر خطی ندارد.');}
        if(content){
          const lines=content.split('\n'), ends=content.endsWith('\n');
          if(ends)lines.pop();
          untracked='--- /dev/null\n+++ '+path+'\n@@ -0,0 +1,'+lines.length+' @@\n'+lines.map(line=>'+'+line).join('\n')+(ends?'\n':'\n\\ No newline at end of file\n');
        }else return done('metadata','فایل خالی تازه اضافه شده است.');
      }finally{await handle.close();}
    }
    const text=[worktree,staged,untracked].filter(Boolean).join('\n');
    if(!text)return done('unchanged','تغییر قابل نمایش وجود ندارد.');
    const kind=/^@@ /m.test(text)?'patch':/^Binary files .* differ$|^GIT binary patch$/m.test(text)?'binary':'metadata';
    return {path,kind,worktree,staged,untracked,text};
  }
  action(input){const work=this.queue.then(async()=>{this.busy=true;try{return await this.perform(input);}finally{this.busy=false;}});this.queue=work.catch(()=>{});return work;}
  async perform(input){
    const {action}=input;
    if(action==="init"){if(await this.root())throw new Error("این پروژه مخزن گیت دارد.");await this.call(["init","--initial-branch=main"]);return this.status();}
    const state=await this.status();if(!state.repository)throw new Error("ابتدا مخزن گیت بسازید.");
    if(action==="commit"){
      if(typeof input.message!=="string"||!input.message.trim()||input.message.length>2000)throw new Error("پیام کامیت را بنویسید.");
      if(!Array.isArray(input.paths)||!input.paths.length||input.paths.length>500||input.paths.some(p=>typeof p!=="string"||!state.files.some(f=>f.path===p)||/(^|\/)(\.env(?:\..*)?|[^/]+\.(pem|key))$/i.test(p)))throw new Error("فایل‌های کامیت را انتخاب کنید؛ فایل‌های کلید و محیطی را جداگانه مدیریت کنید.");
      const paths=[...new Set(input.paths.flatMap(path=>{const file=state.files.find(f=>f.path===path);return file.status.includes("R")&&file.previous?[path,file.previous]:[path];}))];
      await this.call(["add","--",...input.paths]);await this.call(["commit","--only","-m",input.message,"--",...paths]);
    }else if(action==="branch"){
      if(typeof input.branch!=="string"||input.branch.length>150||input.branch.startsWith("-"))throw new Error("نام شاخه معتبر نیست.");
      await this.call(["check-ref-format","--branch",input.branch]);await this.call(["switch",...(input.create?["-c"]:[]),input.branch]);
    }else if(action==="remote"){
      const url=input.url;if(typeof url!=="string"||url.length>1000||!(/^[\w.-]+@[\w.-]+:[\w./-]+$/.test(url)||(()=>{try{const u=new URL(url);return ["https:","ssh:"].includes(u.protocol)&&!u.password&&(u.protocol!=="https:"||!u.username)&&!!u.hostname;}catch{return false;}})()))throw new Error("نشانی HTTPS یا SSH مخزن را بدون رمز یا توکن وارد کنید.");
      await this.call(["remote",state.remotes.includes("origin")?"set-url":"add","origin",url]);
    }else if(action==="fetch")await this.call(["fetch","origin"]);
    else if(action==="pull")await this.call(["pull","--ff-only"]);
    else if(action==="push"){if(state.branch==="HEAD")throw new Error("برای ارسال، یک شاخه باز کنید.");await this.call(["push","--set-upstream","origin",state.branch]);}
    else throw new Error("عملیات گیت معتبر نیست.");
    return this.status();
  }
}


export function parseNumstat(value){
 const result=new Map(),records=typeof value==="string"?value.split("\0"):[];
 for(let i=0;i<records.length;i++){
   const entry=/^(\d{1,15}|-)\t(\d{1,15}|-)\t([\s\S]*)$/.exec(records[i]);
   if(!entry)continue;
   const path=entry[3]||records[i+2];
   if(!entry[3])i+=2; // NUL, old name, NUL, new name, NUL.
   if(path&&entry[1]!=="-"&&entry[2]!=="-"){const count=linePair({additions:Number(entry[1]),deletions:Number(entry[2])});if(count)result.set(path,count);}
 }
 return result;
}
