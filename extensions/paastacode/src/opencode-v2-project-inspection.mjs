// Explicit workspace inspections: names and targets come only from the current user turn.
import {workspaceInspect} from "./workspace-inspect.mjs";
import {workspaceScopeCandidates} from "./workspace-read-request.mjs";
const pathPattern=/^[\p{L}\p{N}_][\p{L}\p{N}_.\/-]{0,179}$/u;
const verified=new WeakSet();
const actionNames=[
  ["imports","source_imports"],["outline","source_outline"],["metadata","file_overview"],
  ["dependencies","dependency_inventory"],["build log","diagnose_build_log"],
  ["واردات","source_imports"],["ساختار","source_outline"],["مشخصات","file_overview"],
  ["وابستگی","dependency_inventory"],["لاگ بیلد","diagnose_build_log"],
];
const aliases=new Map(actionNames);
const pathsOf=(value,max=4)=>{
 const result=value.split(/\s*[,،;؛]\s*/).map(s=>s.trim().replace(/^\x60([^\x60]+)\x60$/u,"$1"));
 if(result.length>max||result.some(path=>!pathPattern.test(path)||path.split("/").some(part=>!part||part.startsWith(".")||part.endsWith("."))))return null;
 return new Set(result.map(p=>p.toLowerCase())).size===result.length?result:null;
};
const freeze=(action,args)=>{
 if(args.ranges)for(const range of args.ranges)Object.freeze(range);
 if(args.paths)Object.freeze(args.paths);
 if(args.ranges)Object.freeze(args.ranges);
 const value=Object.freeze({action,args:Object.freeze(args)});verified.add(value);return value;
};
const latinDigits=value=>value.replace(/[۰-۹٠-٩]/gu,d=>String(d.charCodeAt(0)-(d>="۰"?0x6f0:0x660)));

export function requestedV2ProjectInspection(input){
 if(typeof input!=="string"||input.length>800||/[\r\n\x00-\x1f\u007f\u202a-\u202e\u2066-\u2069]/u.test(input))return null;
 for(const text of workspaceScopeCandidates(input.trim())){
  const scope=parseInspectionScope(text);
  if(scope)return scope;
 }
 return null;
}
function parseInspectionScope(text){
 const reads=/^(?:read ranges?|read|خواندن بازه‌ها|بخون)\s*:?\s+(.+)$/iu.exec(text);
 if(reads){
  const parts=reads[1].split(/\s*[,،;؛]\s*/);
  if(parts.length<2||parts.length>4)return null;
  let total=0;const ranges=[];
  for(const entry of parts){
   const match=/^\x60?([^\x60:]+):([0-9۰-۹٠-٩]{1,7})(?:-([0-9۰-۹٠-٩]{1,7}))?\x60?$/u.exec(entry.trim());
   if(!match||match[0].startsWith("\x60")!==match[0].endsWith("\x60")||!pathsOf(match[1],1))return null;
   const start=Number(latinDigits(match[2])),end=match[3]?Number(latinDigits(match[3])):start;
   if(start<1||end<start||end-start>15||(total+=end-start+1)>32)return null;
   ranges.push({path:match[1],start,end});
  }
  if(new Set(ranges.map(x=>x.path.toLowerCase())).size!==ranges.length)return null;
  return freeze("read_ranges",{ranges});
 }
 const search=/^(?:find|search|جستجو|جست‌وجو)\s+"([^"]{1,80})"\s+(?:in|در)\s+(.+)$/iu.exec(text);
 if(search){
  const paths=pathsOf(search[2]);if(!paths||!search[1].trim())return null;
  return freeze("find_text",{paths,query:search[1],limit:6,caseSensitive:true});
 }
 const inspect=/^(?:inspect\s+)?([^:：]{1,24})\s*[:：]\s*(.+)$/iu.exec(text);
 if(inspect){
  const action=aliases.get(inspect[1].toLowerCase().trim()),paths=pathsOf(inspect[2]);if(!action||!paths)return null;
  return freeze(action,{paths,...(action==="file_overview"?{}:{limit:8})});
 }
 return null;
}

function sanitize(action,approvedPath,row){
 if(!row||typeof row!=="object")return {path:approvedPath,error:"unavailable"};
 if(row.error)return {path:approvedPath,error:typeof row.error==="string"&&/^[a-z-]{1,35}$/u.test(row.error)?row.error:"unavailable"};
 if(typeof row.path!=="string")return {path:approvedPath,error:"unavailable"};
 const out={path:approvedPath};
 if(action==="read_ranges"){
  out.lines=[];let remaining=1900;
  for(const entry of (row.lines??[]).slice(0,16)){
   const text=entry.text;
   if(typeof text!=="string")continue;
   if(Buffer.byteLength(text)>remaining){out.truncated=true;break;}
   out.lines.push({line:entry.line,text});remaining-=Buffer.byteLength(text);
  }
  out.truncated=!!out.truncated||row.nextStart!==null;return out;
 }
 if(action==="find_text"){
  out.matches=(row.matches??[]).map(({line})=>({line}));out.truncated=row.nextStart!==null;return out;
 }
 if(action==="file_overview")return {...out,bytes:row.bytes,lines:row.lines};
 return {...row,path:approvedPath};
}

export async function inspectV2Project(workspace,request){
 if(!verified.has(request))return {error:"unapproved_inspection"};
 let raw;try{raw=JSON.parse(await workspaceInspect(workspace,request.action,request.args));}catch{return {error:"inspection_unavailable"};}
 if(!Array.isArray(raw?.results))return {error:"inspection_unavailable"};
 const paths=request.args.paths??request.args.ranges.map(range=>range.path);
 const out={operation:request.action,results:paths.map((path,index)=>sanitize(request.action,path,raw.results[index]))};
 return Buffer.byteLength(JSON.stringify(out))<=14*1024?out:{error:"inspection_result_too_large"};
}
