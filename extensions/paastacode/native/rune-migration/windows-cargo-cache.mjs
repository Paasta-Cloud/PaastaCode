import {spawn} from "node:child_process";
import {createReadStream} from "node:fs";
import {lstat,open,readdir,realpath,unlink} from "node:fs/promises";
import {basename,dirname,isAbsolute,join,resolve} from "node:path";
import {createInterface} from "node:readline";
import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";

const target="x86_64-pc-windows-msvc",profile="dev-fast";
const invalid=code=>Object.assign(new Error(code),{code});
const maxElapsed=30*24*60*60*1000;

export function createCargoArtifactCounter(){
  let fresh=0,rebuilt=0,unknown=0,buildFinished=null;
  return {
    add(line){
      if(typeof line!=="string"||line.length>1024*1024||line[0]!=="{")return;
      let event;try{event=JSON.parse(line);}catch{return;}
      if(!event||typeof event!=="object"||Array.isArray(event))return;
      if(event.reason==="compiler-artifact"){
        if(event.fresh===true)fresh++;
        else if(event.fresh===false)rebuilt++;
        else unknown++;
      }else if(event.reason==="build-finished"&&typeof event.success==="boolean")buildFinished=event.success;
    },
    result(){
      const known=fresh+rebuilt;
      return {artifactMessages:{fresh,rebuilt,unknown,total:known+unknown,
        freshPercent:known?Math.round(fresh/known*10000)/100:null},buildFinished};
    }
  };
}
async function inspectJsonStream(stream){
  const count=createCargoArtifactCounter();
  for await(const line of createInterface({input:stream,crlfDelay:Infinity}))count.add(line);
  return count.result();
}
function report(mode,result,elapsedMs,{offline=null,stageCacheReused=null,cargoExitCode=null,created=null}={}){
  return {schema:1,mode,target:mode==="build"?target:null,profile:mode==="build"?profile:null,offline,stageCacheReused,elapsedMs,
    ...result,cargoExitCode,timingsHtml:{requested:mode==="build",created},
    ok:result.buildFinished===true&&(mode!=="build"||cargoExitCode===0)};
}
async function exactChild(parent,name,type){
  const nominal=join(parent,name),stat=await lstat(nominal).catch(()=>{throw invalid("invalid-stage-layout");});
  const real=await realpath(nominal).catch(()=>{throw invalid("invalid-stage-layout");});
  if(dirname(real)!==parent||basename(real)!==name||stat.isSymbolicLink()||
     !(type==="dir"?stat.isDirectory():stat.isFile()))throw invalid("invalid-stage-layout");
  return real;
}
export async function inspectCargoJson(path,{elapsedMs=null}={}){
  if(typeof path!=="string"||!isAbsolute(path))throw invalid("absolute-json-path-required");
  if(elapsedMs!==null&&(!Number.isSafeInteger(elapsedMs)||elapsedMs<0||elapsedMs>maxElapsed))throw invalid("invalid-elapsed-ms");
  const file=await lstat(path);
  if(!file.isFile()||file.isSymbolicLink()||file.size>512*1024*1024)throw invalid("invalid-cargo-json");
  return report("parse",await inspectJsonStream(createReadStream(path)),elapsedMs);
}

export async function resolveWindowsBuild(stage,offline){
  if(typeof stage!=="string"||!isAbsolute(stage))throw invalid("absolute-stage-path-required");
  const stat=await lstat(stage);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw invalid("invalid-stage-layout");
  const root=await realpath(stage);
  const crate=await exactChild(await exactChild(await exactChild(root,"opencode-2.6.4","dir"),"packages","dir"),"desktop","dir");
  await exactChild(crate,"Cargo.lock","file");
  await exactChild(crate,"Cargo.toml","file");
  const cargoHome=await exactChild(root,"cargo-home","dir");
  const targetDir=await exactChild(root,"target-win64","dir");
  // No deletion, permission changes, installs, cache warmup or redirection to the original profile.
  return {root,crate,cargoHome,targetDir,
    args:["+stable","build","--locked","--timings","--message-format=json","--target",target,"--profile",profile,
      "-p","opencode-desktop","--no-default-features","--features","knobs,embed-plugins","--jobs","2",...(offline?["--offline"]:[])]};
}
async function timingFiles(root){
  const nominal=join(root,"cargo-timings");
  const stat=await lstat(nominal).catch(()=>null);
  if(!stat)return new Map();
  if(!stat.isDirectory()||stat.isSymbolicLink()||await realpath(nominal)!==nominal)throw invalid("invalid-timings-directory");
  const found=new Map();
  for(const name of await readdir(nominal)){
    if(!/^cargo-timing(?:-[-0-9TZ]+)?\.html$/.test(name))continue;
    const info=await lstat(join(nominal,name));
    if(info.isFile()&&!info.isSymbolicLink())found.set(name,[info.mtimeMs,info.size].join(":"));
  }
  return found;
}
function windowsBuildEnvironment(plan){
  const inherited={...process.env};
  for(const key of Object.keys(inherited)){
    if(/^(path|lib|include|vctoolsinstalldir|vslang|cargo_home|cargo_target_dir|opencode_rune_(version|window_title|build_channel|commit|bundle_i18n|embed_plugins))$/i.test(key))
      delete inherited[key];
  }
  const msvc=join(plan.root,"msvc-portable"),kits=join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Windows Kits","10");
  const sdk="10.0.26100.0";
  const sdkInc=join(kits,"Include",sdk),sdkLib=join(kits,"Lib",sdk);
  return {...inherited,CARGO_HOME:plan.cargoHome,CARGO_TARGET_DIR:plan.targetDir,
    PATH:[join(msvc,"bin","Hostx64","x64"),join(kits,"bin",sdk,"x64"),process.env.PATH||""].join(";"),
    LIB:[join(msvc,"lib","x64"),join(sdkLib,"um","x64"),join(sdkLib,"ucrt","x64")].join(";"),
    INCLUDE:[join(msvc,"include"),join(sdkInc,"shared"),join(sdkInc,"um"),join(sdkInc,"ucrt")].join(";"),
    VSLANG:"1033",VCToolsInstallDir:msvc,OPENCODE_RUNE_EMBED_PLUGINS:"1",OPENCODE_RUNE_BUNDLE_I18N:"1",
    OPENCODE_RUNE_BUILD_CHANNEL:"local",OPENCODE_RUNE_WINDOW_TITLE:"PaastaCode Rune Candidate",
    OPENCODE_RUNE_COMMIT:"a448ad5c1c124f63b3395a2099a9f19269282247"};
}
function cargoChild(plan){
  const child=spawn("cargo",plan.args,{cwd:plan.crate,shell:false,windowsHide:true,
    env:windowsBuildEnvironment(plan),stdio:["ignore","pipe","ignore"]});
  return {child,finished:new Promise((ok,reject)=>{
    child.once("error",()=>reject(invalid("cargo-spawn-failed")));
    child.once("close",code=>ok(code));
  })};
}
export async function runWindowsCacheBuild(stage,{offline=false}={}){
  if(process.platform!=="win32")throw invalid("windows-only");
  const plan=await resolveWindowsBuild(stage,offline);
  const leasePath=join(plan.root,".paasta-cargo-cache-runner.lock");
  const lease=await open(leasePath,"wx").catch(error=>{
    if(error.code==="EEXIST")throw invalid("stage-runner-already-active");
    throw error;
  });
  try{
    const before=await timingFiles(plan.targetDir),started=performance.now();
    const {child,finished}=cargoChild(plan);
    const [result,cargoExitCode]=await Promise.all([inspectJsonStream(child.stdout),finished]);
    const elapsedMs=Math.round(performance.now()-started);
    const after=await timingFiles(plan.targetDir);
    let created=false;
    for(const [name,value] of after)if(before.get(name)!==value){created=true;break;}
    return report("build",result,elapsedMs,{offline,stageCacheReused:true,cargoExitCode,created});
  }finally{await lease.close();await unlink(leasePath);}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const [mode,path,flag,value,...extra]=process.argv.slice(2);
    if(!path||extra.length)throw invalid("invalid-arguments");
    let result;
    if(mode==="--parse-json"&&(flag===undefined||flag==="--elapsed-ms"&&/^\d{1,12}$/.test(value??""))){
      result=await inspectCargoJson(path,{elapsedMs:flag?Number(value):null});
    }else if(mode==="--build"&&(flag===undefined||flag==="--offline")&&value===undefined){
      result=await runWindowsCacheBuild(path,{offline:flag==="--offline"});
    }else throw invalid("invalid-arguments");
    console.log(JSON.stringify(result));
    if(!result.ok)process.exitCode=1;
  }catch(error){
    const code=typeof error?.code==="string"&&/^[a-z-]{2,56}$/.test(error.code)?error.code:"cache-runner-failed";
    console.error(JSON.stringify({schema:1,ok:false,code}));
    process.exitCode=1;
  }
}
