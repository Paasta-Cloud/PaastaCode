import {openCodeV2Contract} from "./opencode-v2-contract.mjs";
// Side-by-side OpenCode 2 migration lab. Never used by production CodeRuntime.
import {spawn,spawnSync} from "node:child_process";
import {constants} from "node:fs";
import {randomBytes} from "node:crypto";
import {copyFile,lstat,mkdtemp,mkdir,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join,resolve} from "node:path";
import {waitForEngineReady} from "./engine-ready.mjs";

const methods=new Set(["GET","POST","PATCH","PUT","DELETE"]);
const migrationStatusPath="/api/experimental/migration/v1";
const allowedPath=/^\/api\/(?:info|event|session|model|provider|agent|location|config|mcp|permission|question)(?:\/|$)/;
const maxResponse=2*1024*1024;
const normalized=path=>process.platform==="win32"?resolve(path).toLowerCase():resolve(path);
const limit=(n,d,max)=>Number.isSafeInteger(n)&&n>=50&&n<=max?n:d;

function labOrigin(value){
 const u=new URL(value);
 if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.username||u.password||u.pathname!=="/"||u.search||u.hash)
   throw Error("Experimental transport must use an authenticated IPv4 loopback server.");
 return u.origin;
}
async function boundedJSON(response){
 if(response.status===204){await response.body?.cancel();return null;}
 if((response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase()!=="application/json"){
   await response.body?.cancel();
   throw Error("OpenCode 2 did not return JSON for this API path.");
 }
 const reader=response.body?.getReader();
 if(!reader)throw Error("OpenCode 2 returned no JSON body.");
 let size=0;const chunks=[];
 try{
   for(;;){
     const {value,done}=await reader.read();if(done)break;
     size+=value.byteLength;
     if(size>maxResponse){await reader.cancel();throw Error("OpenCode 2 lab response exceeded its limit.");}
     chunks.push(value);
   }
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks,size).toString("utf8"));
}

export function createOpenCodeV2LabTransport({origin,password,workspace,signal}={}){
 const base=labOrigin(origin);
 if(typeof password!=="string"||!password||typeof workspace!=="string"||!isAbsolute(workspace))throw Error("Missing isolated OpenCode 2 credentials or workspace.");
 const authorization="Basic "+Buffer.from("opencode:"+password).toString("base64");
 function apiUrl(path){
   if(typeof path!=="string"||path.length>4096||!path.startsWith("/api/")||/[\\\x00-\x20#]/.test(path))
     throw Error("Invalid OpenCode 2 lab API path.");
   const target=new URL(path,base);
   if(target.origin!==base||!(allowedPath.test(target.pathname)||target.pathname===migrationStatusPath)||/%(?:2f|5c|00)/i.test(target.pathname))
     throw Error("OpenCode 2 lab received an unsupported API path.");
   const dirs=[...target.searchParams.getAll("directory"),...target.searchParams.getAll("location[directory]")];
   if(dirs.length>1||dirs.length===1&&(!isAbsolute(dirs[0])||normalized(dirs[0])!==normalized(workspace)))
     throw Error("OpenCode 2 lab cannot target another workspace.");
   return target;
 }
 const stopSignal=timeout=>signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout);
 return Object.freeze({
   async request(path,{method="GET",body,timeout}={}){
     if(!methods.has(method))throw Error("Unexpected OpenCode 2 request method.");
     const url=apiUrl(path);
     if(url.pathname===migrationStatusPath&&method!=="GET")throw Error("Migration status is a read-only endpoint.");
     if(url.pathname==="/api/event")throw Error("Use openEventStream for OpenCode 2 events.");
     const payload=body===undefined?undefined:JSON.stringify(body);
     if(payload!==undefined&&Buffer.byteLength(payload)>maxResponse)throw Error("OpenCode 2 lab request exceeded its limit.");
     const response=await fetch(url,{method,headers:{Authorization:authorization,Accept:"application/json","x-opencode-directory":workspace,
       ...(payload===undefined?{}:{"Content-Type":"application/json"})},body:payload,
       redirect:"error",signal:stopSignal(limit(timeout,6000,30_000))});
     return {status:response.status,data:await boundedJSON(response)};
   },
   async openEventStream({timeout}={}){
     const response=await fetch(apiUrl("/api/event"),{headers:{Authorization:authorization,Accept:"text/event-stream","x-opencode-directory":workspace},
       redirect:"error",signal:stopSignal(limit(timeout,15_000,45_000))});
     if(!response.ok||!/^text\/event-stream(?:;|$)/i.test(response.headers.get("content-type")||"")){
       await response.body?.cancel();
       throw Error("OpenCode 2 lab did not receive an authenticated event stream.");
     }
     return response;
   },
 });
}

export async function withOpenCodeV2Lab(binary,callback,{config,legacySnapshot,fixtureRelayToken="paasta-v2-loopback-fixture",fixtureWorkspaceToken}={}){
 if(typeof binary!=="string"||!isAbsolute(binary)||typeof callback!=="function")throw Error("An absolute official OpenCode 2 binary path and a lab callback are required.");
 if(typeof fixtureRelayToken!=="string"||!/^[a-zA-Z0-9_-]{24,64}$/.test(fixtureRelayToken))throw Error("Invalid isolated OpenCode 2 fixture relay token.");
 if(fixtureWorkspaceToken!==undefined&&(typeof fixtureWorkspaceToken!=="string"||!/^[a-zA-Z0-9_-]{43}$/.test(fixtureWorkspaceToken)))throw Error("Invalid isolated OpenCode 2 fixture workspace token.");
 const exe=await realpath(binary);
 const root=await realpath(tmpdir()),isolate=await mkdtemp(join(root,"paasta-opencode-v2-lab-"));
 const workspace=join(isolate,"workspace"),profile=join(isolate,"profile");
 const dirs=["workspace","profile","config/opencode","data","cache","state"];
 const password=randomBytes(32).toString("base64url"),lifetime=new AbortController();
 let child;
 try{
   await Promise.all(dirs.map(name=>mkdir(join(isolate,name),{recursive:true})));
   const isolatedDatabase=join(isolate,"data","opencode","opencode.db");
   if(legacySnapshot!==undefined){
     if(typeof legacySnapshot!=="string"||!isAbsolute(legacySnapshot)||!["opencode-v1-snapshot.db","opencode-v2-rehearsal.db"].includes(basename(legacySnapshot)))
       throw Error("The lab requires a separate, named SQLite snapshot, never the active database.");
     const input=await lstat(legacySnapshot);
     if(!input.isFile()||input.isSymbolicLink()||input.size>1024*1024*1024)
       throw Error("The legacy snapshot is not a bounded regular file.");
     await mkdir(dirname(isolatedDatabase),{recursive:true});
     await copyFile(legacySnapshot,isolatedDatabase,constants.COPYFILE_EXCL);
   }
   const configFile=join(isolate,"config","opencode","opencode.json");
   await writeFile(configFile,JSON.stringify(config??{plugin:[],autoupdate:false,share:"disabled",permission:{"*":"deny"}}),{flag:"wx",mode:0o600});
   if(config)await writeFile(join(workspace,"opencode.json"),JSON.stringify(config),{flag:"wx",mode:0o600});
   const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|temp|tmp|systemdrive|number_of_processors)$/i.test(key)));
   Object.assign(env,{HOME:profile,USERPROFILE:profile,APPDATA:join(profile,"roaming"),LOCALAPPDATA:join(profile,"local"),
     XDG_CONFIG_HOME:join(isolate,"config"),XDG_DATA_HOME:join(isolate,"data"),XDG_CACHE_HOME:join(isolate,"cache"),XDG_STATE_HOME:join(isolate,"state"),
     HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
     OPENCODE_PASSWORD:password,OPENCODE_SERVER_PASSWORD:password,OPENCODE_CONFIG_DIR:dirname(configFile),OPENCODE_CONFIG:configFile,OPENCODE_CONFIG_CONTENT:JSON.stringify(config??{}),PAASTA_OPENCODE_V2_RELAY_TOKEN:fixtureRelayToken,
     ...(fixtureWorkspaceToken===undefined?{}:{PAASTA_OPENCODE_V2_WORKSPACE_TOKEN:fixtureWorkspaceToken}),
     OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_CONFIG_PROJECT_DISABLE:"true",
     OPENCODE_DISABLE_CLAUDE_CODE:"true",OPENCODE_DISABLE_AUTOUPDATE:"true"});
   const vers=spawnSync(exe,["--version"],{cwd:workspace,env,encoding:"utf8",timeout:15_000,windowsHide:true});
   const version=vers.status===0&&vers.stdout.match(/(?:^|\s)v?([0-9]+\.[0-9]+\.[0-9]+)(?:\s|$)/)?.[1];
   if(version!==openCodeV2Contract.version)throw Error("The lab requires the pinned OpenCode candidate.");
   child=spawn(exe,["serve","--hostname","127.0.0.1","--port","0"],{cwd:workspace,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
   child.stderr.resume();
   const origin=await waitForEngineReady(child,{timeout:20_000});
   child.stdout.resume();
   const transport=createOpenCodeV2LabTransport({origin,password,workspace,signal:lifetime.signal});
   const health=await transport.request("/api/info");
   if(health.status!==200||!health.data||typeof health.data!=="object"||Array.isArray(health.data))
     throw Error("The isolated server failed its OpenCode 2 handshake.");
   return await callback(Object.freeze({...transport,version,workspace,...(legacySnapshot===undefined?{}:{isolatedDatabase})}));
 }finally{
   lifetime.abort();
   if(child&&child.exitCode===null&&child.signalCode===null){
     const exited=new Promise(done=>child.once("exit",done));
     child.kill();
     let timer;await Promise.race([exited,new Promise(done=>{timer=setTimeout(done,3000);})]);clearTimeout(timer);
   }
   if(!child||child.exitCode!==null||child.signalCode!==null){
     const actual=await realpath(isolate);
     if(dirname(actual)===root&&/^paasta-opencode-v2-lab-[A-Za-z0-9]+$/.test(basename(actual)))
       await rm(actual,{recursive:true,force:true,maxRetries:4,retryDelay:150});
   }
 }
}

// Bounded SSE reader for the isolated migration lab; never dispatches events as actions.
export async function* readOpenCodeV2LabEvents(body){
 if(!body?.getReader)throw Error("OpenCode 2 event body is not readable.");
 const reader=body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 const maxLine=128*1024,maxEvents=96,maxTotal=2*1024*1024;
 let text="",lines=[],size=0,total=0,count=0;
 try{
   for(;;){
     const {value,done}=await reader.read();
     if(done){decoder.decode();return;}
     total+=value.byteLength;if(total>maxTotal)throw Error("OpenCode 2 event probe exceeded its bounded byte limit.");
     text+=decoder.decode(value,{stream:true});
     let end;
     while((end=text.indexOf("\n"))!==-1){
       if(end>maxLine)throw Error("OpenCode 2 event line exceeded its limit.");
       let line=text.slice(0,end);text=text.slice(end+1);
       if(line.endsWith("\r"))line=line.slice(0,-1);
       if(!line){
         if(lines.length){
           const data=lines.join("\n");lines=[];size=0;
           if(++count>maxEvents)throw Error("OpenCode 2 event probe exceeded its maximum event count.");
           let value;try{value=JSON.parse(data);}catch{throw Error("OpenCode 2 sent an invalid event envelope.");}
           if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid OpenCode 2 event envelope shape.");
           yield value;
         }
       }else if(line.startsWith("data:")){
         const data=line.slice(5).replace(/^ /,"");
         size+=data.length+1;if(size>maxLine)throw Error("OpenCode 2 event frame exceeded its limit.");
         lines.push(data);
       }
     }
     if(text.length>maxLine)throw Error("OpenCode 2 event line exceeded its limit.");
   }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
