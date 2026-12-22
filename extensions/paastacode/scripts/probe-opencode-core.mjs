// Side-by-side local compatibility gate. This script never modifies engine pins or real sessions.
import {spawn,spawnSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtemp,mkdir,realpath} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {tmpdir} from "node:os";
import {waitForEngineReady} from "../src/engine-ready.mjs";

const binary=process.argv[2];
if(!binary||!isAbsolute(binary)||process.argv.length!==3){
  console.error("Usage: node scripts/probe-opencode-core.mjs <absolute-path-to-official-opencode-binary>");
  process.exit(1);
}
const exe=await realpath(binary);
const isolate=await mkdtemp(join(tmpdir(),"paasta-opencode-compat-"));
const workspace=join(isolate,"workspace");
await Promise.all([workspace,"config","data","cache","state","profile"].map(dir=>mkdir(isAbsolute(dir)?dir:join(isolate,dir),{recursive:true})));
const password=randomBytes(32).toString("base64url");
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|temp|tmp|systemdrive|number_of_processors)$/i.test(key)));
const profile=join(isolate,"profile");
Object.assign(env,{
  HOME:profile,USERPROFILE:profile,APPDATA:join(profile,"roaming"),LOCALAPPDATA:join(profile,"local"),
  XDG_CONFIG_HOME:join(isolate,"config"),XDG_DATA_HOME:join(isolate,"data"),XDG_CACHE_HOME:join(isolate,"cache"),XDG_STATE_HOME:join(isolate,"state"),
  HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
  OPENCODE_SERVER_PASSWORD:password,OPENCODE_CONFIG_CONTENT:JSON.stringify({plugin:[],autoupdate:false,share:"disabled",permission:{"*":"deny"}}),
  OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_CONFIG_PROJECT_DISABLE:"true",
  OPENCODE_DISABLE_CLAUDE_CODE:"true",OPENCODE_DISABLE_AUTOUPDATE:"true",
});
const vers=spawnSync(exe,["--version"],{cwd:workspace,env,encoding:"utf8",timeout:15_000,windowsHide:true});
const version=vers.status===0&&vers.stdout.match(/(?:^|\s)v?(\d+\.\d+\.\d+)(?:\s|$)/)?.[1];
if(!version)throw Error("Could not verify candidate version");
const child=spawn(exe,["serve","--hostname","127.0.0.1","--port","0"],{cwd:workspace,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
child.stderr.resume();
try{
 const origin=await waitForEngineReady(child,{timeout:20_000});
 child.stdout.resume();
 const check=async (path,authorized=true)=>{
  try{
   const url=new URL(path,origin);url.searchParams.set("directory",workspace);
   const response=await fetch(url,{headers:{Accept:"application/json",...(authorized?{Authorization:"Basic "+Buffer.from("opencode:"+password).toString("base64")}:{})},signal:AbortSignal.timeout(6000),redirect:"error"});
   const type=(response.headers.get("content-type")||"").split(";")[0];
   let shape=null;
   if(type==="application/json"){
     const data=await response.json().catch(()=>null);
     shape=Array.isArray(data)?"array":data&&typeof data==="object"?"object":null;
   }else await response.body?.cancel();
   return {status:response.status,type,shape};
  }catch{return {status:0,type:"unavailable",shape:null};}
 };
 const routes=["/global/health","/path","/session","/mcp","/event","/api/info","/api/session","/api/mcp"];
 const checks=Object.fromEntries(await Promise.all(routes.map(async path=>[path,await check(path)])));
 const anonymous=await check(checks["/global/health"].shape==null?"/api/session":"/session",false);
 const jsonOk=path=>checks[path].status===200&&checks[path].shape!==null;
 const legacyCompatible=["/global/health","/path","/session","/mcp"].every(jsonOk)&&checks["/event"].type==="text/event-stream"&&[401,403].includes(anonymous.status);
 // A synthetic session is created only inside the fresh candidate storage. No model is called.
 const v2Session={attempted:false,created:false,read:false,listed:false};
 if(version==="2.6.6"&&jsonOk("/api/info")&&jsonOk("/api/session")&&[401,403].includes(anonymous.status)){
   v2Session.attempted=true;
   const title="PaastaCode compatibility fixture";
   const req=async(path,method="GET",body)=>{
     const response=await fetch(new URL(path,origin),{method,headers:{Authorization:"Basic "+Buffer.from("opencode:"+password).toString("base64"),Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(6000)});
     const data=(response.headers.get("content-type")||"").startsWith("application/json")?await response.json().catch(()=>null):null;
     if(!data)await response.body?.cancel().catch(()=>{});
     return {status:response.status,data:data?.data};
   };
   try{
     const create=await req("/api/session","POST",{title});
     v2Session.createStatus=create.status;
     const id=create.data?.id;
     v2Session.created=create.status>=200&&create.status<300&&typeof id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(id)&&create.data?.title===title;
     if(v2Session.created){
       const [opened,list]=await Promise.all([req("/api/session/"+encodeURIComponent(id)),req("/api/session")]);
       v2Session.read=opened.status===200&&opened.data?.id===id&&opened.data?.title===title;
       v2Session.listed=list.status===200&&Array.isArray(list.data)&&list.data.some(row=>row?.id===id);
     }
   }catch{/* Only status/shape diagnostics are printed; candidate data remains isolated. */}
 }
 console.log(JSON.stringify({version,legacyCompatible,comparison:legacyCompatible?"legacy-contract-present":"migration-required",anonymous,checks,v2Session},null,2));
 if(!legacyCompatible)process.exitCode=2;
}finally{
 if(child.exitCode==null){const exited=new Promise(resolve=>child.once("exit",resolve));child.kill();await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,3000).unref())]);}
}
