import {spawn} from "node:child_process";
import {createConnection} from "node:net";
import {randomBytes} from "node:crypto";
import {readdir,realpath,readFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {readPrivate,stateHome} from "./account.mjs";
import {workspaceKey,normalizedPath} from "./runtime.mjs";
import {runtimeRevision} from "./runtime-revision.mjs";
import {newer} from "./updates.mjs";
import {localEngineVersion,desktopBrokerMismatch,legacyLocalEngine} from "./local-engine.mjs";

function valid(connection){
  try{const url=new URL(connection.url);return url.protocol==="http:"&&url.hostname==="127.0.0.1"&&!!url.port&&!url.username&&!url.password&&url.pathname==="/"&&!url.search&&!url.hash&&/^[A-Za-z0-9_-]{43}$/.test(connection.capability);}catch{return false;}
}
async function call(connection,path,lease,{nativeClient=false}={}){
  const response=await fetch(connection.url+"/api/"+path,{method:"POST",headers:{Authorization:"Bearer "+connection.capability,
    ...(lease?{"X-PaastaCode-Update":lease}:{}),...(nativeClient?{"X-PaastaCode-Native-Client":"1"}:{})},redirect:"error",signal:AbortSignal.timeout(55000)});
  const result=await response.json();if(!response.ok||result?.ok!==true)throw Object.assign(new Error(result?.error||"اجرای پروژه آماده نشد."),{updateReason:result?.code==="native-client"?"native-client":null});return result;
}
const leaseForUpdate=()=>randomBytes(24).toString("base64url");
async function connectionFor(workspace){
  const saved=await readPrivate(join(stateHome,"workspace-"+workspaceKey(workspace)+".json"));
  if(!valid(saved))return null;
  try{
    const options={headers:{Authorization:"Bearer "+saved.capability}};
    const response=await fetch(saved.url+"/api/runtime",{...options,signal:AbortSignal.timeout(2000)});
    if(response.ok){const info=await response.json();return {...saved,version:info.version,revision:info.revision,engineVersion:info.engineVersion||"1.19.0",auraCanary:info.auraCanary===true,evolutionCanary:info.evolutionCanary===true};}
    if(![400,404].includes(response.status))return null;
    const legacy=await fetch(saved.url+"/api/state",{...options,signal:AbortSignal.timeout(4000)});
    return legacy.ok?saved:null;
  }catch{return null;}
}
function pidStillExists(pid){
  if(!Number.isSafeInteger(pid)||pid<1)return true;
  try{process.kill(pid,0);return true;}catch(error){return error?.code!=="ESRCH";}
}
function brokerSocket(connection){
  return new Promise(resolve=>{
    const url=new URL(connection.url),socket=createConnection({host:"127.0.0.1",port:Number(url.port)});
    const done=value=>{socket.destroy();resolve(value);};
    socket.setTimeout(800,()=>done("unconfirmed"));
    socket.once("connect",()=>done("alive"));
    socket.once("error",error=>done(error.code==="ECONNREFUSED"?"refused":"unconfirmed"));
  });
}
export async function recoverDeadWorkspace({workspace,previous}={}){
  if(!valid(previous)||previous.hosted||previous.daemon!==true)return {code:"unavailable"};
  for(let i=0;i<2;i++){
    const probe=await brokerSocket(previous);
    if(probe!=="refused")return {code:probe};
    if(pidStillExists(previous.pid))return {code:"unconfirmed"};
    if(i===0)await new Promise(resolve=>setTimeout(resolve,150));
  }
  const service=await connectWorkspace({workspace,recoveryConnection:previous});
  return {code:"recovered",service};
}
// The standard local workspace runs AURA by default. Hosted and explicitly
// disabled brokers keep their old capabilities. A process with active work
// is never interrupted by a preference or revision mismatch.
export function localAuraMode({hosted=false,env=process.env,manifest={}}={}){
  const read=(name,enabled)=>env[name]===undefined?enabled:["on","canary"].includes(String(env[name]).toLowerCase());
  const aura=localEngineVersion({hosted,env,manifest})===legacyLocalEngine&&read("PAASTACODE_AURA",!hosted);
  return {aura,evolution:aura&&!hosted&&read("PAASTACODE_AURA_EVOLUTION",true)};
}
export async function connectWorkspace({workspace=process.cwd(),hosted=false,recoveryConnection}={}){
  workspace=await realpath(resolve(workspace));let connection=await connectionFor(workspace);
  const manifest=JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8")),version=manifest.version;
  const marked=Object.hasOwn(manifest,"paastaDesktopEngine");
  const root=normalizedPath(fileURLToPath(new URL("../",import.meta.url)).replace(/app\.asar([\\/])/,"app.asar.unpacked$1")),revision=await runtimeRevision();
  const incompatible=active=>{
    if(!active?.runtimeRoot||marked&&active.hosted)return false;
    const hosted=active.hosted===true,{aura,evolution}=localAuraMode({hosted,manifest});
    return desktopBrokerMismatch(active,{root,rev:revision,engine:localEngineVersion({hosted,manifest}),aura,evolution,marked,normalize:normalizedPath,isNewer:newer,version});
  };
  if(marked&&connection?.hosted)throw new Error("This project is running in a separate hosted workspace service. Stop that service explicitly before opening the local desktop workspace.");
  const needsUpgrade=active=>!!active&&(incompatible(active)||active.version&&newer(version,active.version));
  let outdated=false,upgradeBlocked=false,upgradeReason=null;
  if(recoveryConnection&&needsUpgrade(connection))outdated=true;
  if(!recoveryConnection&&needsUpgrade(connection)){
    const old=connection;
    hosted=hosted||old.hosted;
    const lease=leaseForUpdate();let prepared=false;
    try{
      await call(old,"update/prepare",lease);prepared=true;
      await stopConnection(old,lease);connection=null;
    }catch(error){
      if(prepared)await call(old,"update/cancel",lease).catch(()=>{});
      upgradeBlocked=true;upgradeReason=error.updateReason??null;
      connection=await connectionFor(workspace);
      // Never stop a busy session just to reopen the project. Its feature list
      // gates newer assets and actions; the user can upgrade when it is idle.
      outdated=needsUpgrade(connection);
      if(!connection&&prepared)throw error;
    }
  }
  if(!connection){
    if(recoveryConnection){
      const saved=await readPrivate(join(stateHome,"workspace-"+workspaceKey(workspace)+".json"));
      if((saved&&(saved.url!==recoveryConnection.url||saved.capability!==recoveryConnection.capability))||
         pidStillExists(recoveryConnection.pid)||await brokerSocket(recoveryConnection)!=="refused")
        throw new Error("The local broker could not safely be replaced.");
    }
    const entry=fileURLToPath(new URL("../bin/workspace-daemon.mjs",import.meta.url)).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
    const mode=localAuraMode({hosted,manifest});
    const child=spawn(process.execPath,[entry,"--workspace="+workspace,...(hosted?["--hosted"]:[])],{cwd:workspace,detached:true,windowsHide:true,stdio:["ignore","ignore","ignore","ipc"],env:{...process.env,ELECTRON_RUN_AS_NODE:"1",PAASTACODE_HOME:stateHome,
      PAASTACODE_AURA:mode.aura?"on":"off",PAASTACODE_AURA_EVOLUTION:mode.evolution?"on":"off"}});
    const reasons={"missing-module":"فایل‌های لازم برای اجرای پاستاکد کامل نیستند. نسخه یا نصب برنامه را بررسی کن.",
      "workspace-permission":"پاستاکد اجازهٔ دسترسی به پوشه یا اطلاعات اجرای پروژه را ندارد.",
      "workspace-unavailable":"پوشهٔ پروژه در دسترس نیست.",
      "local-port":"درگاه اجرای محلی در دسترس نیست.",
      "startup":"موتور محلی هنگام راه‌اندازی متوقف شد."};
    let reason=null,exited=false;child.on("error",()=>{reason="startup";exited=true;});
    child.on("message",m=>{if(m?.event==="failed"&&Object.hasOwn(reasons,m.code))reason=m.code;});
    child.on("exit",()=>{exited=true;});child.unref();child.channel?.unref();
    const deadline=Date.now()+60000;
    while(Date.now()<deadline&&!connection){
      await new Promise(r=>setTimeout(r,exited?120:200));connection=await connectionFor(workspace);
      if(!connection&&(reason||exited))throw new Error(reasons[reason]||reasons.startup);
    }
    if(!connection)throw new Error("اجرای محلی تا زمان مقرر پاسخ نداد؛ پنجرهٔ دیگر پاستاکد و دسترسی پوشه را بررسی کن.");
  }
  if(hosted&&!connection.hosted)throw new Error("اجرای فعلی برای اتصال وب آماده نیست. پس از پایان کار آن را با paastacode stop ببندید و با --hosted شروع کنید.");
  if(marked&&connection.engineVersion!==manifest.paastaDesktopEngine&&!outdated)
    throw new Error("The existing workspace service does not provide the desktop engine declared by this package.");
  return {...connection,outdated,upgradeBlocked:outdated&&upgradeBlocked,upgradeReason:outdated?upgradeReason:null,launchUrl:connection.url+"/#cap="+connection.capability,
    close:async()=>{},async ensureReady({nativeClient=false}={}){
      await call(connection,"ready",undefined,{nativeClient});const saved=await readPrivate(join(stateHome,"workspace-"+workspaceKey(workspace)+".json"));
      if(!valid(saved)||saved.url!==connection.url||saved.capability!==connection.capability||!saved.engineUrl||!/^[A-Za-z0-9_-]{43}$/.test(saved.enginePassword))throw new Error("اطلاعات اجرای پروژه معتبر نیست؛ پروژه را دوباره باز کنید.");
      const engine=new URL(saved.engineUrl);if(engine.protocol!=="http:"||engine.hostname!=="127.0.0.1"||!engine.port||engine.username||engine.password||engine.pathname!=="/"||engine.search||engine.hash)throw new Error("نشانی موتور پروژه معتبر نیست.");
      return {url:saved.engineUrl,password:saved.enginePassword};
    }};
}
export async function stopWorkspace(workspace=process.cwd()){
  workspace=await realpath(resolve(workspace));const connection=await connectionFor(workspace);if(!connection)return {stopped:false};
  return stopConnection(connection);
}
async function stopConnection(connection,lease){
  await call(connection,"shutdown",lease);
  if(connection.daemon&&Number.isInteger(connection.pid)&&connection.pid>0){
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){try{process.kill(connection.pid,0);}catch(error){if(error.code==="ESRCH")return {stopped:true};throw error;}await new Promise(r=>setTimeout(r,100));}
    throw new Error("توقف هنوز کامل نشده است؛ چند لحظه بعد وضعیت پروژه را دوباره بررسی کنید.");
  }
  return {stopped:true};
}
export async function refreshAccounts(){
  const files=await readdir(stateHome).catch(()=>[]);
  for(const file of files.filter(name=>/^workspace-[a-f0-9]{24}\.json$/.test(name)).slice(0,100)){
    const connection=await readPrivate(join(stateHome,file));if(valid(connection))try{await call(connection,"account/reload");}catch{/* A closed broker cannot retain access after server-side token/key revocation. */}
  }
}

export async function prepareDesktopUpdate(runtimeRoot){
  const files=await readdir(stateHome).catch(()=>[]),connections=[];
  for(const file of files.filter(name=>/^workspace-[a-f0-9]{24}\.json$/.test(name))){
    const saved=await readPrivate(join(stateHome,file));
    if(!valid(saved)||saved.runtimeRoot!==runtimeRoot)continue;
    const active=await connectionFor(saved.workspace);if(active)connections.push(active);
  }
  const prepared=[];
  try{
    for(const connection of connections){const lease=leaseForUpdate();await call(connection,"update/prepare",lease);prepared.push([connection,lease]);}
    for(const [connection,lease] of prepared)await stopConnection(connection,lease);
  }catch(error){for(const [connection,lease] of prepared)try{await call(connection,"update/cancel",lease);}catch{}throw error;}
}
