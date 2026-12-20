// Standalone V2 development diagnostics and explicit one-file Node test runs. Never launch a shell.
import {spawn} from "node:child_process";
import {constants} from "node:fs";
import {lstat,open,realpath} from "node:fs/promises";
import {dirname,isAbsolute,join,normalize} from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {workspaceInspect} from "./workspace-inspect.mjs";

const terminalActions=Object.freeze({
  "node.version":Object.freeze({title:"Node version",command:"node --version",native:["--version"]}),
  "node.help":Object.freeze({title:"Node CLI help",command:"node --help",native:["--help"]}),
  "node.test-file":Object.freeze({title:"Run one Node test file",command:"node --test --test-isolation=none --test-reporter=tap",projectTest:true,source:true}),
  "node.check-module":Object.freeze({title:"Check JavaScript module syntax",command:"node --check --input-type=module",native:["--check","--input-type=module"],syntax:"module"}),
  "node.check-commonjs":Object.freeze({title:"Check CommonJS syntax",command:"node --check --input-type=commonjs",native:["--check","--input-type=commonjs"],syntax:"commonjs"}),
  "project.package-info":Object.freeze({title:"Package metadata",command:"Read package.json metadata",file:"package.json"}),
  "project.tsconfig-info":Object.freeze({title:"TypeScript config metadata",command:"Read tsconfig.json metadata",file:"tsconfig.json"}),
  "project.tree":Object.freeze({title:"Project file map",command:"List source files without reading their content",inspect:"list_tree"}),
  "source.outline":Object.freeze({title:"Source outline",command:"List declarations with line numbers",inspect:"source_outline",source:true}),
  "source.imports":Object.freeze({title:"Source imports",command:"List import specifiers without resolving or executing them",inspect:"source_imports",source:true}),
});
const sid=/^ses_[A-Za-z0-9_-]{1,128}$/;
const ticketPattern=/^[A-Za-z0-9_-]{32}$/;
const maxFile=192*1024,maxOutput=48*1024;
const err=(code,status)=>Object.assign(new Error(code),{code,status});
const denied=()=>err("terminal_approval_required",403);
const changed=()=>err("terminal_scope_changed",409);
const exact=(row,keys)=>row&&typeof row==="object"&&!Array.isArray(row)&&Object.keys(row).sort().join(",")===keys;
const equalPath=(a,b)=>process.platform==="win32"?normalize(a).toLowerCase()===normalize(b).toLowerCase():normalize(a)===normalize(b);
const identity=(stat)=>String(stat.dev)+":"+String(stat.ino);
const record=x=>x&&typeof x==="object"&&!Array.isArray(x)?x:{};

async function checkedWorkspace(raw){
 if(!raw||typeof raw.workspace!=="string"||!isAbsolute(raw.workspace)||
    typeof raw.owner!=="string"||!raw.owner||raw.owner.length>256||
    !(typeof raw.revision==="string"&&raw.revision.length>0&&raw.revision.length<=128||Number.isSafeInteger(raw.revision)))throw denied();
 const root=await realpath(raw.workspace),stat=await lstat(root,{bigint:true});
 if(!stat.isDirectory()||stat.isSymbolicLink()||process.platform==="win32"&&!/^[a-z]:\\/i.test(root))throw denied();
 return Object.freeze({root,workspaceIdentity:identity(stat),owner:raw.owner,revision:raw.revision});
}
const sourceParts=(raw,type)=>{
 if(typeof raw!=="string"||raw.length>384||!(type==="inspect"?/\.(?:[cm]?[jt]sx?|pyi?)$/.test(raw):/\.(?:js|mjs|cjs)$/.test(raw))||
    (type==="module"?raw.endsWith(".cjs"):type==="commonjs"&&raw.endsWith(".mjs")))throw err("terminal_source_not_allowed",400);
 const parts=raw.split("/");
 if(parts.length>16||parts.some(part=>!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/.test(part)||part.endsWith(".")||
    /^(?:node_modules|con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)))
   throw err("terminal_source_not_allowed",400);
 return parts;
};
async function readSource(root,relative,type,timeout){
 let timer;
 const work=async()=>{
  const parts=sourceParts(relative,type);
  const target=join(root,...parts);
  let ancestor=root;
  for(const segment of parts.slice(0,-1)){
   ancestor=join(ancestor,segment);
   const item=await lstat(ancestor,{bigint:true});
   if(!item.isDirectory()||item.isSymbolicLink()||!equalPath(await realpath(ancestor),ancestor))throw err("terminal_file_unavailable",422);
  }
  const stat=await lstat(target,{bigint:true});
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>BigInt(maxFile)||!equalPath(await realpath(target),target))
    throw err("terminal_file_unavailable",422);
  const fd=await open(target,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
   const before=await fd.stat({bigint:true}),pathNow=await lstat(target,{bigint:true});
   if(identity(before)!==identity(stat)||identity(before)!==identity(pathNow)||!before.isFile()||before.nlink!==1n||
      before.size>BigInt(maxFile)||pathNow.isSymbolicLink()||!equalPath(await realpath(target),target))
     throw err("terminal_file_unavailable",422);
   const bytes=Buffer.alloc(maxFile+1);let cursor=0;
   while(cursor<bytes.length){
     const {bytesRead}=await fd.read(bytes,cursor,bytes.length-cursor,cursor);
     if(!bytesRead)break;cursor+=bytesRead;
   }
   const after=await fd.stat({bigint:true}),pathAfter=await lstat(target,{bigint:true});
   if(cursor>maxFile||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||after.size!==before.size||
      after.nlink!==1n||pathAfter.isSymbolicLink()||identity(after)!==identity(pathAfter)||!equalPath(await realpath(target),target))
      throw err("terminal_file_unavailable",422);
   const payload=bytes.subarray(0,cursor);
   try{new TextDecoder("utf-8",{fatal:true}).decode(payload);}catch{throw err("terminal_file_unavailable",422);}
   if(payload.includes(0))throw err("terminal_file_unavailable",422);
   return {payload,identity:identity(after)+":"+createHash("sha256").update(payload).digest("hex")};
  }finally{await fd.close();}
 };
 try{return await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(err("terminal_command_timed_out",504)),timeout);})]);}
 catch(e){if(e?.status)throw e;throw err("terminal_file_unavailable",422);}
 finally{clearTimeout(timer);}
}
async function readManifest(root,file){
 const path=join(root,file);
 let entry;
 try{entry=await lstat(path,{bigint:true});}
 catch(e){if(e.code==="ENOENT")return {available:false,reason:"missing"};throw err("terminal_file_unavailable",422);}
 if(!entry.isFile()||entry.isSymbolicLink()||entry.nlink!==1n||entry.size>BigInt(maxFile)||!equalPath(await realpath(path),path))
  throw err("terminal_file_unavailable",422);
 let fd;
 try{
  fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  const before=await fd.stat({bigint:true}),checkPath=await lstat(path,{bigint:true});
  if(!before.isFile()||before.nlink!==1n||before.size>BigInt(maxFile)||identity(entry)!==identity(before)||
     identity(checkPath)!==identity(before)||checkPath.isSymbolicLink()||!equalPath(await realpath(path),path))
    throw err("terminal_file_unavailable",422);
  const bytes=Buffer.alloc(maxFile+1);let cursor=0;
  while(cursor<bytes.length){
   const {bytesRead}=await fd.read(bytes,cursor,bytes.length-cursor,cursor);
   if(!bytesRead)break;cursor+=bytesRead;
  }
  const after=await fd.stat({bigint:true});
  if(cursor>maxFile||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||after.size!==before.size)
    throw err("terminal_file_unavailable",422);
  let value;
  try{value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,cursor)));}
  catch{return {available:false,reason:"not-strict-json"};}
  if(!value||typeof value!=="object"||Array.isArray(value))return {available:false,reason:"not-json-object"};
  if(file==="tsconfig.json"){
   const options=record(value.compilerOptions);
   return {available:true,compilerOptionCount:Object.keys(options).length,strict:options.strict===true,noEmit:options.noEmit===true,
     extendsConfigured:typeof value.extends==="string"||Array.isArray(value.extends)};
  }
  return {available:true,dependencies:Object.keys(record(value.dependencies)).length,
    devDependencies:Object.keys(record(value.devDependencies)).length,scripts:Object.keys(record(value.scripts)).length,
    declaresNodeEngine:typeof record(value.engines).node==="string",workspaceConfigured:Array.isArray(value.workspaces)||!!record(value.workspaces).packages};
 }finally{await fd?.close();}
}
async function boundedRead(root,file,timeout){
 let timer;
 try{
  return await Promise.race([readManifest(root,file),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(err("terminal_command_timed_out",504)),timeout);
  })]);
 }finally{clearTimeout(timer);}
}
function runNode(argv,timeout,input){
 return new Promise((resolve,reject)=>{
  const env={ELECTRON_RUN_AS_NODE:"1",NO_COLOR:"1",...(process.platform==="win32"&&process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
  const child=spawn(process.execPath,argv,{cwd:dirname(process.execPath),env,shell:false,windowsHide:true,stdio:[input?"pipe":"ignore","pipe","pipe"]});
  let bytes=0,ended=false;const out=[],stderr=[];
  const fail=(code,status)=>{if(ended)return;ended=true;clearTimeout(timer);child.kill();reject(err(code,status));};
  const timer=setTimeout(()=>fail("terminal_command_timed_out",504),timeout);
  const read=target=>chunk=>{
   if(ended)return;
   bytes+=chunk.length;
   if(bytes>maxOutput){fail("terminal_output_limit",422);return;}
   target.push(chunk);
  };
  child.stdout.on("data",read(out));child.stderr.on("data",read(stderr));
  if(input){child.stdin.on("error",()=>{});child.stdin.end(input);}
  child.once("error",()=>fail("terminal_command_failed",502));
  child.once("close",code=>{
   if(ended)return;ended=true;clearTimeout(timer);
   if(input){
    if(code===0){resolve({exitCode:0,valid:true});return;}
    const output=Buffer.concat(stderr).toString("utf8"),line=/^\[stdin\]:(\d{1,8})\r?\n/.exec(output);
    if(code===1&&/^SyntaxError:/m.test(output)){resolve({exitCode:1,valid:false,...(line?{line:Number(line[1])}:{})});return;}
    reject(err("terminal_command_failed",502));return;
   }
   if(code!==0){reject(err("terminal_command_failed",502));return;}
   const sanitize=chunks=>Buffer.concat(chunks).toString("utf8").replace(/[^\x09\x0a\x0d\x20-\x7e]/g,"").trim();
   resolve({exitCode:code,stdout:sanitize(out),stderr:sanitize(stderr)});
  });
 });
}
const publicAction=(action,row)=>Object.freeze({action,title:row.title,command:row.command,...(row.syntax||row.source?{sourceRequired:true}:{}),
 ...(row.projectTest?{executesProjectCode:true}:{})});
function selectedMode(row,source){
 if(row.projectTest&&(typeof source!=="string"||!/\.(?:test|spec)\.(?:js|mjs|cjs)$/.test(source)))throw err("terminal_source_not_allowed",400);
 return row.syntax||(row.source?"inspect":null);
}
function runNodeTest(root,source){
 return new Promise((resolve,reject)=>{
  const file=join(root,...source.split("/"));
  const env={ELECTRON_RUN_AS_NODE:"1",CI:"1",NO_COLOR:"1",...(process.platform==="win32"&&process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
  const child=spawn(process.execPath,["--test","--test-isolation=none","--test-reporter=tap",file],{cwd:root,env,shell:false,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  let bytes=0,ended=false;
  const fail=(code,status)=>{if(ended)return;ended=true;clearTimeout(timer);child.kill();reject(err(code,status));};
  const timer=setTimeout(()=>fail("terminal_command_timed_out",504),15_000);
  // A test can emit source or credentials. Only the process exit status is
  // exposed here, never project-produced output or invented test totals.
  const collect=chunk=>{bytes+=chunk.length;if(bytes>maxOutput)fail("terminal_output_limit",422);};
  child.stdout.on("data",collect);child.stderr.on("data",collect);
  child.once("error",()=>fail("terminal_command_failed",502));
  child.once("close",code=>{
   if(ended)return;
   if(!Number.isInteger(code)){fail("terminal_command_failed",502);return;}
   ended=true;clearTimeout(timer);resolve({exitCode:code,passed:code===0});
  });
 });
}
async function inspectAction(root,row,source,timeout){
 let timer;
 try{
   const args=row.source?{paths:[source],limit:12}:{depth:2,limit:48};
   const raw=await Promise.race([workspaceInspect(root,row.inspect,args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(err("terminal_command_timed_out",504)),timeout);})]);
   if(Buffer.byteLength(raw)>maxOutput)throw err("terminal_output_limit",422);
   const result=JSON.parse(raw);
   if(result.error||result.results?.some(item=>item.error))throw err("terminal_file_unavailable",422);
   return result;
 }finally{clearTimeout(timer);}
}
export function createOpenCodeV2TerminalBroker({resolveScope,consumeApproval,timeoutMs=2500,clock=Date.now}={}){
 if(typeof resolveScope!=="function"||typeof consumeApproval!=="function"||typeof clock!=="function"||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>5000)
  throw new TypeError("The terminal broker requires active scope and explicit approval.");
 const tickets=new Map();
 const scope=async id=>await checkedWorkspace(await resolveScope(id));
 const current=async (currentScope,id)=>{
  let latest;
  try{latest=await scope(id);}catch{throw changed();}
  if(latest.owner!==currentScope.owner||latest.revision!==currentScope.revision||
     latest.workspaceIdentity!==currentScope.workspaceIdentity||!equalPath(latest.root,currentScope.root))throw changed();
 };
 const prune=()=>{for(const [token,item] of tickets)if(item.expires<=clock())tickets.delete(token);};
 return Object.freeze({
  catalog(){return Object.freeze(Object.entries(terminalActions).map(([action,row])=>publicAction(action,row)));},
  async preview(input){
   if(!(exact(input,"action,sessionID")||exact(input,"action,sessionID,source"))||typeof input.sessionID!=="string"||!sid.test(input.sessionID)||
      typeof input.action!=="string"||!Object.hasOwn(terminalActions,input.action))throw err("terminal_action_not_allowed",400);
   const authority=await scope(input.sessionID);
   const row=terminalActions[input.action];
   const mode=selectedMode(row,input.source);
   if(Boolean(mode)!==Object.hasOwn(input,"source"))throw err("terminal_source_not_allowed",400);
   const source=mode?await readSource(authority.root,input.source,mode,timeoutMs):null;
   await current(authority,input.sessionID);
   const token=randomBytes(24).toString("base64url"),expires=clock()+120_000;
   const preview=Object.freeze({...publicAction(input.action,row),sessionID:input.sessionID,ticket:token,expires,readOnly:!row.projectTest,
     ...(source?{source:input.source,bytes:source.payload.byteLength}:{} )});
   prune();if(tickets.size>=64)tickets.delete(tickets.keys().next().value);
   tickets.set(token,{preview,authority,expires,sourceIdentity:source?.identity});
   return preview;
  },
  async run(input){
   if(!(exact(input,"action,consent,sessionID,ticket")||exact(input,"action,consent,sessionID,source,ticket"))||typeof input.ticket!=="string"||!ticketPattern.test(input.ticket))throw denied();
   prune();const item=tickets.get(input.ticket);
   if(!item||item.preview.sessionID!==input.sessionID||item.preview.action!==input.action||item.preview.source!==input.source)throw denied();
   tickets.delete(input.ticket); // Consume before any await. The UI never retries an uncertain result.
   await current(item.authority,item.preview.sessionID);
   if(await consumeApproval({consent:input.consent,preview:item.preview,owner:item.authority.owner,revision:item.authority.revision})!==true)
      throw denied();
   await current(item.authority,item.preview.sessionID);
   const action=item.preview.action,row=terminalActions[action];
   const mode=selectedMode(row,item.preview.source);
   const source=mode?await readSource(item.authority.root,item.preview.source,mode,timeoutMs):null;
   if(source&&source.identity!==item.sourceIdentity)throw err("terminal_source_changed",409);
   await current(item.authority,item.preview.sessionID);
   const result=row.projectTest?await runNodeTest(item.authority.root,item.preview.source):row.native?await runNode(row.native,timeoutMs,source?.payload):row.inspect?await inspectAction(item.authority.root,row,item.preview.source,timeoutMs):await boundedRead(item.authority.root,row.file,timeoutMs);
   if(row.source&&!row.projectTest&&(await readSource(item.authority.root,item.preview.source,mode,timeoutMs)).identity!==item.sourceIdentity)throw err("terminal_source_changed",409);
   await current(item.authority,item.preview.sessionID);
   return {action,readOnly:!row.projectTest,result};
  },
 });
}
