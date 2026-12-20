import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {lstat,open,opendir,realpath} from "node:fs/promises";
import {isAbsolute,join,relative,sep} from "node:path";

const bounded=(minimum,maximum)=>({type:"integer",minimum,maximum});
const schema=(properties={},required=[])=>({type:"object",properties,required,additionalProperties:false});
const action=(name,description,inputSchema)=>({name,description,inputSchema,annotations:{
  readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false
}});
const pathType={type:"string",minLength:1,maxLength:240};
export const maintenanceTools=[
  action("project_scripts","List only script names and known test/build markers from the opened project's root. Does not read command strings into the result or execute anything.",schema()),
  action("test_inventory","List test source paths under an optional relative folder. Supports filename-style text filter, offset and page size; never reads test contents.",schema({
    folder:pathType,filter:{type:"string",maxLength:60},offset:bounded(0,3200),limit:bounded(1,80)
  })),
  action("find_project_paths","Find filenames by literal case-insensitive substring in the opened project, optionally under a relative folder. Supports pagination and does not read file contents.",schema({
    folder:pathType,filter:{type:"string",minLength:1,maxLength:60},offset:bounded(0,3200),limit:bounded(1,80)
  },["filter"])),
  action("text_file_metrics","Measure line count, line endings and file size for a local UTF-8 text file up to 256 KiB. No file contents are returned.",schema({path:pathType},["path"])),
  action("check_json_file","Validate strict JSON in a local UTF-8 file up to 256 KiB. Returns validity and top-level type only, never values, raw errors or file content.",schema({path:pathType},["path"])),
  action("inspect_text_hygiene","Locate conflict markers and trailing whitespace in a local UTF-8 file up to 256 KiB. Returns line numbers and counts only.",schema({path:pathType},["path"])),
  action("compare_files","Compare two regular text files (up to 256 KiB each) within this workspace. Reports equality and byte sizes, never file contents.",schema({left:pathType,right:pathType},["left","right"]))
];

const error=(message)=>Error(message);
const safeObject=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const own=(o,k)=>Object.hasOwn(o,k);
const forbidden=/^(?:node_modules|vendor|dist|build|out|target|coverage|cache|tmp|temp|venv|__pycache__|artifacts|secrets?|credentials?|private|certs?|keys?|generated)$/i;
const hidden=/^\.|(?:^|[-_.])(?:credentials?|secrets?|tokens?|private[-_.]?key|passwords?)(?:[-_.]|$)|(?:\.(?:env(?:\..*)?|pem|key|pfx|p12|crt|kdbx|keystore|jks|sqlite(?:3)?|db))$/i;
const winReserved=/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i;
const permittedSegment=part=>!!part&&part.length<=150&&!/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(part)&&!/[. ]$/.test(part)&&!winReserved.test(part)&&!hidden.test(part)&&!forbidden.test(part);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const canonicalEqual=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const inside=(root,candidate)=>{const rest=relative(root,candidate);return rest===""||!isAbsolute(rest)&&rest!==".."&&!rest.startsWith(".."+sep);};
function segments(value){
  if(typeof value!=="string"||!value||value.length>240)return null;
  const parts=value.split("/");
  return parts.length<=20&&parts.every(permittedSegment)?parts:null;
}
async function locate(root,parts,{directory=false}={}){
  let path=root;
  for(const [index,part] of parts.entries()){
    if(!permittedSegment(part))throw error("Path unavailable for this workspace tool.");
    path=join(path,part);
    const stat=await lstat(path).catch(()=>null);
    const dir=directory||index<parts.length-1;
    const canonical=stat&&!stat.isSymbolicLink()&&(dir?stat.isDirectory():stat.isFile()&&stat.nlink===1)
       ?await realpath(path).catch(()=>null):null;
    if(!canonical||!inside(root,canonical)||!canonicalEqual(canonical,path))throw error("Path unavailable for this workspace tool.");
  }
  return path;
}
async function safeText(root,parts,max){
  const path=await locate(root,parts),before=await lstat(path);
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
  if(!before.isFile()||before.nlink!==1||before.size>max)throw error("Path unavailable or the file exceeds this tool's read size.");
  let fd;
  try{
    fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
    const actual=await fd.stat();
    if(!actual.isFile()||actual.nlink!==1||!same(actual,before)||!canonicalEqual(await locate(root,parts),path))
      throw error("The file changed while preparing the read.");
    const bytes=Buffer.alloc(actual.size);
    let at=0;
    while(at<bytes.length){
      const {bytesRead}=await fd.read(bytes,at,bytes.length-at,at);
      if(!bytesRead)break;
      at+=bytesRead;
    }
    const after=await fd.stat();
    if(at!==actual.size||!same(after,actual)||after.nlink!==1||
       !canonicalEqual(await locate(root,parts),path)||!same(await lstat(path),after))
      throw error("The file changed during the read.");
    if(bytes.includes(0))throw error("Only UTF-8 text files are supported.");
    let text;
    try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw error("Only UTF-8 text files are supported.");}
    return {bytes,text};
  }finally{await fd?.close();}
}

const rootMarkers=["Cargo.toml","CMakeLists.txt","Dockerfile","Gemfile","Makefile","angular.json","build.gradle","bun.lock","composer.json","deno.json","go.mod","jest.config.js","package-lock.json","package.json","playwright.config.ts","pnpm-lock.yaml","pom.xml","pyproject.toml","pytest.ini","requirements.txt","tsconfig.json","vite.config.ts","vitest.config.ts","yarn.lock"];
const manifests=[
  ["package.json","npm",value=>value?.scripts],
  ["deno.json","deno",value=>value?.tasks],
  ["composer.json","composer",value=>value?.scripts]
];
const validScript=value=>/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,47}$/.test(value)&&!hidden.test(value);
const priority=x=>/^(?:test|check|lint|verify|build|typecheck|dev|start)(?:$|[:_-])/i.test(x)?0:1;
async function projectScripts(root){
  const found=await Promise.all(rootMarkers.map(async name=>await locate(root,[name]).then(()=>name,()=>null)));
  const markers=found.filter(Boolean);
  const scriptGroups=await Promise.all(manifests.filter(([name])=>markers.includes(name)).map(async ([name,tool,pick])=>{
    try{
      const data=await safeText(root,[name],256*1024);
      const scripts=pick(JSON.parse(data.text)),valid=safeObject(scripts)?Object.keys(scripts).filter(validScript):[];
      const names=valid.sort((a,b)=>priority(a)-priority(b)||compare(a,b));
      return {manifest:name,tool,names:names.slice(0,36),partial:names.length>36};
    }catch{return {manifest:name,tool,names:[],unavailable:true};}
  }));
  const common=[
    ["Cargo.toml","cargo"],["CMakeLists.txt","cmake"],["Makefile","make"],["pyproject.toml","python"],["pytest.ini","pytest"],
    ["go.mod","go"],["requirements.txt","python"],["pom.xml","maven"],["build.gradle","gradle"],["playwright.config.ts","playwright"],
    ["vitest.config.ts","vitest"],["jest.config.js","jest"],["Gemfile","bundler"],["bun.lock","bun"],["pnpm-lock.yaml","pnpm"],["yarn.lock","yarn"]
  ];
  return {markers,tools:[...new Set([...scriptGroups.map(group=>group.tool),...common.filter(([name])=>markers.includes(name)).map(([,tool])=>tool)])],scriptGroups};
}

const testExt=/\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|cpp|cc|c|h|rb|php|swift|dart|scala|sh)$/i;
const testFile=/(?:[._-](?:spec|tests?))\.|^(?:test_|test(?=[A-Z]))/;
const testDir=/^(?:tests?|__tests__|specs?|__test__|e2e)$/i;
async function inventory(root,folder,filter,offset,limit,testsOnly){
  const base=await locate(root,folder,{directory:true});
  if(!base)throw error("Folder unavailable.");
  const queue=[folder],files=[];
  let visited=0,partial=false;
  while(queue.length&&visited<3200){
    const dir=queue.shift(),path=await locate(root,dir,{directory:true}).catch(()=>null);
    if(!path)continue;
    const stream=await opendir(path).catch(()=>null);
    if(!stream)continue;
    const children=[];
    for await(const entry of stream){
      if(++visited>3200){partial=true;break;}
      if(!permittedSegment(entry.name)||entry.isSymbolicLink())continue;
      if(join(...dir,entry.name).length>240)continue;
      children.push(entry);
    }
    if(!canonicalEqual(await locate(root,dir,{directory:true}).catch(()=>""),path))continue;
    for(const entry of children.sort((a,b)=>compare(a.name,b.name))){
      const next=[...dir,entry.name];
      if(entry.isDirectory()&&next.length<=15){if(queue.length<400)queue.push(next);else partial=true;}
      if(!entry.isFile()||testsOnly&&(!testExt.test(entry.name)||!testFile.test(entry.name)&&!dir.some(name=>testDir.test(name))))continue;
      // Selection and returned display names are limited to public-looking regular local files.
      const display=next.join("/");
      if(filter&&!display.normalize("NFKC").toLowerCase().includes(filter))continue;
      if(await locate(root,next).catch(()=>null))files.push(display);
    }
  }
  if(queue.length)partial=true;
  files.sort(compare);
  return {files:files.slice(offset,offset+limit),matched:files.length,partial,nextOffset:offset+limit<files.length?offset+limit:null};
}

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
export async function workspaceMaintenance(workspace,name,args={}){
  if(!safeObject(args))throw error("Invalid workspace maintenance arguments.");
  const root=await realpath(workspace);
  if(name==="project_scripts"&&!Object.keys(args).length)return JSON.stringify(await projectScripts(root));
  if(name==="compare_files"&&Object.keys(args).length===2&&own(args,"left")&&own(args,"right")){
    const left=segments(args.left),right=segments(args.right);
    if(!left||!right)throw error("Supply two regular relative paths inside this workspace.");
    const [a,b]=await Promise.all([safeText(root,left,256*1024),safeText(root,right,256*1024)]);
    return JSON.stringify({equal:a.bytes.equals(b.bytes),left:{bytes:a.bytes.length,sha256:sha(a.bytes)},right:{bytes:b.bytes.length,sha256:sha(b.bytes)}});
  }
  if(["check_json_file","inspect_text_hygiene"].includes(name)&&Object.keys(args).length===1&&own(args,"path")){
    const parts=segments(args.path);
    if(!parts)throw error("Supply a regular relative path inside this workspace.");
    const {text}=await safeText(root,parts,256*1024);
    if(name==="check_json_file"){
      try{const value=JSON.parse(text);return JSON.stringify({valid:true,rootType:value===null?"null":Array.isArray(value)?"array":typeof value});}
      catch{return JSON.stringify({valid:false,reason:"invalid_json"});}
    }
    const markers=[],trailing=[];let markerCount=0,trailingCount=0;
    for(const [index,line] of text.split(/\r\n|\n|\r/).entries()){
      if(/^(?:<{7,}|>{7,}|\|{7,})(?:[ \t]|$)|^={7,}[ \t]*$/.test(line)){
        markerCount++;if(markers.length<24)markers.push(index+1);
      }
      if(/[ \t]+$/.test(line)){
        trailingCount++;if(trailing.length<24)trailing.push(index+1);
      }
    }
    return JSON.stringify({possibleConflictMarkers:{count:markerCount,lines:markers},trailingWhitespace:{count:trailingCount,lines:trailing}});
  }
  if(name==="text_file_metrics"&&Object.keys(args).length===1&&own(args,"path")){
    const parts=segments(args.path);
    if(!parts)throw error("Supply a regular relative path inside this workspace.");
    const {bytes,text}=await safeText(root,parts,256*1024);
    let lf=0,crlf=0,cr=0;
    for(const entry of text.matchAll(/\r\n|\n|\r/g)){
      if(entry[0]==="\r\n")crlf++;
      else if(entry[0]==="\r")cr++;
      else lf++;
    }
    const endsWithLineBreak=/[\r\n]$/.test(text);
    return JSON.stringify({bytes:bytes.length,lines:lf+crlf+cr+(text.length&&!endsWithLineBreak?1:0),lineBreaks:{lf,crlf,cr},endsWithLineBreak});
  }
  if((name==="test_inventory"||name==="find_project_paths")&&Object.keys(args).every(k=>["folder","filter","offset","limit"].includes(k))){
    const folder=own(args,"folder")?segments(args.folder):[], filter=own(args,"filter")?args.filter:"", offset=own(args,"offset")?args.offset:0,limit=own(args,"limit")?args.limit:24;
    if(!folder||typeof filter!=="string"||filter.length>60||/[\r\n\x00]/.test(filter)||!Number.isSafeInteger(offset)||offset<0||offset>3200||
       !Number.isSafeInteger(limit)||limit<1||limit>80)throw error("Invalid test inventory arguments.");
    const needle=filter.normalize("NFKC").trim().toLowerCase(),testsOnly=name==="test_inventory";
    if(!testsOnly&&!needle)throw error("Provide text to search project paths.");
    return JSON.stringify(await inventory(root,folder,needle,offset,limit,testsOnly));
  }
  throw error("Unknown workspace maintenance tool or invalid arguments.");
}

