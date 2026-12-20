import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {lstat,open,opendir,realpath} from "node:fs/promises";
import {join,relative,isAbsolute,sep} from "node:path";

const FILE_LIMIT=512*1024, ROW_LIMIT=120, EXCERPT_LIMIT=4096, PARALLEL=4;
const COLLECT_LIMIT=2400, PATH_LIMIT=240, BATCH_LIMIT=8;
const object=props=>({type:"object",properties:props,additionalProperties:false});
const filename={type:"string",minLength:1,maxLength:PATH_LIMIT};
const integer=(min,max)=>({type:"integer",minimum:min,maximum:max});
const batch=items=>({type:"array",minItems:1,maxItems:BATCH_LIMIT,items});
const range={...object({path:filename,start:integer(1,1e7),end:integer(1,1e7),column:integer(1,FILE_LIMIT+1)}),required:["path","start","end"]};
const readOnly=Object.freeze({readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false});
export const workspaceInspectTools=Object.freeze([
  {name:"read_ranges",description:"Read up to eight relative UTF-8 source-file line ranges in parallel. Returns results in request order with the raw-byte file SHA-256; clipped results contain nextStart and nextColumn. Uses 1-based lines and optional UTF-16 column to continue a long line. No command execution.",inputSchema:{...object({ranges:batch(range)}),required:["ranges"]},annotations:readOnly},
  {name:"list_tree",description:"List relative project directories and recognized source files, in stable order. Hidden/generated paths and file links excluded. Use offset to read the next page, or choose a subfolder if scanLimited.",inputSchema:object({path:filename,depth:integer(1,3),offset:integer(0,COLLECT_LIMIT),limit:integer(1,100)}),annotations:readOnly},
  {name:"file_overview",description:"Get byte and line counts plus the SHA-256 of exact file bytes for up to eight UTF-8 source files without exposing contents. Can be run in Review mode.",inputSchema:{...object({paths:batch(filename)}),required:["paths"]},annotations:readOnly},
  {name:"locate_symbols",description:"Locate named JS/TS or Python declarations within up to eight chosen source files and optionally return small nearby line excerpts. Conservative lexical matching, not AST or reference search.",inputSchema:{...object({paths:batch(filename),symbols:{type:"array",minItems:1,maxItems:8,items:{type:"string",minLength:1,maxLength:80}},context:integer(0,2),start:integer(1,1e7),limit:integer(1,12)}),required:["paths","symbols"]},annotations:readOnly},
  {name:"source_imports",description:"List line numbers and module specifiers in named JS/TS or Python source files without reading imported modules. Bounded static lexical hints; does not resolve or execute imports.",inputSchema:{...object({paths:batch(filename),start:integer(1,1e7),limit:integer(1,20)}),required:["paths"]},annotations:readOnly},
  {name:"find_references",description:"Find exact identifier tokens across a page of files in an optional relative workspace folder. Returns only paths and coordinates; comments and strings may match. Supports JS/TS and Python. Bounded, lexical, no commands.",inputSchema:{...object({symbol:{type:"string",minLength:1,maxLength:80},folder:filename,depth:integer(1,3),offset:integer(0,COLLECT_LIMIT),limit:integer(1,20)}),required:["symbol"]},annotations:readOnly},
  {name:"source_outline",description:"Get concise declaration names and line numbers for selected JS/TS and Python files. Lexical hints, no bodies, no commands.",inputSchema:{...object({paths:batch(filename),start:integer(1,1e7),limit:integer(1,12)}),required:["paths"]},annotations:readOnly},
  {name:"dependency_inventory",description:"List direct dependency names and safe registry version ranges from selected package.json files, grouped by role. Does not read scripts or lockfiles, run package managers, or report raw URL/git/file dependency specs.",inputSchema:{...object({paths:batch(filename),query:{type:"string",maxLength:80},offset:integer(0,20000),limit:integer(1,32)}),required:["paths"]},annotations:readOnly},
  {name:"diagnose_build_log",description:"Classify error and warning lines in selected local build/test .log or .txt files. Groups repeated diagnostic signatures with first line and count; no raw log content, uploads or commands.",inputSchema:{...object({paths:batch(filename),start:integer(1,1e7),limit:integer(1,20)}),required:["paths"]},annotations:readOnly},
  {name:"find_text",description:"Find literal text (not regex) in up to eight named source files, in parallel. Report ordered matches and continuation lines. No command execution.",inputSchema:{...object({paths:batch(filename),query:{type:"string",minLength:1,maxLength:120},caseSensitive:{type:"boolean"},start:integer(1,1e7),limit:integer(1,12)}),required:["paths","query"]},annotations:readOnly},
]);
const safeText=new TextDecoder("utf-8",{fatal:true});
const privateKey=/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/;
const credentialShape=/(?:paasta(?:_ai)?_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{18,}|AKIA[A-Z0-9]{16}|\bBearer[ \t]+[A-Za-z0-9._~+/-]{20,}=*)/g;
const hideCredentials=text=>text.replace(credentialShape,match=>"[REDACTED]".padEnd(match.length,"*"));
const allowedText=/(?:\.(?:[cm]?[jt]sx?|pyi?|go|rs|java|kts?|cs|[ch](?:pp|xx)?|rb|php|vue|svelte|swift|dart|css|scss|less|html?|sql|mdx?|txt|toml|jsonc?|ya?ml|xml|ini|sh|ps1|bat|cmd|gradle|rst|graphql|gql|conf)|^(?:readme|license|licence|notice|makefile|cmakelists|dockerfile|gemfile|rakefile))$/i;
const blockedExact=/^(?:node_modules|bower_components|vendor|dist|build|out|coverage|target|cache|venv|virtualenv|generated|artifacts|secrets?|credentials?|private|debug|logs|certs?|keys?|id_rsa|id_ed25519|npmrc|netrc|passwd|shadow|kubeconfig|config\.local)$/i;
const sensitiveName=/(?:^|[._-])(?:secrets?|credentials?|sshkeys?|api[-_]?keys?|access[-_]?tokens?|auth[-_]?tokens?|passwords?|keyring|keystore|private[-_]?key|env|pem|p12|pfx|ppk|kdbx|key)(?:$|[._-])/i;
const dosDevice=/^(?:com[1-9¹²³]|lpt[1-9¹²³]|con|prn|aux|nul|conin\$|conout\$)(?:$|\.)/iu;
const slash=/[\\/]/;
const control=/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const json=value=>JSON.stringify(value);
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const owns=(value,key)=>Object.hasOwn(value,key);
const shape=(value,keys)=>plain(value)&&Object.keys(value).every(key=>keys.includes(key));
const whole=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const same=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const no=(reason="not-available")=>Object.assign(new Error("Workspace item cannot be inspected."),{reason});
const failsafe=error=>["not-available","blocked-path","non-text","too-large","changed","invalid-range"].includes(error?.reason)?error.reason:"not-available";

function safeSegment(name){
  return !!name&&name!==".."&&!name.startsWith(".")&&!/[. ]$/u.test(name)&&!control.test(name)&&
    !/[<>:"|?*\\/]/u.test(name)&&!dosDevice.test(name)&&!blockedExact.test(name)&&!sensitiveName.test(name);
}
function pieces(value,rootAllowed=false){
  if(rootAllowed&&value===".")return [];
  if(typeof value!=="string"||!value||value.length>PATH_LIMIT||slash.test(value[0])||isAbsolute(value))throw no("blocked-path");
  const parts=value.split(slash);
  if(parts.length>24||parts.some(part=>!safeSegment(part)))throw no("blocked-path");
  return parts;
}
function inside(root,target){
  const pos=relative(root,target);return pos!==""&&!isAbsolute(pos)&&pos!==".."&&!pos.startsWith(".."+sep);
}
async function resolveParts(root,parts,directory=false){
  if(!same(root,await realpath(root)))throw no("changed");
  let location=root,last;
  for(let i=0;i<parts.length;i++){
    location=join(location,parts[i]);
    if(!inside(root,location))throw no("blocked-path");
    last=await lstat(location);
    if(last.isSymbolicLink()||!same(location,await realpath(location)))throw no("blocked-path");
    const needsDirectory=i<parts.length-1||directory;
    if(needsDirectory?!last.isDirectory():!last.isFile()||last.nlink!==1)throw no("blocked-path");
  }
  return {location,stat:last};
}
async function loadFile(root,raw,withHash=false,allowLog=false){
  const parts=pieces(raw);
  if(!allowedText.test(parts.at(-1))&&!(allowLog&&/\.log$/i.test(parts.at(-1))))throw no("non-text");
  const {location,stat}=await resolveParts(root,parts);
  if(stat.size>FILE_LIMIT)throw no("too-large");
  let handle;
  try{
    handle=await open(location,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
    const actual=await handle.stat();
    const verified=await resolveParts(root,parts);
    if(!actual.isFile()||actual.nlink!==1||actual.dev!==stat.dev||actual.ino!==stat.ino||
      actual.dev!==verified.stat.dev||actual.ino!==verified.stat.ino||actual.size!==stat.size||actual.mtimeMs!==stat.mtimeMs||
      actual.size>FILE_LIMIT)throw no("changed");
    const buf=Buffer.alloc(actual.size);
    for(let offset=0;offset<buf.length;){
      const {bytesRead}=await handle.read(buf,offset,buf.length-offset,offset);
      if(!bytesRead)throw no("changed");
      offset+=bytesRead;
    }
    const after=await handle.stat(),beforeRelease=await resolveParts(root,parts);
    if(after.size!==actual.size||after.mtimeMs!==actual.mtimeMs||after.ctimeMs!==actual.ctimeMs||after.nlink!==1||
      after.dev!==beforeRelease.stat.dev||after.ino!==beforeRelease.stat.ino)throw no("changed");
    let text;
    try{text=safeText.decode(buf);}catch{throw no("non-text");}
    if(allowLog)text=text.replace(/\u001b\[[0-?]*[ -\/]*[@-~]/g,"");
    if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text))throw no("non-text");
    if(privateKey.test(text))throw no("blocked-path");
    const lines=text.length?hideCredentials(text).split(/\r\n|\n|\r/):[];
    if(lines.at(-1)==="")lines.pop();
    return {path:parts.join("/"),size:actual.size,lines,...(withHash?{sha256:createHash("sha256").update(buf).digest("hex")}:{})};
  }finally{await handle?.close().catch(()=>{});}
}
async function concurrent(inputs,run){
  const out=new Array(inputs.length);
  let index=0;
  await Promise.all(Array.from({length:Math.min(PARALLEL,inputs.length)},async()=>{
    for(;;){
      const slot=index++;
      if(slot>=inputs.length)return;
      try{out[slot]=await run(inputs[slot]);}catch(error){out[slot]={error:failsafe(error)};}
    }
  }));
  return out;
}
function excerpt(line,offset,byteLimit){
  let bytes=0,units=0;
  for(const char of line.slice(offset)){
    const size=Buffer.byteLength(char);if(bytes+size>byteLimit)break;
    bytes+=size;units+=char.length;
  }
  return {text:line.slice(offset,offset+units),bytes,units};
}
async function readRange(root,{path,start,end,column=1}){
  const file=await loadFile(root,path,true),out=[];
  let budget=EXCERPT_LIMIT,nextStart=null,nextColumn=null;
  for(let number=start;number<=Math.min(end,file.lines.length);number++){
    const offset=number===start?column-1:0,line=file.lines[number-1];
    if(offset>line.length||offset>0&&/[\uDC00-\uDFFF]/u.test(line[offset]??""))throw no("invalid-range");
    if(out.length>=ROW_LIMIT||budget<4){nextStart=number;nextColumn=offset+1;break;}
    const fragment=excerpt(line,offset,budget);
    out.push({line:number,column:offset+1,text:fragment.text});
    budget-=fragment.bytes+1;
    if(offset+fragment.units<line.length){nextStart=number;nextColumn=offset+fragment.units+1;break;}
  }
  return {path:file.path,totalLines:file.lines.length,sha256:file.sha256,lines:out,nextStart,nextColumn};
}
async function find(root,path,{query,caseSensitive=true,start=1,limit=8}){
  const file=await loadFile(root,path),needle=caseSensitive?query:query.toLowerCase();
  const matches=[];
  let nextStart=null;
  for(let index=start-1;index<file.lines.length;index++){
    const line=file.lines[index],look=caseSensitive?line:line.toLowerCase(),hit=look.indexOf(needle);
    if(hit<0)continue;
    if(matches.length>=limit){nextStart=index+1;break;}
    // Case folding can expand a single scalar (e.g. U+0130), so a hit
    // in the folded string is not necessarily a raw UTF-16 column.
    let originalHit=hit;
    if(!caseSensitive&&look.length!==line.length){
      let folded=0,original=0;
      for(const char of line){
        folded+=char.toLowerCase().length;
        if(folded>hit)break;
        original+=char.length;
      }
      originalHit=original;
    }
    let offset=Math.max(0,originalHit-48);
    if(offset&&/[\uDC00-\uDFFF]/u.test(line[offset]??""))offset--;
    const part=excerpt(line,offset,320);
    matches.push({line:index+1,preview:part.text,clipped:offset!==0||part.units<line.length});
  }
  return {path:file.path,matches,nextStart};
}
async function tree(root,{path=".",depth=1,offset=0,limit=48}){
  const start=pieces(path,true),items=[];
  const queue=[{parts:start,level:0}];
  let scanned=0,scanLimited=false;
  await resolveParts(root,start,true);
  while(queue.length&&scanned<COLLECT_LIMIT){
    const task=queue.shift(),ready=[];
    const parent=await resolveParts(root,task.parts,true).catch(()=>null);
    if(!parent){scanLimited=true;continue;}
    const folder=await opendir(parent.location).catch(()=>null);
    if(!folder){scanLimited=true;continue;}
    for await(const entry of folder){
      if(++scanned>COLLECT_LIMIT){scanLimited=true;break;}
      if(!safeSegment(entry.name)||entry.isSymbolicLink())continue;
      if(entry.isDirectory()||entry.isFile()&&allowedText.test(entry.name))ready.push(entry);
    }
    if(!await resolveParts(root,task.parts,true).catch(()=>null)){scanLimited=true;continue;}
    ready.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    for(const entry of ready){
      const parts=[...task.parts,entry.name],directory=entry.isDirectory(),path=parts.join("/");
      if(path.length>PATH_LIMIT||!await resolveParts(root,parts,directory).catch(()=>null))continue;
      items.push({path,kind:directory?"directory":"file"});
      if(directory&&task.level+1<depth)queue.push({parts,level:task.level+1});
    }
  }
  scanLimited||=queue.length>0;
  const page=items.slice(offset,offset+limit);
  return {path:start.join("/")||".",entries:page,nextOffset:offset+page.length<items.length?offset+page.length:null,scanLimited};
}
const symbolName=/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u;
const jsDeclaration=/^\s*(?:(?:export|default|declare|abstract|async)\s+)*(function\s*\*|(?:function|class|interface|type|enum|const|let|var|namespace)(?=\s))\s*([\p{ID_Start}_$][\p{ID_Continue}$]*)(?![\p{ID_Continue}$])/u;
const pyDeclaration=/^\s*(?:async\s+)?(def|class)\s+([\p{ID_Start}_][\p{ID_Continue}]*)(?![\p{ID_Continue}])/u;
const jsSource=/\.[cm]?[jt]sx?$/i,pySource=/\.pyi?$/i;
const jsImports=[
  /^(?:import|export)\s+(?:type\s+)?[^;]*?\sfrom\s*["']([^"'\\;]+)["']/u,
  /^import\s*["']([^"'\\;]+)["']/u,
  /^(?:(?:const|let|var)\s+[^=;]+?=\s*)?require\s*\(\s*["']([^"'\\;]+)["']\s*\)/u
];
const pyFrom=/^from\s+([.\p{ID_Continue}]+)\s+import(?:\s|$)/u;
const pyImport=/^import\s+(.+)$/u;
const pyModule=/^\s*([\p{ID_Start}_][.\p{ID_Continue}]*)(?:\s+as\s+[\p{ID_Start}_][\p{ID_Continue}]*)?\s*$/u;

async function focusedSource(root,path,name,{symbols,context=0,start=1,limit=name==="source_imports"?12:8}){
  const file=await loadFile(root,path),js=jsSource.test(path),py=pySource.test(path);
  if(!js&&!py)return {path:file.path,error:"unsupported-source",reason:"Choose a JS, TS or Python file."};
  const rows=[],sought=new Set(symbols),mode=name==="source_imports";
  let nextStart=null;
  for(let i=start-1;i<file.lines.length;i++){
    const line=file.lines[i], trimmed=line.slice(0,2048).trimStart();
    let row;
    if(mode){
      let modules=[];
      if(js){
        for(const pattern of jsImports){
          const hit=pattern.exec(trimmed);if(hit){modules=[hit[1]];break;}
        }
      }else{
        const from=pyFrom.exec(trimmed);
        if(from)modules=[from[1]];
        else {
          const imports=pyImport.exec(trimmed)?.[1]?.split("#",1)[0].split(",");
          if(imports)modules=imports.slice(0,8).map(x=>pyModule.exec(x)?.[1]).filter(Boolean);
        }
      }
      modules=modules.filter(module=>module.length<=120&&!control.test(module)&&!module.includes("[REDACTED]"));
      if(modules.length)row={line:i+1,modules,...(trimmed.length>=2048||modules.length===8?{limited:true}:{})};
    }else{
      const found=(js?jsDeclaration:pyDeclaration).exec(trimmed);
      if(found&&(name==="source_outline"||sought.has(found[2]))){
        row={line:i+1,name:found[2],kind:found[1].trim()};
        if(context)row.nearby=file.lines.slice(Math.max(0,i-context),i+context+1).map((text,index)=>{
          const part=excerpt(text,0,120);
          return {line:Math.max(0,i-context)+index+1,text:part.text,...(part.units<text.length?{clipped:true}:{})};
        });
      }
    }
    if(!row)continue;
    if(rows.length>=limit){nextStart=i+1;break;}
    rows.push(row);
  }
  return {path:file.path,[mode?"imports":"symbols"]:rows,nextStart,lexical:true};
}
async function references(root,{symbol,folder=".",depth=3,offset=0,limit=16}){
  const page=await tree(root,{path:folder,depth,offset,limit});
  const candidates=page.entries.filter(entry=>entry.kind==="file"&&(jsSource.test(entry.path)||pySource.test(entry.path)));
  const hits=await concurrent(candidates,async({path})=>{
    const file=await loadFile(root,path),locations=[];
    const identifier=/[\p{ID_Start}_$][\p{ID_Continue}$]*/gu;
    for(let i=0;i<file.lines.length;i++){
      const line=file.lines[i];
      for(const token of line.matchAll(identifier)){
        if(token[0]!==symbol)continue;
        if(locations.length===4)return {path:file.path,locations,moreInFile:true};
        locations.push({line:i+1,column:token.index+1});
      }
    }
    return {path:file.path,locations,moreInFile:false};
  });
  return {folder:page.path,results:hits.filter(row=>row.locations?.length),filesChecked:candidates.length,
    skippedFiles:hits.filter(row=>row.error).length,nextOffset:page.nextOffset,scanLimited:page.scanLimited,lexical:true};
}
const depGroups=["dependencies","devDependencies","peerDependencies","optionalDependencies"];
const registryName=/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const safeRange=/^(?:[~^*<>=|.xX\d\s-]+(?:-[a-zA-Z0-9.-]+)?|latest|next|beta|alpha|canary)$/;
async function dependencyInventory(root,path,{query="",offset=0,limit=20}){
  if(!/^package\.json$/i.test(pieces(path).at(-1)))return {error:"unsupported-manifest"};
  const file=await loadFile(root,path);
  let manifest;
  try{manifest=JSON.parse(file.lines.join("\n"));}catch{return {path:file.path,error:"invalid-json"};}
  if(!plain(manifest))return {path:file.path,error:"invalid-manifest"};
  const needle=query.trim().toLowerCase(),rows=[];
  for(const group of depGroups){
    if(!plain(manifest[group]))continue;
    for(const name of Object.keys(manifest[group]).sort()){
      if(name.length>160||!registryName.test(name)||name.includes("[REDACTED]")||!name.toLowerCase().includes(needle))continue;
      const raw=manifest[group][name];
      const version=typeof raw==="string"&&raw.length<=80&&safeRange.test(raw)&&!control.test(raw)?raw:null;
      rows.push({name,group,version,...(version===null?{nonRegistrySpec:true}:{})});
    }
  }
  const dependencies=rows.slice(offset,offset+limit);
  return {path:file.path,directOnly:true,total:rows.length,dependencies,nextOffset:offset+dependencies.length<rows.length?offset+dependencies.length:null};
}
const buildSignatures=[
  ["missing-module","error",/module not found|cannot find (?:module|package)|no module named/i],
  ["typecheck","error",/\b(?:error\s+)?(?:TS|CS)\d{3,5}\b/i],
  ["syntax","error",/syntaxerror|syntax error|parse error|unexpected token/i],
  ["tests-failed","error",/\b(?:failed tests?|tests? failed|assertionerror|FAIL\s+[^\s]+)/i],
  ["permission","error",/\b(?:EACCES|EPERM|permission denied|access is denied)\b/i],
  ["out-of-memory","error",/\b(?:ENOMEM|out of memory|heap limit)\b/i],
  ["timeout","error",/\b(?:ETIMEDOUT|timed out|timeout exceeded)\b/i],
  ["deprecated","warning",/\b(?:deprecated|deprecationwarning)\b/i],
  ["unclassified-error","error",/(?:^|[\s\[\]:])(?:fatal|error)(?:[\s\]:]|$)/i],
  ["unclassified-warning","warning",/(?:^|[\s\[\]:])warn(?:ing)?(?:[\s\]:]|$)/i]
];
async function diagnoseBuildLog(root,path,{start=1,limit=12}){
  if(!/\.(?:log|txt)$/i.test(pieces(path).at(-1)))return {error:"unsupported-log"};
  const file=await loadFile(root,path,false,true),signals=new Map();
  let nextStart=null;
  for(let i=start-1;i<file.lines.length;i++){
    const text=file.lines[i].slice(0,2048);
    const match=buildSignatures.find(([, ,pattern])=>pattern.test(text));
    if(!match)continue;
    const [kind,severity]=match;
    const code=kind==="typecheck"?text.match(/\b(?:TS|CS)\d{3,5}\b/i)?.[0].toUpperCase():undefined;
    const key=kind+":"+ (code||"");
    const previous=signals.get(key);
    if(previous){previous.count++;continue;}
    if(signals.size>=limit){nextStart=i+1;break;}
    signals.set(key,{kind,severity,firstLine:i+1,count:1,...(code?{code}:{})});
  }
  return {path:file.path,totalLines:file.lines.length,signals:[...signals.values()],nextStart,classificationOnly:true};
}
const pathArg=value=>typeof value==="string"&&value.length>0&&value.length<=PATH_LIMIT;
const workBatch=value=>Array.isArray(value)&&value.length>=1&&value.length<=BATCH_LIMIT;
const optional=(obj,key,test)=>!owns(obj,key)||test(obj[key]);
const goodRange=x=>shape(x,["path","start","end","column"])&&pathArg(x.path)&&whole(x.start,1,1e7)&&whole(x.end,x.start,1e7)&&optional(x,"column",v=>whole(v,1,FILE_LIMIT+1));
export async function workspaceInspect(workspace,name,args={}){
  const invalid=()=>new Error("Invalid workspace inspection arguments.");
  if(name==="read_ranges"){
    if(!shape(args,["ranges"])||!workBatch(args.ranges)||!args.ranges.every(goodRange))throw invalid();
  }else if(name==="dependency_inventory"||name==="diagnose_build_log"){
    const dependencies=name==="dependency_inventory";
    if(!shape(args,dependencies?["paths","query","offset","limit"]:["paths","start","limit"])||
      !workBatch(args.paths)||!args.paths.every(pathArg)||!optional(args,"limit",n=>whole(n,1,dependencies?32:20))||
      !optional(args,"query",value=>typeof value==="string"&&value.length<=80&&!control.test(value))||
      !optional(args,"offset",n=>whole(n,0,20000))||!optional(args,"start",n=>whole(n,1,1e7)))throw invalid();
  }else if(name==="find_references"){
    if(!shape(args,["symbol","folder","depth","offset","limit"])||typeof args.symbol!=="string"||
      args.symbol.length>80||!symbolName.test(args.symbol)||!optional(args,"folder",pathArg)||!optional(args,"depth",n=>whole(n,1,3))||
      !optional(args,"offset",n=>whole(n,0,COLLECT_LIMIT))||!optional(args,"limit",n=>whole(n,1,20)))throw invalid();
  }else if(name==="source_outline"){
    if(!shape(args,["paths","start","limit"])||!workBatch(args.paths)||!args.paths.every(pathArg)||
      !optional(args,"start",n=>whole(n,1,1e7))||!optional(args,"limit",n=>whole(n,1,12)))throw invalid();
  }else if(name==="source_imports"||name==="locate_symbols"){
    const locations=name==="locate_symbols";
    if(!shape(args,locations?["paths","symbols","context","start","limit"]:["paths","start","limit"])||
      !workBatch(args.paths)||!args.paths.every(pathArg)||!optional(args,"start",n=>whole(n,1,1e7))||
      !optional(args,"limit",n=>whole(n,1,locations?12:20))||locations&&(
        !workBatch(args.symbols)||!args.symbols.every(value=>typeof value==="string"&&value.length<=80&&symbolName.test(value))||
        !optional(args,"context",n=>whole(n,0,2))))throw invalid();
  }else if(name==="file_overview"||name==="find_text"){
    if(!shape(args,name==="find_text"?["paths","query","caseSensitive","start","limit"]:["paths"])||
         !workBatch(args.paths)||!args.paths.every(pathArg))throw invalid();
    if(name==="find_text"&&(typeof args.query!=="string"||!args.query.trim()||args.query.length>120||control.test(args.query)||
      !optional(args,"caseSensitive",v=>typeof v==="boolean")||!optional(args,"start",v=>whole(v,1,1e7))||!optional(args,"limit",v=>whole(v,1,12))))throw invalid();
  }else if(name==="list_tree"){
    if(!shape(args,["path","depth","offset","limit"])||!optional(args,"path",pathArg)||!optional(args,"depth",v=>whole(v,1,3))||
       !optional(args,"offset",v=>whole(v,0,COLLECT_LIMIT))||!optional(args,"limit",v=>whole(v,1,100)))throw invalid();
  }else throw invalid();
  const root=await realpath(workspace);
  if(name==="list_tree"){
    try{return json(await tree(root,args));}catch(error){return json({error:failsafe(error)});}
  }
  if(name==="read_ranges")return json({results:await concurrent(args.ranges,x=>readRange(root,x))});
  if(name==="find_text")return json({results:await concurrent(args.paths,path=>find(root,path,args))});
  if(name==="dependency_inventory"||name==="diagnose_build_log")return json({results:await concurrent(args.paths,path=>(name==="dependency_inventory"?dependencyInventory:diagnoseBuildLog)(root,path,args))});
  if(name==="find_references"){try{return json(await references(root,args));}catch(error){return json({error:failsafe(error)});}}
  if(name==="source_imports"||name==="locate_symbols"||name==="source_outline")return json({results:await concurrent(args.paths,path=>focusedSource(root,path,name,args))});
  return json({results:await concurrent(args.paths,async path=>{
    const f=await loadFile(root,path,true);return {path:f.path,bytes:f.size,lines:f.lines.length,sha256:f.sha256};
  })});
}

