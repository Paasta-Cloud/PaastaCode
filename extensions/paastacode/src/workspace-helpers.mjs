import {developmentInventoryTool,inspectDevelopmentEnvironment} from "./dev-environment-inventory.mjs";
import {execFile} from "node:child_process";
import {constants} from "node:fs";
import {lstat,open,opendir,realpath} from "node:fs/promises";
import {delimiter,isAbsolute,join,relative,resolve,sep} from "node:path";
import {promisify} from "node:util";
import {workspaceInspectTools,workspaceInspect} from "./workspace-inspect.mjs";
import {maintenanceTools,workspaceMaintenance} from "./workspace-maintenance.mjs";

export const workspaceHelperName="paasta_workspace";

const schema={type:"object",properties:{},additionalProperties:false};
const overviewTools=[
  {name:"code_map",description:"Source counts or matching files, tests and definitions for up to 4 comma-separated names in one scan. Partial, no bodies.",inputSchema:{...schema,properties:{query:{type:"string",maxLength:64}}},annotations:{readOnlyHint:true,openWorldHint:false}},
  {name:"project_brief",description:"Inspect a project: stack markers, top-level folders and available npm script names. Read-only; use instead of inventing a discovery script.",inputSchema:schema,annotations:{readOnlyHint:true,openWorldHint:false}},
  {name:"git_changes",description:"Summarize local Git changes and list a few changed paths, without patches or network. Read-only; use before reviewing code changes.",inputSchema:schema,annotations:{readOnlyHint:true,openWorldHint:false}},
];
const safeTools=[...overviewTools,...workspaceInspectTools,...maintenanceTools,developmentInventoryTool];
const safeNames=new Set(safeTools.map(tool=>tool.name));
export const workspaceBatchParallelism=4;
const batchTool=names=>({name:"workspace_batch",description:"Run independent read-only local workspace operations in parallel; returns ordered results and individual errors. No writes or network.",inputSchema:{...schema,required:["operations"],properties:{
  operations:{type:"array",minItems:1,maxItems:12,items:{...schema,required:["tool"],properties:{
    tool:{type:"string",enum:names},args:{type:"object"},id:{type:"string",minLength:1,maxLength:32,pattern:"^[a-zA-Z0-9_-]+$"}
  }}}
}},annotations:{readOnlyHint:true,openWorldHint:false}});
export const helperTools=[...safeTools,batchTool([...safeNames])];
export const workspaceHelperGrants=Object.fromEntries(helperTools.map(tool=>[workspaceHelperName+"_"+tool.name,"allow"]));
const workerReadTools=safeTools.filter(tool=>tool.name!=="git_changes");
export const workspaceWorkerTools=[...workerReadTools,batchTool(workerReadTools.map(tool=>tool.name))];
export const workspaceWorkerGrants=Object.fromEntries(workspaceWorkerTools.map(tool=>[workspaceHelperName+"_"+tool.name,"allow"]));
const clean=s=>s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,"?").slice(0,90);
const hidden=s=>s.split(/[\\/]/).some(p=>/^\.|^(?:node_modules|vendor|dist|build|coverage|secrets?|credentials)$/i.test(p)||/\.(?:env|pem|key|p12|pfx|kdbx)$/i.test(p));
const comparePath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const inside=(root,candidate)=>{const rel=relative(root,candidate);return rel===""||!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep);};
async function exists(root,name){
  try{const item=await lstat(join(root,name));return !item.isSymbolicLink()&&(item.isDirectory()||item.isFile());}catch{return false;}
}
async function npmScripts(root){
  const filename=join(root,"package.json");
  let handle;
  try{
    if(!(await lstat(filename)).isFile()||!comparePath(await realpath(filename),filename))return [];
    handle=await open(filename,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size>65536)return [];
    const data=Buffer.alloc(stat.size);
    const {bytesRead}=await handle.read(data);
    if(bytesRead!==data.length||!comparePath(await realpath(filename),filename))return [];
    const scripts=JSON.parse(data.toString("utf8").replace(/^\uFEFF/,"")).scripts;
    if(!scripts||Array.isArray(scripts)||typeof scripts!=="object")return [];
    return Object.keys(scripts).filter(x=>/^[a-zA-Z0-9][\w:.-]{0,47}$/.test(x)).sort((a,b)=>{
      const priority=x=>/^(test|lint|check|typecheck|build|dev|start)(:|$)/.test(x)?0:1;
      return priority(a)-priority(b)||a.localeCompare(b);
    }).slice(0,12);
  }catch{return [];}finally{await handle?.close();}
}
const markers=["package.json","pnpm-lock.yaml","yarn.lock","package-lock.json","bun.lock","pyproject.toml","requirements.txt","Cargo.toml","go.mod","composer.json","Gemfile","pom.xml","Makefile","Dockerfile","README.md"];
async function brief(root){
  const dirs=[];let scanned=0;
  for await(const entry of await opendir(root)){
    if(entry.isDirectory()&&!hidden(entry.name))dirs.push(clean(entry.name));
    if(++scanned>=256)break;
  }
  const found=(await Promise.all(markers.map(async name=>await exists(root,name)?name:null))).filter(Boolean);
  return {markers:found,folders:dirs.sort().slice(0,10),npmScripts:found.includes("package.json")?await npmScripts(root):[]};
}
const exec=promisify(execFile);
async function gitPath(root){
  for(const entry of (process.env.PATH||"").split(delimiter)){
    const dir=entry.trim().replace(/^"(.*)"$/,"$1");
    if(!isAbsolute(dir)||inside(root,resolve(dir)))continue;
    try{
      const path=await realpath(join(dir,process.platform==="win32"?"git.exe":"git"));
      if(!inside(root,path)&&(await lstat(path)).isFile())return path;
    }catch{}
  }
}
async function gitChanges(root){
  const git=await gitPath(root);
  if(!git)return {available:false,reason:"Git binary not available."};
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k))),
    GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:process.platform==="win32"?"NUL":"/dev/null",GIT_TERMINAL_PROMPT:"0",GIT_OPTIONAL_LOCKS:"0"};
  const run=async args=>(await exec(git,["-c","core.fsmonitor=false","-c","core.untrackedCache=false",...args],
    {cwd:root,env,timeout:5000,maxBuffer:160000,windowsHide:true})).stdout;
  try{
    const top=await realpath((await run(["rev-parse","--show-toplevel"])).trim());
    if(!comparePath(root,top))return {available:false,reason:"Open the root of the Git repository."};
  }catch{return {available:false,reason:"No Git repository at the workspace root."};}
  try{
    const list=(await run(["status","--porcelain=v1","-z","--untracked-files=normal","--ignore-submodules=all"])).split("\0");
    const counts={staged:0,unstaged:0,untracked:0,conflicts:0},paths=[];
    let omitted=0;
    for(let i=0;i<list.length;i++){
      const record=list[i];
      if(record.length<4)continue;
      const xy=record.slice(0,2),path=record.slice(3);
      if(/[RC]/.test(xy))i++;
      if(xy==="??")counts.untracked++;
      else if(/U|AA|DD/.test(xy))counts.conflicts++;
      else{if(xy[0]!==" ")counts.staged++;if(xy[1]!==" ")counts.unstaged++;}
      if(/^[ MARCDU?]{2}$/.test(xy)&&!hidden(path)&&paths.length<8)paths.push(xy+" "+clean(path));
      else omitted++;
    }
    return {...counts,paths,omitted};
  }catch{return {available:false,reason:"Git status exceeded limits or could not be read."};}
}
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&[null,Object.prototype].includes(Object.getPrototypeOf(x));
function batchOperations(args,inspectorOnly){
  if(!plain(args)||Object.keys(args).length!==1||!Array.isArray(args.operations)||!args.operations.length||args.operations.length>12)
    throw Error("Provide one to twelve independent read-only operations.");
  const ids=new Set();
  return args.operations.map((entry,index)=>{
    const id=entry?.id??String(index+1);
    if(!plain(entry)||!safeNames.has(entry.tool)||inspectorOnly&&entry.tool==="git_changes"||!Object.keys(entry).every(key=>["tool","args","id"].includes(key))||
       (entry.args!==undefined&&!plain(entry.args))||typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,32}$/.test(id)||ids.has(id))
      throw Error("Invalid or duplicate batch item.");
    ids.add(id);return {id,name:entry.tool,args:entry.args??{}};
  });
}
// OpenCode 2.6.6 (#65524/#72657) retains the start and end of long tool
// results. Adapt that behavior to our already-sanitized read-only batch output.
// Count JSON-escaped bytes, not UTF-16 code units, to avoid exceeding the wire cap.
function middlePreview(text){
  const points=Array.from(text),budget=1700;
  let left=0,right=points.length,bytes=0;
  const size=char=>Buffer.byteLength(JSON.stringify(char))-2;
  for(;left<right;left++){const next=size(points[left]);if(bytes+next>budget)break;bytes+=next;}
  bytes=0;
  while(right>left){const next=size(points[right-1]);if(bytes+next>budget)break;bytes+=next;right--;}
  const head=points.slice(0,left).join(""),tail=points.slice(right).join("");
  return {head,tail,omittedBytes:Buffer.byteLength(text)-Buffer.byteLength(head)-Buffer.byteLength(tail)};
}
async function runBatch(workspace,args,{schedule,inspectorOnly}){
  const operations=batchOperations(args,inspectorOnly),results=new Array(operations.length);
  let reader=0,active=0,peak=0;
  async function lane(){
    for(;;){
      const index=reader++;if(index>=operations.length)return;
      const {id,name,args}=operations[index];
      const visit=async()=>{
        active++;peak=Math.max(peak,active);
        try{
          const text=await workspaceHelper(workspace,name,args,{inspectorOnly});
          if(typeof text!=="string")throw TypeError("Invalid workspace result");
          const result=JSON.parse(text),items=Array.isArray(result?.results)?result.results:[];
          const ok=!(result?.error||result?.available===false||items.length&&items.every(item=>item?.error));
          const row={id,tool:name,ok,...(ok&&items.some(item=>item?.error)?{partial:true}:{})};
          if(Buffer.byteLength(text)>4600)return {...row,limited:true,preview:middlePreview(text),message:"Middle omitted. Re-read only the missing range if needed."};
          return {...row,result};
        }catch{return {id,tool:name,ok:false,message:"Workspace operation unavailable or arguments invalid."};}
        finally{active--;}
      };
      try{results[index]=schedule?await schedule(visit):await visit();}
      catch{results[index]={id,tool:name,ok:false,busy:true,message:"Workspace queue busy. No operation was run for this item."};}
    }
  }
  await Promise.all(Array.from({length:Math.min(operations.length,workspaceBatchParallelism)},lane));
  // Reserve the envelope and room for every minimal ordered row.
  let remaining=32000-512-results.length*256;
  for(let i=0;i<results.length;i++){
    const row=results[i],size=Buffer.byteLength(JSON.stringify(row));
    if(size>remaining&&(Object.hasOwn(row,"result")||Object.hasOwn(row,"preview")))
      results[i]={id:row.id,tool:row.tool,ok:row.ok,limited:true,message:"Combined output is full; run this operation alone for its result."};
    else remaining=Math.max(0,remaining-size);
  }
  return JSON.stringify({operations:operations.length,peakParallel:peak,results});
}
export async function workspaceHelper(workspace,name,args={},options={}){
  if(name===developmentInventoryTool.name)return inspectDevelopmentEnvironment(workspace,args);
  if(name==="workspace_batch")return runBatch(workspace,args,options);
  if(options.inspectorOnly&&name==="git_changes")throw Error("Unavailable in worker isolation.");
  if(workspaceInspectTools.some(tool=>tool.name===name))return workspaceInspect(workspace,name,args);
  if(maintenanceTools.some(tool=>tool.name===name))return workspaceMaintenance(workspace,name,args);
  if(name==="code_map"&&args&&typeof args==="object"&&!Array.isArray(args)&&Object.keys(args).every(k=>k==="query")&&
    (args.query===undefined||typeof args.query==="string"&&args.query.length<=64))return JSON.stringify(await projectIndex(workspace,args.query?.trim()));
  if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length||
    !overviewTools.some(t=>t.name===name))throw Error("Unknown tool or invalid arguments.");
  const root=await realpath(workspace);
  const out=await (name==="project_brief"?brief(root):gitChanges(root));
  return JSON.stringify(out);
}

const source=/\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|cpp|h|rb|php|vue|svelte|swift|dart|css|scss|html|sql|sh)$/i;
const isTest=/\/(?:__tests__|tests?|spec)\/|[._-](?:spec|test)\.|\/test_/i;

// Bound both scanning and output. Estimates only use counts and extensions.
export async function projectIndex(workspace,query=""){
  const root=await realpath(workspace);
  const queue=[""],files=[],languages=new Map();
  let tests=0,bytes=0,visited=0,skipped=false;
  while(queue.length&&visited<6000){
    const folder=queue.shift(),dir=join(root,folder);
    if(!comparePath(await realpath(dir).catch(()=>""),dir))continue;
    const entries=await opendir(dir).catch(()=>null);
    if(!entries)continue;
    for await(const entry of entries){
      if(++visited>=6000)break;
      const path=folder?folder+"/"+entry.name:entry.name;
      if(hidden(path)||entry.isSymbolicLink()||/[\\\x00-\x1f]/.test(entry.name))continue;
      if(entry.isDirectory()&&!/^(?:target|out|venv|cache|generated|artifacts)$/i.test(entry.name)){
        if(queue.length<512)queue.push(path);else skipped=true;
        continue;
      }
      if(!entry.isFile()||!source.test(path)||/\.(?:min|bundle|generated)\./i.test(path))continue;
      const stat=await lstat(join(root,path)).catch(()=>null);
      if(!stat?.isFile()||stat.nlink>1)continue;
      files.push(path);bytes+=stat.size;
      if(isTest.test("/"+path))tests++;
      const ext=path.split(".").pop().toLowerCase();
      languages.set(ext,1+(languages.get(ext)||0));
    }
  }
  const summary={files:files.length,tests,kib:Math.ceil(bytes/1024),types:Object.fromEntries([...languages].sort((a,b)=>b[1]-a[1]).slice(0,7)),partial:skipped||visited>=6000};
  if(!query)return summary;
  const terms=query.toLowerCase().split(",").map(t=>t.trim()).filter(Boolean);
  if(!terms.length||terms.length>4)throw Error("Supply one to four names.");
  const matches=value=>terms.some(term=>value.includes(term));
  const rank=p=>matches(p.toLowerCase())?0:1;
  files.sort((a,b)=>rank(a)-rank(b)||a.length-b.length);
  const paths=files.filter(p=>!rank(p)).slice(0,8).map(clean),definitions=[];
  let scanned=0;
  for(const path of files.slice(0,180)){
    if(definitions.length>=10)break;
    const file=join(root,path);
    if(!comparePath(await realpath(file).catch(()=>""),file))continue;
    const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)).catch(()=>null);
    if(!handle)continue;
    try{
      const meta=await handle.stat();
      if(!meta.isFile()||meta.nlink>1||meta.size>128000)continue;
      const buffer=Buffer.alloc(meta.size);
      await handle.read(buffer);scanned++;
      const lines=buffer.toString("utf8").split("\n");
      for(const [index,line] of lines.entries()){
        const match=/^\s*(?:(?:pub|public|private|export|default|async|static|abstract)\s+)*(?:class|function|const|let|var|interface|type|def|func|fn|struct|enum|trait|module)\s+([\w$]+)/.exec(line);
        if(match&&matches(match[1].toLowerCase()))definitions.push([clean(path),index+1,match[1].slice(0,60)]);
        if(definitions.length>=10)break;
      }
    }finally{await handle.close();}
  }
  return {paths,definitions,scanned,partial:summary.partial||scanned<files.length||definitions.length>=10};
}
