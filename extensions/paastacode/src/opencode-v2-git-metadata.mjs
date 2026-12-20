import {lstat,open,realpath} from "node:fs/promises";
import {isAbsolute,join,normalize} from "node:path";

const samePath=(a,b)=>process.platform==="win32"?normalize(a).toLowerCase()===normalize(b).toLowerCase():normalize(a)===normalize(b);
const identity=(a,b)=>!!a&&!!b&&a.dev===b.dev&&a.ino===b.ino;
const unchanged=(a,b)=>identity(a,b)&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
const status=code=>({code:"git-metadata-"+code});
const sensitive=/(?:paasta(?:_ai)?_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_|sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{18,}|AKIA[A-Z0-9]{16}|(?:^|[-/_])(?:private|secret|credential|password|token)(?:[-/_]|$))/i;
const branchName=name=>/^([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)*$/.test(name)&&name.length<=90&&
  !name.includes("..")&&!name.includes("@{")&&!name.split("/").some(part=>part.endsWith(".lock")||part.endsWith("."))&&!sensitive.test(name);
async function stat(path){
 try{return await lstat(path);}catch(error){if(error.code==="ENOENT")return null;throw error;}
}

// Deliberately only HEAD from a real in-workspace .git directory. Does not
// resolve refs, invoke Git/its config/hooks, inspect history or follow gitfiles.
export async function inspectScopedGitMetadata({workspace,current=()=>true,signal}={}){
 const live=()=>!signal?.aborted&&current()===true;
 const remote=path=>process.platform==="win32"&&/^[/\\]{2}/u.test(path);
 if(typeof workspace!=="string"||!isAbsolute(workspace)||remote(workspace)||!live())return status("cancelled");
 try{
   const root=await realpath(workspace),rootStat=await stat(root);
   if(!rootStat?.isDirectory()||remote(root)||!live())return status("cancelled");
   const dir=join(root,".git"),dirStat=await stat(dir);
   if(!dirStat)return live()?status("not-repository"):status("cancelled");
   if(!dirStat.isDirectory()||dirStat.isSymbolicLink()||!samePath(await realpath(dir),dir))return status("unsupported");
   const path=join(dir,"HEAD"),head=await stat(path);
   if(!head?.isFile()||head.isSymbolicLink()||head.nlink!==1||head.size<1||head.size>512||
      !samePath(await realpath(path),path))return status("unavailable");
   if(!live())return status("cancelled");
   const file=await open(path,"r");
   let text;
   try{
     if(!unchanged(head,await file.stat())||!samePath(await realpath(path),path))return status("unavailable");
     const buffer=Buffer.alloc(head.size);
     const {bytesRead}=await file.read(buffer,0,buffer.length,0);
     if(bytesRead!==buffer.length||!unchanged(head,await file.stat())||
        !identity(rootStat,await stat(root))||!identity(dirStat,await stat(dir))||!unchanged(head,await stat(path)))return status("unavailable");
     text=new TextDecoder("utf-8",{fatal:true}).decode(buffer).replace(/\r?\n$/,"");
   }finally{await file.close();}
   if(!live())return status("cancelled");
   const ref=/^ref: refs\/heads\/(.+)$/.exec(text);
   if(ref){
     return {...status("ok"),mode:"branch",...(branchName(ref[1])?{branch:ref[1]}:{branchWithheld:true})};
   }
   if(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(text))return {...status("ok"),mode:"detached"};
   return status("unavailable");
 }catch{return live()?status("unavailable"):status("cancelled");}
}