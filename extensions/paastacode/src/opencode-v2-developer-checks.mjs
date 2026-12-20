// Fixed diagnostic bundle for the V2 workspace tool lease. This reuses the
// existing terminal broker but does not let the model select actions, paths or
// approval tokens, and never invokes the broker's project-code actions.
import {lstat,realpath} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {createOpenCodeV2TerminalBroker} from "./opencode-v2-terminal-broker.mjs";

export const v2DeveloperChecksTool=Object.freeze({
  name:"developer_checks",
  description:"Report the application Node version and basic metadata of this project's package.json and tsconfig.json. No arguments, file contents, project scripts, arbitrary commands, writes or network access.",
  inputSchema:Object.freeze({type:"object",additionalProperties:false,required:Object.freeze([]),properties:Object.freeze({})}),
  annotations:Object.freeze({readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}),
});
const actions=Object.freeze([["node","node.version"],["package","project.package-info"],["typescript","project.tsconfig-info"]].map(Object.freeze));
const sessionPattern=/^ses_[A-Za-z0-9_-]{1,128}$/;
const equalPath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const count=value=>Number.isSafeInteger(value)&&value>=0&&value<=196608;
const bool=value=>typeof value==="boolean";
const unavailable=reason=>({available:false,reason});
const reasons=new Set(["missing","not-strict-json","not-json-object"]);
const failure=(code,status=409)=>Object.assign(new Error("Scoped developer checks are unavailable."),{code,status});

function projectMetadata(name,raw){
 if(!plain(raw))return unavailable("unavailable");
 if(raw.available===false)return unavailable(reasons.has(raw.reason)?raw.reason:"unavailable");
 if(raw.available!==true)return unavailable("unavailable");
 if(name==="typescript"){
   const {compilerOptionCount,strict,noEmit,extendsConfigured}=raw;
   if(!count(compilerOptionCount)||![strict,noEmit,extendsConfigured].every(bool))return unavailable("unavailable");
   return {available:true,compilerOptionCount,strict,noEmit,extendsConfigured};
 }
 const {dependencies,devDependencies,scripts,declaresNodeEngine,workspaceConfigured}=raw;
 if(![dependencies,devDependencies,scripts].every(count)||![declaresNodeEngine,workspaceConfigured].every(bool))return unavailable("unavailable");
 return {available:true,dependencies,devDependencies,scripts,declaresNodeEngine,workspaceConfigured};
}

function nodeVersion(raw){
 if(raw?.exitCode!==0||typeof raw.stdout!=="string"||!/^v\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(raw.stdout))return unavailable("unavailable");
 return {available:true,version:raw.stdout};
}

export async function createOpenCodeV2DeveloperChecks({workspace,sessionID,expires,ownsWorkspace}={}){
 if(typeof workspace!=="string"||!isAbsolute(workspace)||!sessionPattern.test(sessionID??"")||
   !Number.isSafeInteger(expires)||expires<=Date.now()||expires-Date.now()>120000||typeof ownsWorkspace!=="function")
   throw failure("v2_invalid_developer_checks_scope",400);
 const saved=await lstat(workspace,{bigint:true}).catch(()=>null);
 let closed=false,used=false;
 async function attest(){
   const current=await lstat(workspace,{bigint:true}).catch(()=>null);
   if(closed||Date.now()>=expires||!saved?.isDirectory()||saved.isSymbolicLink()||!current?.isDirectory()||current.isSymbolicLink()||
     current.dev!==saved.dev||current.ino!==saved.ino||!equalPath(workspace,await realpath(workspace).catch(()=> ""))||
     await Promise.resolve().then(()=>ownsWorkspace(sessionID,workspace)).catch(()=>false)!==true||closed||Date.now()>=expires)
       throw failure("v2_developer_checks_scope_ended");
 }
 await attest();
 const capsule=Object.freeze({workspace,owner:sessionID,revision:expires});
 // This symbol never leaves the closure. It ties an internal preview/run pair
 // to this already-authorized read-only workspace tool invocation, not a
 // general terminal approval. Only the three fixed actions reach the broker.
 const internal=Symbol("fixed-developer-checks");
 const terminal=createOpenCodeV2TerminalBroker({
   resolveScope:async id=>{if(id!==sessionID)throw failure("v2_developer_checks_scope_ended");await attest();return capsule;},
   consumeApproval:({consent,preview,owner,revision})=>consent===internal&&owner===sessionID&&revision===expires&&
     preview.readOnly===true&&typeof preview.source==="undefined"&&actions.some(([,action])=>preview.action===action),
 });
 return Object.freeze({async call(context,name,args){
   if(context?.sessionID!==sessionID||name!==v2DeveloperChecksTool.name||!plain(args)||Object.keys(args).length||
      Object.getOwnPropertySymbols(args).length)throw failure("v2_invalid_developer_checks_call",400);
   if(used||closed)throw failure("v2_developer_checks_scope_ended");
   used=true;
   const result={};
   for(const [key,action] of actions){
     await attest();
     try{
       const preview=await terminal.preview({sessionID,action});
       const checked=await terminal.run({sessionID,action,ticket:preview.ticket,consent:internal});
       result[key]=key==="node"?nodeVersion(checked.result):projectMetadata(key,checked.result);
     }catch{
       // Do not leak absolute paths, timings, file strings, stdout or provider diagnostics.
       result[key]=unavailable("unavailable");
     }
     await attest();
   }
   return result;
 },close(){closed=true;}});
}
