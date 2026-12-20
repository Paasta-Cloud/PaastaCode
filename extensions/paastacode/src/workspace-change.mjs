import {diffLines} from "diff";
import {createHash,randomBytes} from "node:crypto";
import {constants} from "node:fs";
import {lstat,open,realpath,link,rename,unlink} from "node:fs/promises";
import {join,relative,isAbsolute,sep} from "node:path";

const name="change_file";
const pathType={type:"string",minLength:1,maxLength:220};
const textType={type:"string",maxLength:10000};
export const changeFileTool={name,description:"Change one UTF-8 project file: create, exact unique replacement, copy, move, or remove. Use relative paths. For existing files supply the SHA-256 from read_ranges or file_overview. Create/copy/move never replace an existing destination; removal is permanent. Review shows the requested path and arguments; Full Access shows verified changes after execution. Not a shell.",inputSchema:{type:"object",additionalProperties:false,required:["action","path"],properties:{
  action:{type:"string",enum:["create","replace","copy","move","remove"]},path:pathType,destination:pathType,
  expected:{type:"string",pattern:"^[a-f0-9]{64}$"},find:textType,text:textType
}},annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false}};
export const changeFilePermission="paasta_workspace_"+name;

const MAX=256*1024;
const hash=buffer=>createHash("sha256").update(buffer).digest("hex");
const samePath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
const contentType=/\.(?:[cm]?[jt]sx?|py|go|rs|java|kts?|cs|cpp|cc|c|h|hpp|rb|php|vue|svelte|swift|dart|scala|css|scss|less|html?|jsonc?|ya?ml|toml|xml|mdx?|txt|sql|sh|ps1|bat|cmd)$/i;
const blocked=/^\.|^(?:node_modules|vendor|dist|build|out|target|coverage|cache|tmp|temp|venv|__pycache__|artifacts|secrets?|credentials?|private|certs?|keys?|generated)$/i;
const sensitive=/(?:^|[-_.])(?:credentials?|secrets?|tokens?|private[-_.]?key|passwords?)(?:[-_.]|$)|(?:^|\.)(?:env|pem|key|pfx|p12|crt|kdbx|keystore|jks|sqlite(?:3)?|db)(?:$|\.)/i;
const reserved=/^(?:CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i;
const fail=code=>{throw Object.assign(Error(code),{workspaceChange:code});};
function parts(value){
  if(typeof value!=="string"||value.length>220)fail("invalid_path");
  const p=value.split("/");
  if(p.length>18||!contentType.test(p.at(-1))||p.some(x=>!x||x.length>120||blocked.test(x)||sensitive.test(x)||reserved.test(x)||
    /[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$/u.test(x)))fail("invalid_path");
  return p;
}
async function inspect(root,segs,missing=false){
  if(!samePath(root,await realpath(root)))fail("unavailable_path");
  let at=root;
  for(let i=0;i<segs.length;i++){
    at=join(at,segs[i]);const last=i===segs.length-1,check=relative(root,at);
    if(!check||check===".."||check.startsWith(".."+sep)||isAbsolute(check))fail("unavailable_path");
    const stat=await lstat(at).catch(e=>{if(last&&missing&&e.code==="ENOENT")return null;throw e;});
    if(!stat)return {at,stat:null};
    if(stat.isSymbolicLink()||!(last?stat.isFile()&&stat.nlink===1:stat.isDirectory())||
      !samePath(await realpath(at),at))fail("unavailable_path");
    if(last)return {at,stat};
  }
}
function utf8(buffer){
  if(buffer.includes(0))fail("not_utf8");
  let text;
  try{text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(buffer);}
  catch{fail("not_utf8");}
  if(/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(text))fail("sensitive_file");
  return text;
}
function payload(text){
  if(typeof text!=="string"||Buffer.byteLength(text)>10000||Buffer.from(text).toString("utf8")!==text)fail("invalid_text");
  const bytes=Buffer.from(text);utf8(bytes);return bytes;
}
async function source(root,segs,expected){
  const before=await inspect(root,segs);
  if(before.stat.size>MAX)fail("file_too_large");
  const file=await open(before.at,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.nlink!==1||!same(stat,before.stat))fail("file_changed");
    const bytes=Buffer.alloc(stat.size);
    for(let i=0;i<bytes.length;){
      const {bytesRead}=await file.read(bytes,i,bytes.length-i,i);
      if(!bytesRead)fail("file_changed");
      i+=bytesRead;
    }
    const now=await inspect(root,segs);
    if(!same(stat,await file.stat())||!same(stat,now.stat)||hash(bytes)!==expected)fail("file_changed");
    return {bytes,text:utf8(bytes),at:before.at,stat};
  }finally{await file.close();}
}
const fields={
  create:["text"],replace:["expected","find","text"],copy:["expected","destination"],
  move:["expected","destination"],remove:["expected"]
};
function changeArgs(args){
  if(!args||typeof args!=="object"||Array.isArray(args)||typeof args.action!=="string"||
    !Object.hasOwn(fields,args.action))fail("invalid_arguments");
  const {action,path,expected,destination,find,text}=args,keys=["action","path",...fields[action]];
  if(Object.keys(args).length!==keys.length||keys.some(k=>!Object.hasOwn(args,k))||
    (action!=="create"&&(typeof expected!=="string"||!/^[a-f0-9]{64}$/.test(expected))))fail("invalid_arguments");
  parts(path);
  if(destination!==undefined)parts(destination);
  if(action==="replace"&&(!find||!payload(find).length))fail("replacement_not_unique");
  if(action==="create"||action==="replace")payload(text);
  return Object.fromEntries(keys.map(k=>[k,args[k]]));
}
export async function workspaceChangeReview(runtime,pending){
  if(pending?.permission!==changeFilePermission||!/^ses_[A-Za-z0-9]{1,100}$/.test(pending.sessionID)||
    !/^msg_[A-Za-z0-9]{1,100}$/.test(pending.tool?.messageID)||typeof pending.tool?.callID!=="string"||pending.tool.callID.length>160)return null;
  try{
    const message=await runtime.call("/session/"+pending.sessionID+"/message/"+pending.tool.messageID);
    if(message.info?.id!==pending.tool.messageID||message.info?.sessionID!==pending.sessionID)return null;
    const candidates=message.parts?.filter(p=>p.tool===changeFilePermission&&p.callID===pending.tool.callID&&p.state?.status==="running");
    if(candidates?.length!==1)return null;
    const preview=changeArgs(candidates[0].state.input);
    return {preview,version:hash(JSON.stringify([pending.id,preview]))};
  }catch{return null;}
}
const countLines=text=>text?(text.match(/\r\n|\n|\r/g)?.length||0)+(/[\r\n]$/.test(text)?0:1):0;
function lineChanges(before,after){
  if(before===after)return {added:0,removed:0,exact:true};
  if(!before||!after)return {added:countLines(after),removed:countLines(before),exact:true};
  try{
    const edits=diffLines(before.replace(/\r\n?/g,"\n"),after.replace(/\r\n?/g,"\n"),{timeout:40,maxEditLength:256});
    if(edits)return {added:edits.reduce((n,x)=>n+(x.added?x.count:0),0),removed:edits.reduce((n,x)=>n+(x.removed?x.count:0),0),exact:true};
  }catch{/* No estimate is better than a misleading edit count. */}
  return {exact:false};
}
function replacement(from,find,text){
  payload(find);payload(text);
  const index=from.text.indexOf(find);
  if(!find||index<0||from.text.indexOf(find,index+1)!==-1)fail("replacement_not_unique");
  const bytes=Buffer.from(from.text.slice(0,index)+text+from.text.slice(index+find.length));
  if(bytes.length>MAX)fail("file_too_large");
  utf8(bytes);
  return bytes;
}

// Uses the same path, source digest, and replacement semantics as apply,
// without materializing a temporary file or returning surrounding content.
export async function previewWorkspaceReplace(workspace,args){
  const {action,path,expected,find,text}=changeArgs(args);
  if(action!=="replace")fail("invalid_arguments");
  const root=await realpath(workspace);
  const from=await source(root,parts(path),expected);
  const bytes=replacement(from,find,text);
  if(bytes.equals(from.bytes))fail("no_change");
  return {path,expected,afterSha256:hash(bytes),lineChanges:lineChanges(from.text,utf8(bytes))};
}
export async function changeWorkspaceFile(workspace,args,{beforeReplace}={}){
  const {action,path,expected,destination,find,text}=changeArgs(args);
  const root=await realpath(workspace),p=parts(path),to=destination!==undefined?parts(destination):p;
  const from=action==="create"?null:await source(root,p,expected);
  if(action==="remove"){
    const current=await source(root,p,expected);
    await unlink(current.at);
    return {ok:true,action,path,lineChanges:lineChanges(current.text,"")};
  }
  let bytes=action==="create"?payload(text):from.bytes;
  if(action==="replace"){
    bytes=replacement(from,find,text);
    if(bytes.equals(from.bytes))return {ok:true,action,path,unchanged:true,sha256:expected,lineChanges:{added:0,removed:0,exact:true}};
  }
  const stats=action==="move"?{added:0,removed:0,exact:true}:lineChanges(action==="replace"?from.text:"",utf8(bytes));
  const target=await inspect(root,to,true);
  if(action!=="replace"&&target.stat)fail("destination_exists");
  const tempSegs=[...to.slice(0,-1),".paasta-write-"+randomBytes(12).toString("hex")];
  const temp=join(root,...tempSegs);
  let holder,created=false;
  try{
    holder=await open(temp,"wx",from?from.stat.mode&0o777:0o666);created=true;
    await holder.writeFile(bytes);await holder.sync();await holder.close();holder=null;
    const dest=await inspect(root,to,true);
    if(action==="replace"){
      await source(root,p,expected);
      if(beforeReplace&&beforeReplace()!==true)fail("permission_changed");
      await rename(temp,dest.at);created=false;
    }else{
      if(dest.stat)fail("destination_exists");
      if(from)await source(root,p,expected);
      // Hard-link the completed temporary file at an unused path, not over an existing entry.
      await link(temp,dest.at);
      if(action==="move"){
        try{
          const current=await source(root,p,expected);
          await unlink(current.at);
        }catch{return {ok:false,action,path,destination,status:"copied_source_retained_or_changed",sha256:hash(bytes),lineChanges:lineChanges("",from.text)};}
      }
    }
    return {ok:true,action,path,...(destination!==undefined?{destination}:{}),bytes:bytes.length,sha256:hash(bytes),lineChanges:stats};
  }finally{
    await holder?.close().catch(()=>{});
    if(created)await unlink(temp).catch(()=>{});
  }
}
export function workspaceChangeError(error){
  if(error?.workspaceChange)return error.workspaceChange;
  return {ENOENT:"unavailable_path",EEXIST:"destination_exists",EACCES:"access_denied",EPERM:"access_denied",EBUSY:"file_busy",ENOSPC:"storage_full"}[error?.code]||"filesystem_error";
}


// Return only the explicitly selected span, without a trailing line separator,
// so applying a replacement cannot alter the boundary of the next line.
export async function selectedWorkspaceExcerpt(workspace,{path,expected,start,end}={}){
  if(typeof expected!=="string"||!/^[a-f0-9]{64}$/.test(expected)||
     !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start||end-start>=12)fail("invalid_selection");
  const root=await realpath(workspace);
  const original=await source(root,parts(path),expected);
  const lines=original.text.split(/(\r\n|\n|\r)/);
  if((end-1)*2>=lines.length)fail("invalid_selection");
  const selected=lines.slice((start-1)*2,(end-1)*2+1).join("");
  if(!selected.trim()||Buffer.byteLength(selected)>3000)fail("invalid_selection");
  return selected;
}

function batchArgs(edits){
  if(!Array.isArray(edits)||edits.length<2||edits.length>4)fail("invalid_arguments");
  const values=edits.map(changeArgs);
  if(values.some(tx=>tx.action!=="replace"))fail("invalid_arguments");
  const pathKeys=values.map(tx=>process.platform==="win32"?tx.path.toLowerCase():tx.path);
  if(new Set(pathKeys).size!==values.length)fail("duplicate_edit_path");
  return values;
}

async function prepareReplaceBatch(root,edits){
  const files=[];
  for(const tx of batchArgs(edits)){
    const segments=parts(tx.path),before=await source(root,segments,tx.expected);
    const after=replacement(before,tx.find,tx.text);
    if(before.bytes.equals(after))fail("no_change");
    files.push({tx,segments,before,after,afterSha256:hash(after),
      lineChanges:lineChanges(before.text,utf8(after))});
  }
  return files;
}
function previewBatchFile(file){
  return {path:file.tx.path,expected:file.tx.expected,afterSha256:file.afterSha256,lineChanges:file.lineChanges};
}

export async function previewWorkspaceReplaceBatch(workspace,edits){
  return (await prepareReplaceBatch(await realpath(workspace),edits)).map(previewBatchFile);
}

// Single replacement of verified bytes. Save output beside the destination,
// then verify the exact expected bytes again immediately before the rename.
// Do not use this private helper as a generic project write endpoint.
async function swapBatchFile(root,segments,expected,bytes,check=async()=>{}){
  const first=await source(root,segments,expected);
  const temp=join(root,...segments.slice(0,-1),".paasta-write-"+randomBytes(12).toString("hex"));
  let holder,created=false;
  try{
    holder=await open(temp,"wx",first.stat.mode&0o777);created=true;
    await holder.writeFile(bytes);await holder.sync();await holder.close();holder=null;
    await check();
    const latest=await source(root,segments,expected);
    if(!same(first.stat,latest.stat))fail("file_changed");
    await rename(temp,latest.at);created=false;
  }finally{
    await holder?.close().catch(()=>{});
    if(created)await unlink(temp).catch(()=>{});
  }
}

export async function applyWorkspaceReplaceBatch(workspace,edits,{approvedAfter,checkScope}={}){
  if(typeof checkScope!=="function"||!Array.isArray(approvedAfter)||
     !approvedAfter.every(x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)))fail("invalid_arguments");
  const root=await realpath(workspace);
  if(!samePath(root,workspace))fail("unavailable_path");
  await checkScope();
  // Read every file and validate every replacement before any file is written.
  const items=await prepareReplaceBatch(root,edits);
  if(items.length!==approvedAfter.length||items.some((item,index)=>item.afterSha256!==approvedAfter[index]))fail("file_changed");
  await checkScope();
  const installed=new Set();
  try{
    for(const item of items){
      await checkScope();
      await swapBatchFile(root,item.segments,item.tx.expected,item.after,checkScope);
      installed.add(item);
    }
    await checkScope();
    // Verify every file, not just the last successful rename.
    for(const item of items)await source(root,item.segments,item.afterSha256);
    return {ok:true,status:"applied",files:items.map(item=>({path:item.tx.path,state:"applied",sha256:item.afterSha256,
      lineChanges:item.lineChanges}))};
  }catch{
    // This is compensating rollback, not a filesystem-wide transaction. A file
    // edited by somebody else since this batch's rename is never overwritten.
    for(const item of [...installed].reverse()){
      try{
        if(hash(item.before.bytes)!==item.tx.expected)continue;
        await swapBatchFile(root,item.segments,item.afterSha256,item.before.bytes);
      }catch{/* Final per-file verification reports the unsettled state. */}
    }
    const files=[];
    for(const item of items){
      try{
        await source(root,item.segments,item.tx.expected);
        files.push({path:item.tx.path,state:installed.has(item)?"restored":"unchanged",sha256:item.tx.expected});
        continue;
      }catch{}
      if(installed.has(item)){
        try{
          await source(root,item.segments,item.afterSha256);
          files.push({path:item.tx.path,state:"applied",sha256:item.afterSha256,lineChanges:item.lineChanges});
          continue;
        }catch{}
      }
      files.push({path:item.tx.path,state:"changed_or_unavailable"});
    }
    return {ok:false,status:files.every(file=>["restored","unchanged"].includes(file.state))?
      installed.size?"rolled_back":"not_applied":"partial",files};
  }
}
