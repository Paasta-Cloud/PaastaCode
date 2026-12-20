import {realpath} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {workspaceInspect} from "./workspace-inspect.mjs";

const sessionPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const pathPattern=/^(?![./])[^\x00-\x1f\x7f\\:*?"<>|]+$/u;
const systemControl=/[\u202a-\u202e\u2066-\u2069]/u;
const digest=/^[a-f0-9]{64}$/;
const same=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const range=(start,end)=>Number.isInteger(start)&&Number.isInteger(end)&&start>=1&&end>=start&&end<=10000000&&end-start<32;
const validPath=x=>typeof x==="string"&&x.length<=240&&pathPattern.test(x)&&!systemControl.test(x)&&
  x.split("/").every(segment=>segment&&!segment.startsWith(".")&&!/[. ]$/.test(segment));
const invalid=code=>Object.assign(new Error("Workspace read is unavailable for this request."),{code});
const unscoped=()=>invalid("v2_workspace_read_not_approved");

export const v2WorkspaceReadTool=Object.freeze({
  name:"workspace_read",description:"Read only an already approved relative source-file line range. No write, shell, list, search, or network access.",
  inputSchema:{type:"object",additionalProperties:false,required:["path","start","end"],properties:{
    path:{type:"string",minLength:1,maxLength:240},
    start:{type:"integer",minimum:1,maximum:10000000},
    end:{type:"integer",minimum:1,maximum:10000000},
  }},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
});

export async function createOpenCodeV2ReadBroker({workspace,sessionID,ownsWorkspace,approved,expires}={}){
  if(typeof workspace!=="string"||!isAbsolute(workspace)||!sessionPattern.test(sessionID??"")||
     typeof ownsWorkspace!=="function"||!Array.isArray(approved)||!approved.length||approved.length>8||
     !Number.isSafeInteger(expires)||expires<=Date.now()||expires-Date.now()>15*60*1000)
    throw invalid("v2_workspace_read_scope_invalid");
  // Only an already canonical, owned workspace is accepted. Do not silently
  // follow a replacement root symlink or change the approval destination.
  async function checkScope(){
    if(Date.now()>=expires||await ownsWorkspace(sessionID,workspace)!==true||
       !same(workspace,await realpath(workspace).catch(()=>"")))throw unscoped();
  }
  await checkScope();
  const selected=new Map();
  for(const entry of approved){
    if(!plain(entry)||Object.keys(entry).length!==4||!validPath(entry.path)||
       !range(entry.start,entry.end)||!digest.test(entry.sha256??"")||selected.has(entry.path))
      throw invalid("v2_workspace_read_scope_invalid");
    selected.set(entry.path,Object.freeze({sha256:entry.sha256,start:entry.start,end:entry.end}));
  }
  let closed=false;
  async function call(context,tool,args){
    if(closed||context?.sessionID!==sessionID||tool!==v2WorkspaceReadTool.name||!plain(args)||
       Object.keys(args).length!==3||!validPath(args.path)||!range(args.start,args.end))throw unscoped();
    // Clone before async account ownership checks.
    const {path,start,end}=args, allowed=selected.get(path);
    if(!allowed||start<allowed.start||end>allowed.end)throw unscoped();
    await checkScope();
    // Reuse Paasta's broker: non-source/secret names, private-key contents,
    // reparse points, hardlinks, file replacement, binary and large files
    // are rejected; recognized inline credential shapes are redacted.
    const out=await workspaceInspect(workspace,"read_ranges",{ranges:[{path,start,end}]});
    const result=JSON.parse(out).results?.[0];
    if(!result||result.error||result.path!==path||result.sha256!==allowed.sha256||
       !Array.isArray(result.lines)||result.lines.length>end-start+1||
       result.lines.some(line=>line.line<start||line.line>end||typeof line.text!=="string"))
      throw invalid("v2_workspace_read_snapshot_unavailable");
    await checkScope();
    if(closed)throw unscoped();
    return {path,lines:result.lines.map(({line,text})=>({line,text})),truncated:result.nextStart!==null};
  }
  return Object.freeze({call,close(){closed=true;selected.clear();}});
}
