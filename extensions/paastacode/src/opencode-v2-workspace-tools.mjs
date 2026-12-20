import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {lstat,realpath} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {workspaceInspect} from "./workspace-inspect.mjs";
import {qaVisionStatusCodes} from "./qa-vision-status.mjs";
import {normalizePreviewCheckResult} from "./preview-check-result.mjs";
import {createOpenCodeV2ReadBroker,v2WorkspaceReadTool} from "./opencode-v2-workspace-read.mjs";

const serverName="paasta_scope",endpoint="/mcp";
export const openCodeV2WorkspaceToolName=serverName+"_"+v2WorkspaceReadTool.name;
const inventoryTool=Object.freeze({
  name:"workspace_inventory",
  description:"List up to 24 recognized project-relative source paths and directories up to depth two. No file contents, arguments, writes, shell, or network access.",
  inputSchema:{type:"object",additionalProperties:false,required:[],properties:{}},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
});
export const openCodeV2WorkspaceInventoryToolName=serverName+"_"+inventoryTool.name;
const qaTool=Object.freeze({
  name:"qa_visual_review",
  description:"Ask the user to approve one visual review of the active local QA preview through a separate request to a verified vision-capable model. Use only if useful for the requested visual QA; returns bounded visual observations or an approval refusal, never image bytes. No arguments, writes, shell, or navigation.",
  inputSchema:{type:"object",additionalProperties:false,required:[],properties:{}},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:false,openWorldHint:true},
});
export const openCodeV2WorkspaceQaToolName=serverName+"_"+qaTool.name;
const extraTool = (name,description)=>Object.freeze({name,description,
  inputSchema:{type:"object",additionalProperties:false,required:[],properties:{}},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
});
const previewCheckTool=extraTool("preview_check","Measure structure of the isolated local project preview without sending an image. The app can check the existing preview or recover using its own built frontend. Useful for blank or missing content, geometry, controls, and title. Bounded metrics only; no arguments, commands, URLs, page text, screenshots, or backend launch.");
export const openCodeV2WorkspacePreviewCheckToolName=serverName+"_"+previewCheckTool.name;
const qaChoiceModes=Object.freeze(["qa","previewCheck"]);
export const workspaceActionIds=Object.freeze(["backend_preview","backend_status","browser_layout","developer_checks","inventory","discover"]);
export const workspaceActionSchema=Object.freeze({type:"object",properties:{action:{type:"string",enum:workspaceActionIds}},required:["action"],additionalProperties:false});
const extraTools=Object.freeze({
  workspaceActions:Object.freeze({name:"workspace_action",description:"Choose one real tool for the current local project: backend_preview asks the user to approve the fixed ASGI recipe and opens the app browser; backend_status checks the owned preview; browser_layout measures its visible layout; developer_checks checks manifest and app Node; inventory lists bounded files; discover lists registered capabilities. Never accepts commands, paths, URLs or browser scripts.",inputSchema:workspaceActionSchema,annotations:{destructiveHint:false,openWorldHint:false}}),
 desktop:extraTool("desktop_show","Reveal the existing PaastaCode window for the current conversation only. No arguments, new programs, system access, arbitrary windows, or screenshots."),
 preview:extraTool("browser_layout","Measure geometry of the currently loaded isolated loopback browser preview. No arguments, new navigation, page text, screenshot, credentials, scripts, or system actions."),
  inspect:extraTool("project_inspection","Execute the explicitly requested, local read-only inspection (selected file ranges, literal search, imports, declarations, metadata, dependencies or build log classification). No arguments, commands or writes."),
  syntax:extraTool("syntax_check","Check the exact JavaScript file named by the user for syntax only. No arguments, source execution, or project scripts."),
  checks:extraTool("developer_checks","Check the local project manifest, TypeScript settings and trusted application Node version. No arguments, project code execution, writes or network."),
  question:extraTool("ask_user","Ask the user the single fixed question approved for this turn and wait for an answer. No arguments, secrets, or custom text."),
  public:extraTool("dicode_calculator","Run the explicitly entered Dicode calculator using only the supplied numeric parameters. No arguments, credentials, or remote content."),
  skill:extraTool("bundled_skill","Read only the first-party text guidance selected for this turn. No custom scripts, file paths, network or changed permissions."),
  backendPreview:extraTool("backend_preview","After a local user confirmation, start the fixed current-project Python backend, verify its HTTP status and show it in the internal browser. No arguments, commands, URLs, credentials, or cross-project access."),
  dataTransform:extraTool("project_data_transform","Return one already approved bounded transformation result, using only the exact saved local tool and data selected by the user. No arguments, new input, paths, files, shell, credentials, or network."),
  discover:Object.freeze({name:"capability_discovery",description:"Inspect a ranked short list from this user's request or read one exact offered capability ID. No execution, paths, credentials, scripts, or network.",inputSchema:{type:"object",properties:{id:{type:"string",maxLength:64}},required:[],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}),
  publicWeb:extraTool("public_web_search","Search only the exact short public query the user asked to send, with Firecrawl. No arguments, browsing, scraping, credentials, context, or other destinations."),
  backendStatus:extraTool("backend_status","Verify HTTP readiness of the exact backend preview owned by this project and conversation. No arguments, URLs, other ports, processes, logs, or shell."),
  gitMetadata:extraTool("git_metadata","Read only the active branch or detached state of the explicitly selected project repository. No arguments, source files, commits, history, remotes, subprocesses, or writes."),
  context:extraTool("project_notes","Read only the saved notes the user explicitly selected for this turn. No arbitrary paths, writes, execution or remote connections."),
  design:extraTool("vibefarsi_theme","Look up only the public VibeFarsi theme the user explicitly named. Returns validated color values only; no arguments, remote code or instructions."),
});
export const openCodeV2ExtraToolNames=Object.freeze(Object.fromEntries(Object.entries(extraTools).map(([mode,tool])=>[mode,serverName+"_"+tool.name])));
export const openCodeV2WorkspaceToolTokenEnv="PAASTA_OPENCODE_V2_WORKSPACE_TOKEN";
const envName=openCodeV2WorkspaceToolTokenEnv;
const maxPayload=16*1024,maxResults=1;
const bad=code=>Object.assign(new Error("Scoped V2 workspace tool is unavailable."),{code,status:409});
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const sameJson=(a,b)=>{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameJson(v,b[i]));
 return record(a)&&record(b)&&Object.keys(a).length===Object.keys(b).length&&
   Object.keys(a).every(k=>Object.hasOwn(b,k)&&sameJson(a[k],b[k]));
};
const definitions={
 read:{name:openCodeV2WorkspaceToolName,description:v2WorkspaceReadTool.description,parameters:v2WorkspaceReadTool.inputSchema,strict:false},
 inventory:{name:openCodeV2WorkspaceInventoryToolName,description:inventoryTool.description,parameters:inventoryTool.inputSchema,strict:false},
 qa:{name:openCodeV2WorkspaceQaToolName,description:qaTool.description,parameters:qaTool.inputSchema,strict:false},
 previewCheck:{name:openCodeV2WorkspacePreviewCheckToolName,description:previewCheckTool.description,parameters:previewCheckTool.inputSchema,strict:false},
 ...Object.fromEntries(Object.entries(extraTools).map(([mode,tool])=>[mode,{name:openCodeV2ExtraToolNames[mode],description:tool.description,parameters:tool.inputSchema,strict:false}])),
};
// The model can discover the catalogue without gaining unapproved execution rights.
const catalogueNotes=Object.freeze({
 read:"explicit source path and lines",inventory:"bounded file names",qa:"image review after user consent",
 previewCheck:"local structure without pixels",desktop:"show this app only",preview:"local browser geometry",
 inspect:"named paths for search/ranges/metadata",syntax:"named JS syntax only",checks:"fixed dependency/settings checks",
 question:"one app-owned user question",gitMetadata:"read only the current repository branch",public:"named public calculator",skill:"selected bundled skill",
 context:"selected project notes",design:"named public design theme",discover:"local capability registry",publicWeb:"explicit public web query",backendStatus:"HTTP readiness of the exact owned preview",
 workspaceActions:"choose one current-project action",backendPreview:"confirmed local backend and internal browser",dataTransform:"confirmed saved local data transform"
});
export function openCodeV2ToolCatalogueInstruction(mode){
 const available=mode==="qaChoice"?qaChoiceModes:Object.hasOwn(definitions,mode)?[mode]:[];
 const pairs=Object.entries(definitions).map(([id,value])=>value.name+" ("+catalogueNotes[id]+")");
 return "PaastaCode capability directory, not permissions: "+pairs.join("; ")+
   ". For THIS turn callable: "+(available.map(id=>definitions[id].name).join(", ")||"none")+
   ". Choose among callable tools only when relevant. An unlisted callable definition cannot be invoked just because it is in the directory. Do not invent calls, commands, results, approvals, or claim that all tools are available.";
}
const wire=(path,mode)=>{
 const definition=definitions[mode];
 if(!Object.hasOwn(definitions,mode))return null;
 return path==="/chat/completions"?{type:"function",function:definition}:
   path==="/responses"?{type:"function",...definition}:null;
};
const reject=(action,resource="*")=>({action,resource,effect:"deny"});
const allow=(action,resource)=>({action,resource,effect:"allow"});
const resultError='{"error":"workspace_read_unavailable"}';

export function acceptsOpenCodeV2WorkspaceWireTools(path,tools,mode="read"){
 if(mode==="qaChoice")return path==="/chat/completions"&&sameJson(tools,qaChoiceModes.map(choice=>wire(path,choice)));
 const expected=wire(path,mode);
 return !!expected&&Array.isArray(tools)&&tools.length===1&&sameJson(tools[0],expected);
}
// Native may advertise the catalog before an application scope exists.
// Validate all inputs before narrowing, so unexpected tools never ride along.
export function selectOpenCodeV2WorkspaceWireTools(path,tools,mode="none"){
 if(mode!=="none"&&mode!=="qaChoice"&&!Object.hasOwn(definitions,mode)||mode==="qaChoice"&&path!=="/chat/completions"||!["/chat/completions","/responses"].includes(path)||
   !Array.isArray(tools)||tools.length>Object.keys(definitions).length)return null;
 const known=new Map();
 for(const tool of tools){
   const detected=Object.keys(definitions).find(candidate=>sameJson(tool,wire(path,candidate)));
   if(!detected||known.has(detected))return null;
   known.set(detected,tool);
 }
 if(mode==="none")return [];
 if(mode==="qaChoice")return qaChoiceModes.every(choice=>known.has(choice))?qaChoiceModes.map(choice=>known.get(choice)):null;
 return known.has(mode)?[known.get(mode)]:null;
}

function approvedArguments(value){
 return record(value)&&Object.keys(value).length===3&&
   typeof value.path==="string"&&Number.isInteger(value.start)&&Number.isInteger(value.end);
}

const emptyArguments=value=>record(value)&&Object.keys(value).length===0;
const workspaceActionArgs=value=>record(value)&&Object.keys(value).length===1&&workspaceActionIds.includes(value.action);
const discoveryArgs=value=>emptyArguments(value)||record(value)&&Object.keys(value).length===1&&typeof value.id==="string"&&/^[a-z0-9_][a-z0-9_-]{0,62}$/i.test(value.id);
const sessionPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const pathCredentials=/(?:paasta(?:_ai)?_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{18,}|AKIA[A-Z0-9]{16})/;
const samePath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
async function createInventoryBroker({workspace,sessionID,expires,ownsWorkspace}){
 if(!isAbsolute(workspace)||!sessionPattern.test(sessionID??"")||!Number.isSafeInteger(expires)||
   expires<=Date.now()||expires-Date.now()>15*60*1000)throw bad("v2_invalid_workspace_inventory_scope");
 let closed=false;
 const identity=await lstat(workspace).catch(()=>null);
 async function check(){
   const current=await lstat(workspace).catch(()=>null);
   if(closed||Date.now()>=expires||!identity?.isDirectory()||!current?.isDirectory()||current.isSymbolicLink()||
     current.dev!==identity.dev||current.ino!==identity.ino||
     !samePath(workspace,await realpath(workspace).catch(()=> ""))||
     await ownsWorkspace(sessionID,workspace)!==true)throw bad("v2_inventory_scope_ended");
 }
 await check();
 return Object.freeze({async call(context,name,args){
   if(context?.sessionID!==sessionID||name!==inventoryTool.name||!emptyArguments(args))
     throw bad("v2_invalid_workspace_inventory_call");
   await check();
   const result=await inspectV2WorkspaceInventory(workspace);await check();return result;
 },close(){closed=true;}});
}
export async function inspectV2WorkspaceInventory(workspace){
   const found=JSON.parse(await workspaceInspect(workspace,"list_tree",{path:".",depth:2,offset:0,limit:24}));
   if(found?.path!=="."||!Array.isArray(found.entries)||found.entries.length>24)throw bad("v2_inventory_unavailable");
   const entries=[];
   let limited=found.scanLimited===true||found.nextOffset!==null,bytes=0;
   for(const {path,kind} of found.entries){
     if(typeof path!=="string"||path.split("/").length>2||!["file","directory"].includes(kind)||pathCredentials.test(path)){limited=true;continue;}
     const row={path,kind};bytes+=Buffer.byteLength(JSON.stringify(row))+1;
     if(bytes>maxPayload-256){limited=true;break;}
     entries.push(row);
   }
   return {entries,limited};
}
// Emit protocol codes and enumerated observations only; never let a review
// provider's raw response, instructions, or screenshot through this broker.
const qaCodes=new Set(qaVisionStatusCodes);
const qaKinds=new Set(["overflow","clipping","overlap","misalignment","spacing","contrast","legibility","interaction_visibility","visual_inconsistency","blank_viewport"]);
const qaRegions=new Set(["whole","top_left","top_center","top_right","middle_left","center","middle_right","bottom_left","bottom_center","bottom_right"]);
const qaSeverities=new Set(["minor","moderate","major"]);
const unavailableQa=()=>({code:"qa-vision-unavailable"});
function safeQaResult(value){
 if(!record(value)||!qaCodes.has(value.code))return unavailableQa();
 if(value.code!=="qa-vision-ok")return {code:value.code};
 if(typeof value.model!=="string"||!/^[a-z0-9][a-z0-9_.:/-]*$/i.test(value.model)||
    value.model.length>200||pathCredentials.test(value.model)||!Array.isArray(value.observations)||value.observations.length>6)return unavailableQa();
 const observations=[];
 for(const item of value.observations){
   if(!record(item)||!qaKinds.has(item.kind)||!qaRegions.has(item.region)||!qaSeverities.has(item.severity))return unavailableQa();
   observations.push({kind:item.kind,region:item.region,severity:item.severity});
 }
 return {code:value.code,model:value.model,observations,...(value.staticPreview===true?{staticPreview:true}:{})};
}

async function createCallbackBroker({workspace,sessionID,expires,ownsWorkspace,tool,run,filter,validateArgs=emptyArguments}){
 if(!isAbsolute(workspace)||!sessionPattern.test(sessionID??"")||!Number.isSafeInteger(expires)||
   expires<=Date.now()||expires-Date.now()>15*60*1000||typeof run!=="function")throw bad("v2_invalid_workspace_qa_scope");
 const controller=new AbortController(),identity=await lstat(workspace).catch(()=>null);
 async function check(){
   const current=await lstat(workspace).catch(()=>null);
   if(controller.signal.aborted||Date.now()>=expires||!identity?.isDirectory()||!current?.isDirectory()||current.isSymbolicLink()||
     current.dev!==identity.dev||current.ino!==identity.ino||
     !samePath(workspace,await realpath(workspace).catch(()=> ""))||
     await ownsWorkspace(sessionID,workspace)!==true)throw bad("v2_qa_scope_ended");
 }
 await check();
 return Object.freeze({async call(context,name,args){
   if(context?.sessionID!==sessionID||name!==tool.name||!validateArgs(args))
     throw bad("v2_invalid_workspace_qa_call");
   await check();
   const timeout=setTimeout(()=>controller.abort(),Math.max(1,expires-Date.now()));
   timeout.unref?.();
   const stopped=new Promise((_,reject)=>controller.signal.addEventListener("abort",()=>reject(bad("v2_qa_scope_ended")),{once:true}));
   let result;
   try{result=filter(await Promise.race([Promise.resolve().then(()=>run(controller.signal,structuredClone(args))),stopped]));}
   catch{result=filter(null);}
   finally{clearTimeout(timeout);}
   await check();
   return result;
 },close(){controller.abort();}});
}
export async function startOpenCodeV2WorkspaceToolBroker({workspace,ownsWorkspace,inventoryEnabled=false,qaEnabled=false,previewCheckEnabled=false,extrasEnabled=[]}={}){
 if(typeof workspace!=="string"||typeof ownsWorkspace!=="function"||previewCheckEnabled&&!qaEnabled||!Array.isArray(extrasEnabled)||
    extrasEnabled.some(mode=>!Object.hasOwn(extraTools,mode))||new Set(extrasEnabled).size!==extrasEnabled.length)throw bad("v2_invalid_workspace_broker");
 const extras=[...extrasEnabled];
 const capability=randomBytes(32).toString("base64url"),auth=Buffer.from("Bearer "+capability);
 let current=null,closed=false;
 const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
   const response=(code,value)=>{if(res.destroyed||res.headersSent)return;
     res.writeHead(code,{"Cache-Control":"no-store",...(value===undefined?{}:{"Content-Type":"application/json"})});
     res.end(value===undefined?undefined:JSON.stringify(value));};
   try{
     if(req.url!==endpoint||req.socket.remoteAddress!=="127.0.0.1"||req.headers.origin!==undefined){response(404);return;}
     const supplied=typeof req.headers.authorization==="string"&&Buffer.from(req.headers.authorization);
     if(!supplied||supplied.length!==auth.length||!timingSafeEqual(supplied,auth)){response(401);return;}
     if(req.method!=="POST"){response(405);return;}
     if(!/^application\/json(?:\s*;|\s*$)/i.test(req.headers["content-type"]??"")){response(415);return;}
     const buffers=[];let size=0;
     for await(const part of req){
       size+=part.length;
       if(size>maxPayload){response(413);return;}
       buffers.push(part);
     }
     let rpc;try{rpc=JSON.parse(Buffer.concat(buffers,size).toString("utf8"));}catch{response(400);return;}
     if(!record(rpc)||rpc.jsonrpc!=="2.0"||typeof rpc.method!=="string"){response(400);return;}
     if(rpc.id===undefined){
       if(rpc.method==="notifications/initialized"){response(202);return;}
       response(400);return;
     }
     if(!(typeof rpc.id==="string"&&rpc.id.length<=100||Number.isSafeInteger(rpc.id))){response(400);return;}
     const reply=result=>response(200,{jsonrpc:"2.0",id:rpc.id,result});
     if(rpc.method==="initialize"){
       const version=rpc.params?.protocolVersion;
       if(!["2024-11-05","2025-03-26","2025-06-18","2025-11-25"].includes(version)){response(400);return;}
       reply({protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:serverName,version:"1.0.0"}});return;
     }
     if(rpc.method==="tools/list"){reply({tools:[v2WorkspaceReadTool,...(inventoryEnabled?[inventoryTool]:[]),...(qaEnabled?[qaTool]:[]),...(previewCheckEnabled?[previewCheckTool]:[]),...extras.map(mode=>extraTools[mode])]});return;}
     if(rpc.method!=="tools/call"){response(200,{jsonrpc:"2.0",id:rpc.id,error:{code:-32601,message:"Method not found"}});return;}
     const scope=current;
     const finish=(text,isError=false)=>reply({...(isError?{isError:true}:{}),content:[{type:"text",text}]});
     const requested=rpc.params?.name;
     if(!scope?.broker||closed||Date.now()>=scope.expires||
        !scope.tools.some(tool=>tool.name===requested)||!scope.validateArgs(rpc.params?.arguments)){
       finish(resultError,true);return;
     }
     const args=rpc.params.arguments;
     if(scope.calls>=maxResults){
       if(scope.skipped.length<4){
         scope.skipped.push({toolName:serverName+"_"+requested,args:structuredClone(args)});
         finish('{"code":"workspace-action-skipped"}');return;
       }
       finish(resultError,true);return;
     }
     scope.calls++;
     const disconnect=()=>{if((scope.qa||scope.extra)&&!res.writableFinished)scope.broker?.close();};
     res.once("close",disconnect);
     try{
       const data=await scope.broker.call({sessionID:scope.sessionID},requested,args);
       const result=JSON.stringify(data);
       if(current!==scope||closed||Date.now()>=scope.expires||Buffer.byteLength(result)>maxPayload)throw bad("v2_workspace_scope_ended");
       scope.results.push({args:scope.parameterized?structuredClone(args):scope.inventory||scope.qa||scope.extra?{}:{path:args.path,start:args.start,end:args.end},result,toolName:serverName+"_"+requested});
       finish(result);
     }catch{finish(resultError,true);}
     finally{res.off("close",disconnect);}
   }catch{if(!res.headersSent&&!res.destroyed)res.writeHead(500).end();}
 });
 server.maxConnections=16;
 await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",()=>{server.off("error",fail);ok();});});
 const origin="http://127.0.0.1:"+server.address().port;
 const permissions=[reject("*"),reject("external_directory"),allow(openCodeV2WorkspaceToolName,"*"),...(inventoryEnabled?[allow(openCodeV2WorkspaceInventoryToolName,"*")]:[]),...(qaEnabled?[allow(openCodeV2WorkspaceQaToolName,"*")]:[]),...(previewCheckEnabled?[allow(openCodeV2WorkspacePreviewCheckToolName,"*")]:[]),...extras.map(mode=>allow(openCodeV2ExtraToolNames[mode],"*"))];
 const configFragment={
   mcp:{servers:{[serverName]:{type:"remote",url:origin+endpoint,oauth:false,protocol:"legacy",codemode:false,pool:false,
     timeout:{startup:3000,catalog:3000,execution:qaEnabled?85000:5000},headers:{Authorization:"Bearer {env:"+envName+"}"}}}},
   permissions,
   // Append after the provider's default closed policies, do not replace them.
   policies:[reject("mcp.use"),allow("mcp.use",serverName),reject("tool.use"),allow("tool.use",openCodeV2WorkspaceToolName+":*"),...(inventoryEnabled?[allow("tool.use",openCodeV2WorkspaceInventoryToolName+":*")]:[]),...(qaEnabled?[allow("tool.use",openCodeV2WorkspaceQaToolName+":*")]:[]),...(previewCheckEnabled?[allow("tool.use",openCodeV2WorkspacePreviewCheckToolName+":*")]:[]),...extras.map(mode=>allow("tool.use",openCodeV2ExtraToolNames[mode]+":*"))],
 };
 return Object.freeze({configFragment,engineEnv:{[envName]:capability},
   async begin({sessionID,approved,inventory=false,qa,previewCheck,extra,expires}={}){
     // A native MCP call carries no trusted native session ID. This lease may
     // only be used on an engine where all dispatches are serialized by the
     // application, from before /prompt through terminal idle/interrupt.
     if(closed||current)throw bad("v2_workspace_tool_scope_busy");
     if(typeof inventory!=="boolean"||inventory&&(!inventoryEnabled||approved!==undefined))
       throw bad("v2_invalid_workspace_inventory_scope");
     if(qa!==undefined&&(!qaEnabled||typeof qa!=="function"||inventory||approved!==undefined))
       throw bad("v2_invalid_workspace_qa_scope");
     if(previewCheck!==undefined&&(!previewCheckEnabled||typeof qa!=="function"||typeof previewCheck!=="function"))
       throw bad("v2_invalid_workspace_qa_scope");
     if(extra!==undefined&&(!record(extra)||!extras.includes(extra.mode)||typeof extra.run!=="function"||inventory||qa!==undefined||approved!==undefined))
       throw bad("v2_invalid_extra_tool_scope");
     const tool=extra?extraTools[extra.mode]:qa?qaTool:inventory?inventoryTool:v2WorkspaceReadTool;
     const scope={sessionID,expires,calls:0,results:[],skipped:[],broker:null,inventory,qa:qa!==undefined,extra:extra!==undefined,
       tools:previewCheck?[qaTool,previewCheckTool]:[tool],parameterized:["discover","workspaceActions"].includes(extra?.mode),validateArgs:extra?.mode==="workspaceActions"?workspaceActionArgs:extra?.mode==="discover"?discoveryArgs:qa||inventory||extra?emptyArguments:approvedArguments};
     current=scope;
     try{
       if(previewCheck){
         const brokers=new Map();
         try{
           brokers.set(qaTool.name,await createCallbackBroker({workspace,ownsWorkspace,sessionID,expires,tool:qaTool,run:qa,filter:safeQaResult}));
           brokers.set(previewCheckTool.name,await createCallbackBroker({workspace,ownsWorkspace,sessionID,expires,tool:previewCheckTool,
             run:previewCheck,filter:value=>normalizePreviewCheckResult(value)??{code:"preview-check-unavailable"}}));
         }catch(error){for(const broker of brokers.values())broker.close();throw error;}
         scope.broker={call(context,name,args){return brokers.get(name).call(context,name,args);},
           close(){for(const broker of brokers.values())broker.close();}};
       }else{
         scope.broker=extra||qa?await createCallbackBroker({workspace,ownsWorkspace,sessionID,expires,tool,run:extra?.run??qa,validateArgs:scope.validateArgs,
           filter:extra?value=>record(value)?value:{error:"application_tool_unavailable"}:safeQaResult}):inventory?await createInventoryBroker({workspace,ownsWorkspace,sessionID,expires}):
           await createOpenCodeV2ReadBroker({workspace,ownsWorkspace,sessionID,approved,expires});
       }
       if(closed||current!==scope){scope.broker.close();throw bad("v2_workspace_tool_scope_ended");}
     }catch(error){if(current===scope)current=null;throw error;}
     return Object.freeze({
       toolName:previewCheck?undefined:serverName+"_"+tool.name,
       acceptsResult(args,value,toolName){
         if(current!==scope||closed||Date.now()>=expires||!scope.validateArgs(args)||typeof value!=="string")return false;

         return scope.results.some(row=>sameJson(row.args,args)&&row.result===value&&
           (toolName===undefined&&!previewCheck||row.toolName===toolName));
       },
       skippedCalls(){
         if(current!==scope||closed||Date.now()>=expires)return null;
         const verified=scope.skipped.slice();
         return {length:verified.length,consume(toolName,args){
           const i=verified.findIndex(row=>row.toolName===toolName&&sameJson(row.args,args));
           if(i<0)return false;verified.splice(i,1);return true;
         }};
       },
       result(){
         if(current!==scope||closed||Date.now()>=expires||scope.results.length!==1)return null;
         const {args,result,toolName}=scope.results[0];
         return {args:{...args},result,...(previewCheck?{toolName}:{})};
       },
       end(){if(current===scope)current=null;scope.broker.close();scope.results.length=0;scope.skipped.length=0;},
     });
   },
   async close(){
     if(closed)return;
     closed=true;current?.broker?.close();current=null;server.closeAllConnections();
     await new Promise(done=>server.close(done));
   },
 });
}
