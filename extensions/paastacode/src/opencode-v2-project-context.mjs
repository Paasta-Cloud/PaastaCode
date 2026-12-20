// An explicit per-turn use of the already owner- and workspace-scoped notes.
import {lstat,realpath} from "node:fs/promises";
import {resolve} from "node:path";
const prefix=/^\s*\/project-context(?:\s+([\s\S]*))?$/iu;
const obviousSecret=/(?:-----BEGIN [^\r\n]{0,40}PRIVATE KEY-----|\b(?:paasta(?:_ai)?_[a-z0-9_-]{20,}|gh[pousr]_[a-z0-9]{24,}|github_pat_[a-z0-9_]{24,}|sk-(?:proj-)?[a-z0-9_-]{24,}|xox[baprs]-[a-z0-9-]{18,}|AKIA[A-Z0-9]{16})\b|\b(?:authorization\s*:\s*bearer\s+\S{8,}|(?:api[_ -]?key|password|access[_ -]?token|client[_ -]?secret)\s*[:=]\s*["']?[^<\s"']{8,}))/iu;
const invalid=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const bound=value=>process.platform==="win32"?resolve(value).toLowerCase():resolve(value);
export const requestedV2ProjectContext=text=>typeof text==="string"&&prefix.test(text);
export async function v2ProjectContext(notes,{live=()=>false}={}){
 if(!live()||!notes?.path||!notes.directory||typeof notes.read!=="function")return {code:"project-context-unavailable"};
 const verified=async()=>{
  try{
   const item=await lstat(notes.path,{bigint:true});
   const correct=bound(await realpath(notes.path))===bound(notes.path)&&bound(await realpath(notes.directory))===bound(notes.directory);
   return live()&&correct&&!item.isSymbolicLink()&&item.isFile()&&item.nlink===1n?item:null;
  }catch{return null;}
 };
 const first=await verified();if(!first)return {code:"project-context-unavailable"};
 const content=await notes.read().then(r=>r.content,()=>null);
 const last=await verified();
 if(!last||first.dev!==last.dev||first.ino!==last.ino||first.size!==last.size||first.mtimeNs!==last.mtimeNs||first.ctimeNs!==last.ctimeNs||typeof content!=="string")
  return {code:"project-context-unavailable"};
 if(!content.trim())return {code:"project-context-empty"};
 if(invalid.test(content)||obviousSecret.test(content))return {code:"project-context-sensitive"};
 if(Buffer.byteLength(content)>6000)return {code:"project-context-too-large"};
 return {code:"project-context-ok",source:"user-selected-project-notes",notes:content};
}
