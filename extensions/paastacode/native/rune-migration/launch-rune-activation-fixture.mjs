// Isolated UI fixture for the native activation panel. Never imports PaastaAccount,
// the existing service, live account files, an inference client or a browser opener.
import {createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,mkdir,mkdtemp,realpath,rm} from "node:fs/promises";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {basename,dirname,isAbsolute,join,normalize,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath,pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {isolatedRuneEnv} from "./smoke-native-candidate.mjs";
import {bindRuneNativePanelStdio} from "../../src/rune-native-panel-stdio.mjs";

const modes=new Set(["verified","refused","unknown"]);
const rootPrefix="paastacode-activation-ui-fixture-";
const supportedReads=new Set(["/api/model","/api/provider","/api/agent","/api/session/active","/api/experimental/automation"]);
const index="/api/session?parentID=null&archived=false&order=desc&limit=500";
const fold=p=>process.platform==="win32"?p.toLowerCase():p;
const json=(response,status,value)=>response.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}).end(JSON.stringify(value));
const pack=state=>Object.freeze({state});
const offer=()=>({state:"subscription-enable-required",subscriptionOffer:{eligible:true,sameAccountVerified:true,expiresAtMs:Date.now()+40_000}});
function nativeIndex(raw){
 const a=new URL(raw,"http://127.0.0.1"),b=new URL(index,"http://127.0.0.1");
 return a.pathname===b.pathname&&a.searchParams.size===4&&
   [...b.searchParams].every(([key,want])=>a.searchParams.getAll(key).length===1&&a.searchParams.get(key)===want);
}
export function createSyntheticActivationFixture({approved=false,scenario,isCurrent}={}){
 if(approved!==true||!modes.has(scenario)||typeof isCurrent!=="function")throw TypeError("Pick an explicitly approved synthetic activation scenario.");
 let phase="guest",loginStarts=0,browserMocks=0,attempts=0;
 let statusReads=0,accountReads=0,usageReads=0,verifiedUsageReads=0;
 const current=()=>phase!=="closed"&&isCurrent()===true;
 const activationStatus=()=>{
   if(!current())return pack("closed");
   if(phase==="eligible")return offer();
   if(phase==="configured")return pack("subscription-configured");
   if(phase==="refused")return pack("subscription-enable-failed");
   if(phase==="unknown"||phase==="enabling")return pack("subscription-enable-unverified");
   return pack("account-not-ready");
 };
 const broker=Object.freeze({
  async begin(input){
   if(!current())return pack("closed");
   if(input?.confirmed!==true)return pack("confirmation-required");
   if(phase!=="guest")return pack("already-started");
   loginStarts++;phase="await-confirmation";return {state:"browser-approval-required",userCode:"DEMO-DEMO"};
  },
  async openAuthorization(input){
   if(!current())return pack("closed");
   if(input?.confirmed!==true)return pack("confirmation-required");
   if(phase!=="await-confirmation")return pack("not-pending-browser");
   // In-memory stand-in only. No outbound browser, authorization code, fetch, or key.
   browserMocks++;phase="pending";return {state:"waiting",pollAfterMs:180};
  },
  async poll(){
   if(!current())return pack("closed");
   if(phase!=="pending")return pack("not-pending");
   phase="eligible";return offer();
  },
  async readActivationStatus(){statusReads++;return activationStatus();},
  async enableSubscription(input){
   if(!current())return pack("closed");
   if(input?.confirmed!==true)return pack("confirmation-required");
   if(attempts)return pack("already-attempted");
   if(phase!=="eligible")return pack("subscription-required");
   attempts++;phase="enabling";
   if(scenario==="unknown")await delay(60); // Bounded simulation of an ambiguous wait; no request is sent.
   if(!current())return pack("closed");
   phase=scenario==="verified"?"configured":scenario;
   return activationStatus();
  },
  close(){phase="closed";},
 });
 return Object.freeze({broker,
  readAccount:async()=>{
   accountReads++;
   return current()&&["eligible","enabling","configured","refused","unknown"].includes(phase)?
    {name:"کاربر آزمایشی",balanceToman:null}:null;
  },
  readUsage:async()=>{
   usageReads++;
   if(!current()||phase!=="configured")return null;
   verifiedUsageReads++;
   return {state:"subscription-preview-ready",dispatchEnabled:false,walletFallback:false,modelCount:0,
    quota:{burst:{total:10,used:10,remaining:0,resetAt:null,unit:"credits"},week:{total:90,used:10,remaining:80,resetAt:null,unit:"credits"},period:null},
    quotaMeta:{burstSeconds:18000,verifiedFiveHour:true}};
  },
  counts:()=>Object.freeze({loginStarts,browserMocks,attempts}),
  diagnostics:()=>Object.freeze({statusReads,accountReads,usageReads,verifiedUsageReads}),
 });
}
export async function startSyntheticActivationBootstrap({approved=false}={}){
 if(approved!==true)throw TypeError("Synthetic boot was not approved.");
 const pw=randomBytes(32).toString("base64url"),allow=Buffer.from("Basic "+Buffer.from("opencode:"+pw).toString("base64"));
 const streams=new Set();
 let closed=false;
 const emit=(r,type)=>r.write("data: "+JSON.stringify({type,data:{}})+"\n\n");
 const server=createServer({maxHeaderSize:4096,requestTimeout:6000},(req,res)=>{
  const raw=Buffer.from(req.headers.authorization||"");
  if(raw.length!==allow.length||!timingSafeEqual(raw,allow))return json(res,401,{_tag:"FixtureUnauthorized"});
  if(req.method!=="GET"||req.headers.origin!==undefined||req.headers["content-length"]||req.headers["transfer-encoding"])
   return json(res,405,{_tag:"FixtureReadOnly"});
  if(closed)return json(res,503,{_tag:"FixtureClosed"});
  const path=req.url;
  if(typeof path!=="string"||!path.startsWith("/api/")||path.length>160)return json(res,404,{_tag:"NotInFixture"});
  if(path==="/api/info")return json(res,200,{data:{version:"2.6.4"}});
  if(path==="/api/project"||path==="/api/project?archived=false")return json(res,200,[]);
  if(path==="/api/config")return json(res,200,{data:{}});
  if(supportedReads.has(path))return json(res,200,{data:[]});
  if(nativeIndex(path))return json(res,200,{data:[],cursor:{next:null}});
  if(path==="/api/event"){
   if(streams.size>=3)return json(res,429,{_tag:"FixtureStreamLimit"});
   res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-store"});
   emit(res,"server.connected");streams.add(res);res.on("close",()=>streams.delete(res));return;
  }
  return json(res,404,{_tag:"NotInFixture"});
 });
 await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok);});
 const url="http://127.0.0.1:"+server.address().port;
 const heartbeat=setInterval(()=>{for(const res of streams)emit(res,"server.heartbeat");},9000);heartbeat.unref();
 return Object.freeze({url,
  nativeArgs:()=>Object.freeze(["--server",url,"--no-local-server","--no-plugins","--paasta-brand","--paasta-sessions-sidebar","--language","fa","--paasta-native-panel-ipc"]),
  nativeEnvironment(){if(closed)throw Error("Fixture is closed.");return {OPENCODE_SERVER_PASSWORD:pw};},
  async close(){
   if(closed)return;
   closed=true;clearInterval(heartbeat);for(const stream of streams)stream.end();server.closeAllConnections();
   await new Promise(r=>server.close(r));
  },
 });
}
async function verifiedCandidate(path,sha256){
 if(!isAbsolute(path??"")||! /^opencode-desktop\.exe$/i.test(basename(path))||! /^[a-f0-9]{64}$/i.test(sha256??""))
   throw Error("Provide an independently verified staged opencode-desktop.exe and SHA-256.");
 const s=await lstat(path),real=await realpath(path);
 if(!s.isFile()||s.isSymbolicLink()||s.size<1024||s.size>2*1024*1024*1024||fold(real)!==fold(normalize(path)))
   throw Error("Unexpected native candidate path.");
 const hash=createHash("sha256");for await(const chunk of createReadStream(real))hash.update(chunk);
 if(hash.digest("hex")!==sha256.toLowerCase())throw Error("Candidate digest does not match.");
 return real;
}
// Only root/operator explicitly launches a pinned graphical candidate, with
// a scratch profile and this inert fixture. Importing/testing never starts it.
export async function launchSyntheticActivationFixture({approved=false,scenario,candidate,sha256}={}){
 if(approved!==true||process.platform!=="win32"||!modes.has(scenario))throw Error("Explicit Windows synthetic activation fixture required.");
 const exe=await verifiedCandidate(candidate,sha256);
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,rootPrefix)));
 let stage,pipe,child,alive=true,childDone=Promise.resolve();
 const quit=()=>{alive=false;pipe?.close();if(child?.exitCode===null&&child?.signalCode===null)child.kill();};
 try{
  const env=isolatedRuneEnv(join(root,"profile"));
  for(const key of ["HOME","APPDATA","LOCALAPPDATA","XDG_CONFIG_HOME","XDG_DATA_HOME","XDG_STATE_HOME","XDG_CACHE_HOME","OPENCODE_CONFIG_DIR","TEMP"])
    await mkdir(env[key],{recursive:true});
  stage=await startSyntheticActivationBootstrap({approved:true});
  const fixture=createSyntheticActivationFixture({approved:true,scenario,isCurrent:()=>alive});
  child=spawn(exe,stage.nativeArgs(),{cwd:root,env:{...env,...stage.nativeEnvironment()},shell:false,windowsHide:false,stdio:["pipe","pipe","ignore"]});
  childDone=new Promise((ok,fail)=>{child.once("error",fail);child.once("close",ok);});childDone.catch(()=>{});
  pipe=bindRuneNativePanelStdio({fromChild:child.stdout,toChild:child.stdin,broker:fixture.broker,
    readAccount:fixture.readAccount,readUsage:fixture.readUsage,isCurrent:()=>alive&&child.exitCode===null&&child.signalCode===null});
  process.once("SIGINT",quit);process.once("SIGTERM",quit);
  const exit=await childDone;
  if(exit!==0&&alive)throw Error("Native synthetic fixture exited unexpectedly.");
  return Object.freeze({syntheticOnly:true,scenario,counts:fixture.counts(),diagnostics:fixture.diagnostics()});
 }finally{
  quit();process.off("SIGINT",quit);process.off("SIGTERM",quit);await childDone.catch(()=>{});
  await stage?.close();
  if(dirname(root)===base&&basename(root).startsWith(rootPrefix)&&root===await realpath(root).catch(()=>null))
    await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:120});
 }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [flag,scenario,candidate,sha256,...extra]=process.argv.slice(2);
 if(flag!=="--opt-in-synthetic"||!modes.has(scenario)||extra.length||!candidate||!sha256){
  console.error("Usage: node "+basename(fileURLToPath(import.meta.url))+" --opt-in-synthetic <verified|refused|unknown> <absolute exe> <SHA256>");
  process.exitCode=2;
 }else try{console.log(JSON.stringify(await launchSyntheticActivationFixture({approved:true,scenario,candidate,sha256})));}
 catch{console.error("Synthetic native activation fixture could not start.");process.exitCode=1;}
}

