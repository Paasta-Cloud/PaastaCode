import {spawn} from "node:child_process";
import {createHash,randomBytes} from "node:crypto";
import {lstat,realpath,readFile,mkdtemp,rmdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,dirname,basename} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
export const backendPreviewRecipe="windows-venv-asgi-server";
const outcome=code=>({code:"backend-preview-"+code});
const sessionID=/^ses_[A-Za-z0-9]{1,120}$/;
const within=(a,b)=>a.toLowerCase()===b.toLowerCase();
const sig=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(":");
const bootstrap=String.raw`
import os,socket,sys,threading
def stop_when_owner_closes():
    try:
        sys.stdin.buffer.read(1)
    finally:
        os._exit(0)
threading.Thread(target=stop_when_owner_closes,daemon=True).start()
proof=sys.argv.pop()
root=sys.argv.pop()
sys.argv=["backend-preview"]
try:
    import uvicorn
except ImportError:
    print("PAASTA_PREVIEW_DEPENDENCY",flush=True)
    raise SystemExit(2)
sys.path.insert(0,root)
from server import app as project_app
async def wrapped(scope,receive,send):
    async def marked(event):
        if event.get("type")=="http.response.start":
            headers=[(k,v) for k,v in event.get("headers",[]) if k.lower()!=b"x-paasta-owned-preview"]
            event={**event,"headers":[*headers,(b"x-paasta-owned-preview",proof.encode("ascii"))]}
        await send(event)
    await project_app(scope,receive,marked)
sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
    sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
sock.bind(("127.0.0.1",0))
sock.listen(32)
print("PAASTA_PREVIEW_PORT:"+str(sock.getsockname()[1]),flush=True)
uvicorn.Server(uvicorn.Config(wrapped,host="127.0.0.1",port=sock.getsockname()[1],
    access_log=False,log_config=None,reload=False,workers=1)).run(sockets=[sock])
`;
async function canonicalPart(parent,name,wantDirectory){
 const path=join(parent,name),stat=await lstat(path);
 if(stat.isSymbolicLink()||!(wantDirectory?stat.isDirectory():stat.isFile()&&stat.nlink===1)||!within(await realpath(path),path))
   throw Error("noncanonical");
 return {path,stat};
}
async function inspect(workspace){
 const root=await realpath(resolve(workspace)),source=await canonicalPart(root,"server.py",false);
 const venv=await canonicalPart(root,".venv",true),scripts=await canonicalPart(venv.path,"Scripts",true);
 const python=await canonicalPart(scripts.path,"python.exe",false),config=await canonicalPart(venv.path,"pyvenv.cfg",false);
 if(!source.stat.size||source.stat.size>2*1024*1024||!python.stat.size||python.stat.size>20*1024*1024||config.stat.size>8192)throw Error("unsupported");
 const files=[source,python,config];
 const fingerprints=await Promise.all(files.map(async file=>{
   const bytes=await readFile(file.path);const after=await lstat(file.path);
   if(sig(after)!==sig(file.stat)||after.isSymbolicLink()||bytes.length!==after.size)throw Error("changed");
   return createHash("sha256").update(bytes).digest("hex");
 }));
 return {root,python:python.path,identity:JSON.stringify([root,python.path,venv.stat.dev,venv.stat.ino,scripts.stat.dev,scripts.stat.ino,...fingerprints])};
}
function envFor(home){
 const allowed={PATH:join(process.env.SystemRoot||"C:/Windows","System32"),HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,TMP:home,TEMP:home};
 for(const name of ["SystemRoot","SystemDrive","WINDIR","COMSPEC","PATHEXT","NUMBER_OF_PROCESSORS"])if(process.env[name])allowed[name]=process.env[name];
 return allowed;
}
function still(scope){return !scope.signal?.aborted&&scope.current()===true;}
function alive(child){return child&&child.exitCode===null&&child.signalCode===null;}
async function end(child){
 if(!alive(child))return;
 let timeout,onExit;
 try{
  const done=new Promise(resolve=>{
    onExit=()=>resolve();child.once("exit",onExit);timeout=setTimeout(resolve,3000);timeout.unref();
  });
  child.stdin?.end();
  await Promise.race([done,delay(800)]);
  if(alive(child)){child.kill();await done;}
 }finally{clearTimeout(timeout);child.removeListener("exit",onExit);}
}
async function clearHome(home){
 if(home&&dirname(home)===await realpath(tmpdir()).catch(()=>null)&&/^paasta-asgi-preview-/.test(basename(home)))
   await rmdir(home).catch(()=>{});
}
async function probe(url,proof,signal){
 const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(600)]):AbortSignal.timeout(600);
 const response=await fetch(url+"/api/status",{signal:requestSignal,redirect:"error",cache:"no-store"});
 if(!response.ok||response.headers.get("x-paasta-owned-preview")!==proof||
    !/^application\/json(?:;|$)/i.test(response.headers.get("content-type")||"")){
   await response.body?.cancel();return false;
 }
 const reader=response.body?.getReader(),chunks=[];let size=0;
 if(!reader)return false;
 try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
     if(size>8192){await reader.cancel();return false;}chunks.push(value);}
   return JSON.parse(Buffer.concat(chunks).toString("utf8"))?.ok===true;
 }finally{reader.releaseLock();}
}
export function createManagedBackendPreview({enabled=process.platform==="win32",ttlMs=15*60*1000,startTimeoutMs=14000,now=Date.now}={}){
 const previews=new Map();
 let current,busy=false,closed=false;
 const same=(scope,row)=>!!row&&row.owner===scope.owner&&row.revision===scope.revision&&row.session===scope.session&&row.workspace===scope.workspace;
 function clear(){for(const [id,row] of previews)if(row.expiresAt<=now())previews.delete(id);}
 async function stopInternal(record){
   if(!record)return;
   if(current===record)current=undefined;
   clearTimeout(record.timer);await end(record.child);await clearHome(record.home);
 }
 async function preview(scope){
   if(!enabled)return outcome("unsupported");
   if(closed||!sessionID.test(scope.session)||!still(scope))return outcome("cancelled");
   const inspected=await inspect(scope.workspace).catch(()=>null);
   if(!inspected)return outcome("recipe-unavailable");
   if(!still(scope)||closed)return outcome("cancelled");
   clear();
   for(const [id,row] of previews)if(same(scope,row))previews.delete(id);
   if(previews.size>=8)return outcome("busy");
   const ticket="backend_"+randomBytes(16).toString("hex"),expiresAt=now()+3*60*1000;
   previews.set(ticket,{owner:scope.owner,revision:scope.revision,session:scope.session,workspace:scope.workspace,inspected,expiresAt});
   return {...outcome("review"),ticket,expiresAt,recipe:backendPreviewRecipe,interpreter:inspected.python,
     entry:"server.py:app",command:'"<workspace>\\.venv\\Scripts\\python.exe" -I -B -c "<fixed PaastaCode Uvicorn launcher>"',
     readiness:"GET /api/status -> JSON ok:true",bind:"127.0.0.1 (an available port selected at startup)"};
 }
 async function start(scope,{ticket,confirmed}={}){
   if(!enabled)return outcome("unsupported");
   if(closed||!still(scope))return outcome("cancelled");
   if(confirmed!==true||!/^backend_[a-f0-9]{32}$/.test(ticket??""))return outcome("approval-required");
   clear();
   const approval=previews.get(ticket);
   if(!same(scope,approval))return outcome("review-unavailable");
   if(busy||current)return outcome("busy");
   previews.delete(ticket);busy=true;
   let child,home,created=false;
   try{
     const fresh=await inspect(scope.workspace).catch(()=>null);
     if(!fresh||fresh.identity!==approval.inspected.identity)return outcome("recipe-changed");
     if(!still(scope)||closed)return outcome("cancelled");
     home=await mkdtemp(join(await realpath(tmpdir()),"paasta-asgi-preview-"));
     const proof=randomBytes(24).toString("base64url");
     child=spawn(fresh.python,["-I","-B","-c",bootstrap,fresh.root,proof],{cwd:fresh.root,env:envFor(home),windowsHide:true,shell:false,stdio:["pipe","pipe","ignore"]});
     child.stdin.on("error",()=>{});
     let port,fail;
     child.once("error",()=>{fail="process-failed";});child.once("exit",()=>{fail??="process-failed";});
     let line="",budget=4096;
     child.stdout.on("data",chunk=>{
       if(port||budget<=0)return;
       const sample=chunk.subarray(0,budget);budget-=sample.length;line+=sample.toString("utf8");
       const marker=/(?:^|\r?\n)PAASTA_PREVIEW_PORT:([0-9]{1,5})(?:\r?\n)/.exec(line);
       if(marker&&Number(marker[1])>=1024&&Number(marker[1])<=65535)port=Number(marker[1]);
       if(line.includes("PAASTA_PREVIEW_DEPENDENCY"))fail="dependency-unavailable";
     });
     child.stdout.resume();
     const deadline=now()+startTimeoutMs;
     while(now()<deadline&&!fail&&still(scope)&&!closed){
       if(port&&alive(child)){
         const endpoint="http://127.0.0.1:"+port;
         if(await probe(endpoint,proof,scope.signal).catch(()=>false)&&alive(child)&&!fail&&still(scope)&&!closed){
           const record={owner:scope.owner,revision:scope.revision,workspace:scope.workspace,session:scope.session,child,home,proof,url:endpoint+"/"};
           record.timer=setTimeout(()=>void stopInternal(record),ttlMs);record.timer.unref();
           child.once("exit",()=>void stopInternal(record));current=record;created=true;
           return {...outcome("ready"),url:record.url};
         }
       }
       await delay(50);
     }
     return outcome(!still(scope)||closed?"cancelled":fail||"not-ready");
   }catch{return outcome(still(scope)&&!closed?"process-failed":"cancelled");}
   finally{if(!created){await end(child);await clearHome(home);}busy=false;}
 }
 async function stop(scope){
   if(!still(scope)||closed)return outcome("cancelled");
   if(busy)return outcome("busy");
   if(!same(scope,current))return outcome("no-active");
   busy=true;
   try{
     const record=current;await stopInternal(record);
     if(alive(record.child)){current=record;return outcome("stop-failed");}
     return {...outcome("stopped"),url:record.url};
   }finally{busy=false;}
 }
 function status(scope){return same(scope,current)&&alive(current.child)?{...outcome("ready"),url:current.url}:outcome("no-active");}
 async function close(){closed=true;previews.clear();await stopInternal(current);}
 async function health(scope){
   if(closed||!still(scope))return outcome("cancelled");
   const owned=current;
   if(!same(scope,owned)||!alive(owned.child))return {...outcome("no-active"),owned:false};
   const http=await probe(owned.url.slice(0,-1),owned.proof,scope.signal).catch(()=>false);
   if(closed||!still(scope)||current!==owned||!alive(owned.child))return outcome("cancelled");
   return {...outcome(http?"healthy":"degraded"),owned:true,httpReady:http};
 }
 return {preview,start,stop,status,health,close};
}