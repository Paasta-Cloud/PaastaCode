import {spawn} from "node:child_process";
import {createHash,timingSafeEqual} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,mkdtemp,mkdir,readFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {performance} from "node:perf_hooks";

const fail=code=>Object.assign(new Error(code),{code});
const pngSignature=Buffer.from("89504e470d0a1a0a","hex");
const timeout=60000;

// No inherited account, SSH, cloud, tracking, package or project variables. Windows loader may
// need SystemRoot. Upstream scene uses built-in fixtures, not a localhost user's active service.
export function isolatedRuneEnv(root,source=process.env){
  const keep=name=>Object.keys(source).find(key=>key.toLowerCase()===name.toLowerCase());
  const env={};
  for(const name of ["SystemRoot","WINDIR","SystemDrive","DISPLAY","WAYLAND_DISPLAY","LANG"]){
    const key=keep(name);if(key&&source[key])env[name]=source[key];
  }
  return {...env, HOME:root, USERPROFILE:root, APPDATA:join(root,"roaming"), LOCALAPPDATA:join(root,"local"),
    XDG_CONFIG_HOME:join(root,"config"),XDG_DATA_HOME:join(root,"data"),XDG_STATE_HOME:join(root,"state"),
    XDG_CACHE_HOME:join(root,"cache"),RUNE_DIRS_ROOT:root,OPENCODE_CONFIG_DIR:join(root,"engine-config"),
    TMPDIR:join(root,"tmp"),TMP:join(root,"tmp"),TEMP:join(root,"tmp"),OPENCODE_NO_LOCAL_SERVER:"1",
    OPENCODE_RUNE_OTEL:"0",OPENCODE_RUNE_HOLD_UPDATER_DORMANT:"1",
    HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",ALL_PROXY:"http://127.0.0.1:9",NO_PROXY:"127.0.0.1",
  };
}

export function inspectRunePng(bytes){
  if(bytes.length<57||bytes.length>16*1024*1024||!bytes.subarray(0,8).equals(pngSignature))throw fail("invalid-png");
  let offset=8, width=0,height=0,idat=0,ended=false;
  while(offset+12<=bytes.length){
    const size=bytes.readUInt32BE(offset),type=bytes.toString("ascii",offset+4,offset+8);
    if(offset+size+12>bytes.length)throw fail("invalid-png");
    if(offset===8){
      if(type!=="IHDR"||size!==13)throw fail("invalid-png");
      width=bytes.readUInt32BE(offset+8);height=bytes.readUInt32BE(offset+12);
      if(width<100||height<100||width>8192||height>8192)throw fail("invalid-png-dimensions");
    }
    else if(type==="IDAT")idat+=size;
    offset+=size+12;
    if(type==="IEND"){ended=size===0&&offset===bytes.length;break;}
  }
  if(!idat||!ended)throw fail("invalid-png");
  return {width,height,bytes:bytes.length};
}

function execute(exe,args,{cwd,env}){
  const started=performance.now();
  return new Promise((ok,reject)=>{
    const child=spawn(exe,args,{cwd,env,shell:false,windowsHide:true,stdio:["ignore","pipe","pipe"]});
    let problem,tail="";
    const stop=code=>{problem??=code;child.kill();};
    const timer=setTimeout(()=>stop("candidate-timeout"),timeout);
    child.stdout.on("data",chunk=>{
      tail+=chunk.toString("utf8");
      if(tail.length>16384)stop("candidate-output-too-large");
    });
    let errBytes=0;
    child.stderr.on("data",chunk=>{errBytes+=chunk.length;if(errBytes>262144)stop("candidate-output-too-large");});
    child.once("error",()=>{clearTimeout(timer);reject(fail("candidate-spawn-failed"));});
    child.once("close",code=>{
      clearTimeout(timer);
      if(problem||code!==0){reject(fail(problem||"candidate-exited-nonzero"));return;}
      ok({stdout:tail,elapsedMs:Math.round(performance.now()-started)});
    });
  });
}
async function digest(path){
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest();
}
async function verifiedCandidate(path,sha256){
  if(!isAbsolute(path)||! /^[a-f0-9]{64}$/i.test(sha256))throw fail("explicit-absolute-path-and-digest-required");
  if(process.platform==="win32"&&!path.toLowerCase().endsWith(".exe"))throw fail("windows-executable-required");
  const entry=await lstat(path);
  if(!entry.isFile()||entry.isSymbolicLink()||entry.size<1024||entry.size>2*1024*1024*1024)throw fail("invalid-candidate-file");
  const exe=await realpath(path);
  if(!timingSafeEqual(await digest(exe),Buffer.from(sha256,"hex")))throw fail("candidate-digest-mismatch");
  return exe;
}
function parseVersion(message,wanted){
  const versions=message.split(/\r?\n/).filter(line=>line.startsWith("opencode-rune "));
  const match=versions.length===1&&/^opencode-rune ([0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]{1,60})?) \(([a-zA-Z0-9-]{1,20})\)$/.exec(versions[0]);
  if(!match||match[1]!==wanted)throw fail("candidate-version-mismatch");
  return {version:match[1],channel:match[2]};
}

// A --snap run must never load extension code. This omits plugin/locale activation coverage by
// design; CLI version + actual rendered frame are the native proof here. Env/flags are not a
// firewall for an untrusted program, hence execute only the separately verified build digest.
export const runeSmokeScene="home";
export async function smokeRuneCandidate({path,sha256,version="2.6.4"}){
  if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]{1,60})?$/.test(version))throw fail("invalid-expected-version");
  const start=performance.now(),exe=await verifiedCandidate(path,sha256);
  const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-native-smoke-")));
  const profile=join(root,"profile"),env=isolatedRuneEnv(profile),snap=join(root,"native.png");
  try{
    await Promise.all([profile,env.APPDATA,env.LOCALAPPDATA,env.XDG_CONFIG_HOME,env.XDG_DATA_HOME,env.XDG_STATE_HOME,env.XDG_CACHE_HOME,env.OPENCODE_CONFIG_DIR,env.TEMP].map(p=>mkdir(p,{recursive:true})));
    const banner=await execute(exe,["--version"],{cwd:root,env});
    const reported=parseVersion(banner.stdout,version);
    const render=await execute(exe,["--server","http://127.0.0.1:9","--no-local-server","--no-plugins","--scene",runeSmokeScene,"--snap",snap],{cwd:root,env});
    const file=await lstat(snap).catch(()=>{throw fail("missing-candidate-frame");});
    if(!file.isFile()||file.isSymbolicLink()||file.size>16*1024*1024)throw fail("invalid-candidate-frame");
    const frame=inspectRunePng(await readFile(snap));
    return {ok:true,platform:process.platform,arch:process.arch,source:"pinned-native-candidate",...reported,
      startupVersionElapsedMs:banner.elapsedMs,frameElapsedMs:render.elapsedMs,totalElapsedMs:Math.round(performance.now()-start),
      frame,fixture:runeSmokeScene,isolatedProfile:true,pluginActivationVerified:false};
  }finally{
    if(dirname(root)!==base||!basename(root).startsWith("paasta-rune-native-smoke-"))throw fail("unexpected-temp-root");
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120});
  }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [path,sha256,version,...extra]=process.argv.slice(2);
  if(!path||!sha256||extra.length){
    console.error("usage: node native/rune-migration/smoke-native-candidate.mjs <absolute exe> <trusted SHA-256> [reported version]");
    process.exitCode=2;
  }else{
    try{console.log(JSON.stringify(await smokeRuneCandidate({path,sha256,version})));}catch(error){
      const code=typeof error?.code==="string"&&/^[a-z-]{2,50}$/.test(error.code)?error.code:"candidate-smoke-failed";
      console.error(JSON.stringify({ok:false,code}));
      process.exitCode=1;
    }
  }
}
