// Synthetic isolated Paasta/Rune native history fixture. No binary launch or account load.
import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {lstat,mkdir,readdir,realpath} from "node:fs/promises";
import {basename,isAbsolute,join,normalize} from "node:path";
import {createRuneLegacySessionPreview} from "../../src/rune-legacy-session-preview.mjs";
import {isRuneReadIndexRequest} from "../../src/rune-read-index.mjs";

export const sessionFixturePrefix="paastacode-rune-session-fixture-";
export const fixtureSession="ses_fixtureReading";
const projectId="fixture-rune-read-project";
const minute=60_000;
const t0=1_800_000_000_000;
const paths=new Set(["/api/model","/api/provider","/api/agent","/api/experimental/automation","/api/session/active"]);
const index="/api/session?parentID=null&archived=false&order=desc&limit=500";
const fold=p=>process.platform==="win32"?normalize(p).toLowerCase():normalize(p);
const no=()=>{throw Error("A fresh empty synthetic Rune session profile is required.");};
const json=(res,status,value)=>res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}).end(JSON.stringify(value));
function syntheticFixture(workspace){
 const root={id:fixtureSession,directory:workspace,title:"گفت‌وگوی آزمایشی",time:{created:t0,updated:t0+minute}};
 const data=[
  {info:{id:"msg_fixtureAsk",sessionID:root.id,role:"user",time:{created:t0}},parts:[{type:"text",text:"این گفت‌وگو فقط برای تست بازشدن تاریخچه است."}]},
  {info:{id:"msg_fixtureReply",sessionID:root.id,role:"assistant",time:{created:t0+1,completed:t0+minute}},
   parts:[{type:"text",text:"تاریخچهٔ ساختگی قابل بازخوانی است. چیزی ارسال نشده است."}]},
 ];
 return Object.freeze({root,data,project:{id:projectId,name:"پروژهٔ آزمایشی",canonical:workspace,sandboxes:[],
  time:{created:t0,updated:t0+minute,active:t0+minute}}});
}

export async function startRuneSessionReadFixture({approved=false,profile,signal}={}){
 if(approved!==true||typeof profile!=="string"||!isAbsolute(profile)||!basename(profile).startsWith(sessionFixturePrefix)||signal?.aborted)no();
 const clean=await realpath(profile),stat=await lstat(profile);
 if(fold(clean)!==fold(profile)||!stat.isDirectory()||stat.isSymbolicLink()||(await readdir(clean)).length)no();
 const home=join(clean,"state"),workspace=join(clean,"workspace");
 if(!process.env.PAASTACODE_HOME||fold(process.env.PAASTACODE_HOME)!==fold(home))no();
 const {stateHome}=await import("../../src/account.mjs");
 if(fold(stateHome)!==fold(home))no();
 await mkdir(workspace,{mode:0o700});
 const fixture=syntheticFixture(workspace);
 const denied=async()=>{throw Object.assign(Error("No action is enabled in the synthetic history fixture."),{status:403});};
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture-only",aiKey:"fixture-only"},
  async context(){return {account:{id:"synthetic-history-fixture",tenantId:"synthetic-history-fixture"},coding:{mode:"subscription",active:true},features:{},models:[]};},
  request:denied};
 const runtime={restricted:true,url:"http://127.0.0.1:1",async stop(){},async call(path,opts){
  if(opts?.method&&opts.method!=="GET")return denied();
  if(path==="/session")return [fixture.root];
  if(path==="/session/"+fixture.root.id)return fixture.root;
  if(path==="/session/"+fixture.root.id+"/message")return fixture.data;
  return denied();
 }};
 const {startServer}=await import("../../src/server.mjs");
 const app=await startServer({workspace,account,runtime,runeReadIndexEnabled:true,auraCanary:false,evolutionCanary:false,
  teamWalletFetch:denied,teamDraftFetch:denied,evolutionReviewFetch:denied,qaReviewFetch:denied,
  publicCalculatorFetch:denied,vibeFarsiFetch:denied,messengerFetch:denied});
 let listener,alive=true,preview,timer;
 const streams=new Set();
 const emit=(res,type)=>res.write("data: "+JSON.stringify({type,data:{}})+"\n\n");
 const access=randomBytes(32).toString("base64url");
 const basic=Buffer.from("Basic "+Buffer.from("opencode:"+access).toString("base64"));
 const current=()=>alive&&!signal?.aborted;
 async function close(){
  if(!alive)return;
  alive=false;preview?.close();clearInterval(timer);signal?.removeEventListener("abort",stop);
  for(const res of streams)res.end();
  if(listener?.listening){listener.closeAllConnections();await new Promise(r=>listener.close(r));}
  await app.close();
 }
 const stop=()=>void close().catch(()=>{});
 try{
  preview=createRuneLegacySessionPreview({app,workspace,approvedSessions:[fixtureSession],isCurrent:current});
  listener=createServer({maxHeaderSize:4096,requestTimeout:6000},async(req,res)=>{
   const raw=Buffer.from(req.headers.authorization||"");
   if(raw.length!==basic.length||!timingSafeEqual(raw,basic))return json(res,401,{_tag:"Unauthorized"});
   if(req.method!=="GET"||req.headers.origin!==undefined||req.headers["content-length"]||req.headers["transfer-encoding"])
    return json(res,405,{_tag:"FixtureReadOnly"});
   if(!current())return json(res,503,{_tag:"FixtureClosed"});
   if(typeof req.url!=="string"||!req.url.startsWith("/api/")||req.url.length>220)return json(res,404,{_tag:"NotInFixture"});
   try{
    const url=new URL(req.url,"http://127.0.0.1");
    if(url.pathname==="/api/project"&&(!url.search||url.search==="?archived=false"))return json(res,200,[fixture.project]);
    if(req.url==="/api/info")return json(res,200,{data:{version:"2.6.4"}});
    if(req.url==="/api/location")return json(res,200,{data:{directory:workspace,project:{id:projectId,directory:workspace,canonical:workspace}}});
    if(req.url==="/api/config")return json(res,200,{data:{}});
    if(paths.has(req.url))return json(res,200,{data:[]});
    if(req.url==="/api/event"){
     if(streams.size>=3)return json(res,429,{_tag:"TooManyStreams"});
     res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-store"});
     emit(res,"server.connected");streams.add(res);res.on("close",()=>streams.delete(res));return;
    }
    if(isRuneReadIndexRequest({method:req.method,url})){
     const response=await fetch(app.url+index,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4500),
      headers:{Authorization:"Bearer "+app.capability}});
     if(response.status!==200){await response.body?.cancel().catch(()=>{});return json(res,503,{_tag:"FixtureIndexUnavailable"});}
     const payload=await response.json();
     if(!current()||!Array.isArray(payload.data)||payload.data.length!==1||payload.data[0]?.id!==fixtureSession)return json(res,503,{_tag:"FixtureIndexUnavailable"});
     const row=payload.data[0];
     return json(res,200,{data:[{id:row.id,title:row.title,projectID:projectId,location:row.location,time:row.time}],cursor:{next:null}});
    }
    const result=await preview.request({method:req.method,url});
    if(!current())return json(res,503,{_tag:"FixtureClosed"});
    if(result?.status===200&&url.pathname==="/api/session/"+fixtureSession)
      return json(res,200,{data:{...result.body.data,projectID:projectId}});
    return result?json(res,result.status,result.body):json(res,404,{_tag:"NotInFixture"});
   }catch{return json(res,503,{_tag:"FixtureUnavailable"});}
  });
  const state=await fetch(app.url+"/api/state",{method:"GET",redirect:"error",signal:AbortSignal.timeout(4500),
   headers:{Authorization:"Bearer "+app.capability}});
  if(state.status!==200)throw Error("Synthetic Paasta state not ready");
  await state.body?.cancel();
  if(!current())throw Error("Synthetic fixture cancelled");
  await new Promise((ok,fail)=>{listener.once("error",fail);listener.listen(0,"127.0.0.1",ok);});
  if(!current())throw Error("Synthetic fixture cancelled");
  timer=setInterval(()=>{for(const res of streams)emit(res,"server.heartbeat");},9000);timer.unref();
  signal?.addEventListener("abort",stop,{once:true});
  const url="http://127.0.0.1:"+listener.address().port;
  return Object.freeze({url,workspace,definition:Object.freeze({syntheticOnly:true,readOnly:true,dispatchEnabled:false,sessionCount:1}),
   nativeArgs:()=>Object.freeze(["--server",url,"--no-local-server","--no-plugins","--language","fa"]),
   nativeEnvironment(){if(!current())throw Error("Synthetic fixture closed");return {OPENCODE_SERVER_PASSWORD:access};},close});
 }catch(error){await close();throw error;}
}

