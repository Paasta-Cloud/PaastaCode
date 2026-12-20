import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,realpath,lstat,rm} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,normalize,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {resolveChromeDevLauncher} from './windows-chrome-dev-auth.mjs';
import {isolatedRuneEnv} from './smoke-native-candidate.mjs';
import {startRuneReadOnlyStartupBridge} from '../../src/rune-readonly-startup.mjs';
import {createRuneNativeOnboarding} from '../../src/rune-native-onboarding.mjs';
import {createRuneSubscriptionRebind} from '../../src/rune-subscription-rebind.mjs';
import {startRuneLiveEngine} from '../../src/rune-live-backend.mjs';
import {bindRuneNativePanelStdio,readRuneSidebarAccount,readRuneSidebarUsage} from '../../src/rune-native-panel-stdio.mjs';

const fixedOrigin='https://console.paasta.cloud';
const folderPrefix='paastacode-rune-auth-preview-';
const safeConsoleOperations=new Set(['POST /api/cli/device','POST /api/cli/device/token','GET /api/paastacode/identity','GET /api/paastacode/connection','POST /api/paastacode/connection','GET /api/paastacode/subscription','GET /api/paastacode/workspaces']);
const failure=code=>Object.assign(new Error(code),{code});
const matchPath=(a,b)=>a.toLowerCase()===b.toLowerCase();
const systemPath=(env,key)=>Object.entries(env).find(([name])=>name.toLowerCase()===key.toLowerCase())?.[1];

export function verifiedAuthorizationUrl(input){
 if(typeof input!=='string'||input.length>256)return null;
 const hit=/^https:\/\/console\.paasta\.cloud\/cli\/authorize\?code=([A-Z0-9]{3,8}-[A-Z0-9]{3,8})$/.exec(input);
 return hit?fixedOrigin+'/cli/authorize?code='+hit[1]:null;
}
export function inertRuneRuntime(){
 return {restricted:true,url:null,async start(){return;},async stop(){},async call(path,options){
   if(path==='/session'&&!options?.method&&!options?.body)return [];
   throw Object.assign(failure('staged-runtime-is-read-only'),{status:403});
 }};
}

export function windowsAuthPreviewArgs(url){
 const target=new URL(url);
 if(target.protocol!=='http:'||target.hostname!=='127.0.0.1'||!target.port||target.pathname!=='/'||target.username||target.password||target.search||target.hash)
  throw failure('unsafe-native-bridge');
 return ['--server',target.origin,'--no-local-server','--paasta-brand','--paasta-sessions-sidebar','--language','fa','--paasta-native-panel-ipc'];
}
// Using an independently verified digest is required; the launcher never constructs its own trust anchor.
async function verifyCandidate(input,expected){
 const validName=/^(opencode-desktop|paastacode)(\.exe)?$/i.test(basename(input??''));
 if(!isAbsolute(input??'')||!validName||!/^[a-f0-9]{64}$/i.test(expected??''))throw failure('approved-candidate-required');
 const native=await realpath(input),stat=await lstat(input);
 if(!stat.isFile()||stat.isSymbolicLink()||!matchPath(native,normalize(input)))throw failure('unsafe-candidate-path');
 const hash=createHash('sha256');
 for await(const bytes of createReadStream(native))hash.update(bytes);
 if(hash.digest('hex')!==expected.toLowerCase())throw failure('candidate-digest-mismatch');
 return native;
}
function trySpawnBrowser(command,args,options){
 return new Promise(ok=>{
  let child,settled=false,timer;
  const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);ok(value);};
  try{child=spawn(command,args,options);}catch{finish(false);return;}
  child.once('error',()=>finish(false));
  child.once('exit',code=>finish(code===0));
  child.once('spawn',()=>{child.unref();timer=setTimeout(()=>finish(true),1200);});
 });
}
function resolveWindowsBrowserCommand(env){
 try{
  const q1=execFileSync('reg',['query','HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice','/v','ProgId'],{encoding:'utf8',env,stdio:['ignore','pipe','ignore']});
  const progId=q1.match(/ProgId\s+REG_SZ\s+(\S+)/)?.[1];
  if(!progId)return null;
  const q2=execFileSync('reg',['query',`HKCR\\${progId}\\shell\\open\\command`,'/ve'],{encoding:'utf8',env,stdio:['ignore','pipe','ignore']});
  const raw=q2.match(/REG_(?:EXPAND_)?SZ\s+(.+)$/m)?.[1]?.trim();
  if(!raw)return null;
  const m=raw.match(/^"([^"]+\.exe)"\s*(.*)$/i)||raw.match(/^(\S+\.exe)\s*(.*)$/i);
  if(!m||!isAbsolute(m[1]))return null;
  const exe=m[1],rest=m[2]||'';
  const tokens=rest.match(/"[^"]*"|\S+/g)||[];
  const args=tokens.map(t=>t.replace(/^"(.*)"$/,'$1'));
  return {exe,args};
 }catch{return null;}
}
async function openPlatformAuthorization(input,env){
 const url=verifiedAuthorizationUrl(input);
 if(!url){console.error('[PaastaCode] openAuthorization denied invalid url');return false;}
 if(process.platform==='win32'){
  const system=systemPath(env,'SystemRoot');
  const attempts=[];
  const direct=resolveWindowsBrowserCommand(env);
  if(direct){
   const replaced=direct.args.some(a=>a.includes('%1'));
   const args=replaced?direct.args.map(a=>a.replace('%1',url)):[...direct.args,url];
   attempts.push({name:'default-browser',cmd:direct.exe,args,opts:{shell:false,detached:true,windowsHide:false,stdio:'ignore',env}});
  }
  if(system&&isAbsolute(system)){
   attempts.push({name:'explorer',cmd:join(system,'explorer.exe'),args:[url],opts:{shell:false,detached:true,windowsHide:false,stdio:'ignore',env}});
   attempts.push({name:'cmd-start',cmd:join(system,'System32','cmd.exe'),args:['/d','/s','/c','start','',url],opts:{shell:false,detached:true,windowsHide:true,stdio:'ignore',env}});
   attempts.push({name:'powershell',cmd:join(system,'System32','WindowsPowerShell','v1.0','powershell.exe'),args:['-NoProfile','-NonInteractive','-Command',`Start-Process '${url}'`],opts:{shell:false,detached:true,windowsHide:true,stdio:'ignore',env}});
   attempts.push({name:'rundll32',cmd:join(system,'System32','rundll32.exe'),args:['url.dll,FileProtocolHandler',url],opts:{shell:false,detached:true,windowsHide:false,stdio:'ignore',env}});
  }
  for(const attempt of attempts){
   if(await trySpawnBrowser(attempt.cmd,attempt.args,attempt.opts)){
    console.error('[PaastaCode] openAuthorization launched via',attempt.name);
    return true;
   }
   console.error('[PaastaCode] openAuthorization failed via',attempt.name);
  }
  return false;
 }
 if(process.platform==='darwin')return trySpawnBrowser('open',[url],{shell:false,detached:true,stdio:'ignore',env});
 return trySpawnBrowser('xdg-open',[url],{shell:false,detached:true,stdio:'ignore',env});
}

// Caller must be a fresh standalone Node process, after selecting a distinct per-run home.
// This function is exported for the synthetic integration fixture; do not expose via IPC.
export async function startRuneAuthPreviewService({profile, accountFactory, signal, postLoginRebind=false}={}){
 if(!isAbsolute(profile??'')||!basename(profile).startsWith(folderPrefix)||!process.env.PAASTACODE_HOME)throw failure('isolated-state-home-required');
 if(signal?.aborted)throw failure('preview-cancelled');
 const state=process.env.PAASTACODE_HOME,workspace=join(profile,'workspace');
 await mkdir(state,{recursive:true,mode:0o700});
 await mkdir(workspace,{mode:0o700});
 const {PaastaAccount,stateHome}=await import('../../src/account.mjs');
 if(!matchPath(stateHome,state))throw failure('legacy-state-already-initialized');
 class PreviewAccount extends PaastaAccount{
  async request(path,opts){
   if(signal?.aborted||!safeConsoleOperations.has((opts?.method??'GET')+' '+path)||this.origin!==fixedOrigin)
     throw Object.assign(failure('preview-account-action-denied'),{status:403});
   return super.request(path,opts);
  }
 }
 const account=accountFactory?await accountFactory({state,workspace,PreviewAccount}):new PreviewAccount(fixedOrigin,state);
 if(!accountFactory)await account.load().catch(()=>{});
 if(account.origin!==fixedOrigin)throw failure('unsafe-preview-account');
 const {startServer}=await import('../../src/server.mjs');
 const deny=async()=>{throw failure('staged-runtime-no-egress');};
 const app=await startServer({account,workspace,runtime:inertRuneRuntime(),port:0,daemon:false,auraCanary:false,evolutionCanary:false,
   runeReadIndexEnabled:true,runeProviderReadinessEnabled:true,teamWalletFetch:deny,teamDraftFetch:deny,evolutionReviewFetch:deny,
   qaReviewFetch:deny,publicCalculatorFetch:deny,vibeFarsiFetch:deny,messengerFetch:deny});
 let bridge;
 let liveEngine=null;
 try{
  if(account.credentials?.aiKey){
   try{
    liveEngine=await startRuneLiveEngine({account,workspace,profileDir:profile});
    console.error(`[PaastaCode] Live engine active: ${liveEngine.catalog.count} models (${liveEngine.catalog.chatCount} chat, ${liveEngine.catalog.imageCount} image, ${liveEngine.catalog.videoCount} video)`);
   }catch(err){
    console.error('[PaastaCode] Live engine fallback:',err?.message??err);
   }
  }else{
   console.error('[PaastaCode] No aiKey in state home; starting read-only bridge:',state);
  }
  bridge=await startRuneReadOnlyStartupBridge({app,approved:true,postLoginRebind});
  return {app,bridge,liveEngine,account,postLoginRebind};
 }catch(error){await liveEngine?.close().catch(()=>{});await app.close();throw error;}
}

export function createRuneAuthPreviewController({stage,isCurrent,openAuthorization,clock}={}){
 const broker=createRuneNativeOnboarding({app:stage.app,isCurrent,openAuthorization,clock});
 if(stage.postLoginRebind!==true)return broker;
 let rebind;
 try{rebind=createRuneSubscriptionRebind({app:stage.app,account:stage.account,scopeCurrent:isCurrent});}
 catch(error){broker.close();throw error;}
 let pendingReceipt=null;
 async function applyPending(){
  let observed;
  if(pendingReceipt?.result){
   observed=await (pendingReceipt.action==="login"?rebind.observeLogin(pendingReceipt.result):rebind.observeEnable(pendingReceipt.result));
   if(!["unavailable","busy"].includes(observed.state))pendingReceipt=null;
  }
  if(!observed||observed.state==="subscription-active")await rebind.commitReadBinding({replace:stage.bridge.installReadBinding});
 }
 return Object.freeze({
  async begin(input){
   if(input?.confirmed!==true)return broker.begin(input);
   const armed=await rebind.prepareLogin(input);
   if(armed.state==="guest-bound")return broker.begin(input);
   console.error('[PaastaCode] prepareLogin state:',armed.state);
   if(armed.state==="already-prepared")return {state:"already-started"};
   if(armed.state==="not-guest")return {state:"already-signed-in"};
   return {state:"unavailable"};
  },
  openAuthorization:broker.openAuthorization,
  async poll(){
   const result=await broker.poll();
   if(["signed-in","subscription-enable-required","subscription-configured"].includes(result.state)){
     pendingReceipt={action:"login",result};await applyPending();
    }
   return result;
  },
  async enableSubscription(input){
   const result=await broker.enableSubscription(input);
   if(result.state==="subscription-configured"){
     pendingReceipt={action:"enable",result};await applyPending();
    }else if(result.state==="subscription-enable-unverified")pendingReceipt={action:"enable",result:null};
   return result;
  },
  async readActivationStatus(){
   const result=await broker.readActivationStatus();
   if(result.state==="subscription-configured"&&pendingReceipt?.action==="enable"){pendingReceipt={action:"enable",result};await applyPending();}
   return result;
  },
  async readUsage(){await applyPending();return stage.bridge.readUsage();},
  close(){pendingReceipt=null;rebind.close();broker.close();},
 });
}

export async function launchRuneAuthPreview({approved=false,candidate,sha256,postLoginRebind=false,chromeDevSha256=null}={}){
 if(approved!==true)throw failure('explicit-windows-preview-required');
 const exe=await verifyCandidate(candidate,sha256);
 const requestChromeOpen=chromeDevSha256===null?null:await resolveChromeDevLauncher(chromeDevSha256);
 const homeDir=process.env.USERPROFILE||process.env.HOME||'';
 const privateAppData=process.platform==='win32'
  ?systemPath(process.env,'LOCALAPPDATA')
  :process.platform==='darwin'
   ?(homeDir?join(homeDir,'Library','Application Support'):'')
   :(process.env.XDG_DATA_HOME||(homeDir?join(homeDir,'.local','share'):''));
 if(!privateAppData||!isAbsolute(privateAppData))throw failure('user-private-appdata-required');
 await mkdir(privateAppData,{recursive:true,mode:0o700});
 const base=await realpath(privateAppData),profile=await mkdtemp(join(base,folderPrefix));
 if(!matchPath(await realpath(profile),profile)||!matchPath(dirname(profile),base))throw failure('unexpected-preview-location');
 const controller=new AbortController();let alive=true,stage,broker,ipc,child,childDone=Promise.resolve();
 const current=()=>alive&&!controller.signal.aborted&&child?.exitCode===null&&child?.signalCode===null;
 function abort(){controller.abort();alive=false;ipc?.close();broker?.close();child?.kill();}
 try{
  process.env.PAASTACODE_HOME=join(base,'PaastaCode','state');
  stage=await startRuneAuthPreviewService({profile,signal:controller.signal,postLoginRebind});
  const shell=join(profile,'rune'),env=isolatedRuneEnv(shell);
  for(const key of ['APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_STATE_HOME','XDG_CACHE_HOME','OPENCODE_CONFIG_DIR','TEMP'])await mkdir(env[key],{recursive:true});
  // The only native account channel is a dedicated stdin/stdout pair on this child.
  const realHome=process.env.USERPROFILE||process.env.HOME||'';
  const realAppData=process.env.APPDATA||'';
  const realLocalAppData=process.env.LOCALAPPDATA||'';
  const paastaCliBin=realHome?join(realHome,'.paasta','bin',process.platform==='win32'?'paasta.exe':'paasta'):'';
  const activeUrl=stage.liveEngine?stage.liveEngine.url:stage.bridge.url;
  const activeAuthEnv=stage.liveEngine?stage.liveEngine.nativeEnvironment():stage.bridge.nativeEnvironment();
  // Replace smoke-test's blocked 127.0.0.1:9 proxy with the user's real proxy/network settings so the
  // embedded browser engine (CEF) and web previews can actually connect, and persist its cache across runs.
  const childEnv={...env};
  delete childEnv.HTTP_PROXY; delete childEnv.HTTPS_PROXY; delete childEnv.ALL_PROXY; delete childEnv.NO_PROXY;
  for(const k of ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy']){
   if(process.env[k])childEnv[k]=process.env[k];
  }
  const noProxy=new Set((childEnv.NO_PROXY||'').split(',').map(s=>s.trim()).filter(Boolean));
  noProxy.add('127.0.0.1'); noProxy.add('localhost');
  childEnv.NO_PROXY=[...noProxy].join(',');
  childEnv.RUNE_DIRS_ROOT=join(base,'PaastaCode','desktop');
  child=spawn(exe,windowsAuthPreviewArgs(activeUrl),
   {cwd:shell,env:{...childEnv,...activeAuthEnv,PAASTACODE_HOME:process.env.PAASTACODE_HOME,...(realHome?{PAASTA_CLI_HOME:realHome}:{}),...(realAppData?{PAASTA_CLI_APPDATA:realAppData}:{}),...(realLocalAppData?{PAASTA_CLI_LOCALAPPDATA:realLocalAppData}:{}),...(paastaCliBin?{PAASTA_CLI_BIN:paastaCliBin}:{})},shell:false,windowsHide:false,stdio:['pipe','pipe','ignore']});
  childDone=new Promise((done,reject)=>{child.once('error',()=>reject(failure('native-preview-start-failed')));child.once('close',code=>done(code));});
  // Preserve rejection observation even if pipe initialization fails synchronously.
  childDone.catch(()=>{});
  broker=createRuneAuthPreviewController({stage,isCurrent:current,openAuthorization:url=>current()?(requestChromeOpen?requestChromeOpen(url,{current}):openPlatformAuthorization(url,process.env)):false});
  ipc=bindRuneNativePanelStdio({fromChild:child.stdout,toChild:child.stdin,broker,isCurrent:current,
   readAccount:({signal})=>readRuneSidebarAccount({app:stage.app,isCurrent:current,signal}),
   readUsage:async({signal})=>{
    if(postLoginRebind){
     const bound=await broker.readUsage();
     if(bound?.state==='subscription-preview-ready')return bound;
    }
    return readRuneSidebarUsage({app:stage.app,isCurrent:current,signal});
   }});
  process.once('SIGINT',abort);process.once('SIGTERM',abort);
  const code=await childDone;
  if(code!==0&&!controller.signal.aborted)throw failure('native-preview-exited');
 }finally{
  abort();process.off('SIGINT',abort);process.off('SIGTERM',abort);
  await childDone.catch(()=>{});
  try{await stage?.liveEngine?.close();}catch{}
  try{await stage?.bridge.close();}finally{await stage?.app.close();}
  // Normal close removes only this generated profile; it does not revoke a remote authorization.
  if(matchPath(dirname(profile),base)&&basename(profile).startsWith(folderPrefix)&&matchPath((await realpath(profile).catch(()=>'')),profile))
   await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:120});
 }
}

export function parseRuneAuthPreviewFlags(raw){
 const [flag,candidate,sha256,...extra]=raw;
 if(flag!=='--opt-in'||!candidate||!sha256)return null;
 let postLoginRebind=false,chromeDevSha256=null;
 for(let i=0;i<extra.length;i++){
  if(extra[i]==='--subscription-read'&&!postLoginRebind)postLoginRebind=true;
  else if(extra[i]==='--chrome-dev-sha256'&&chromeDevSha256===null&&/^[a-f0-9]{64}$/i.test(extra[i+1]??''))chromeDevSha256=extra[++i];
  else return null;
 }
 return {approved:true,candidate,sha256,postLoginRebind,chromeDevSha256};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options=parseRuneAuthPreviewFlags(process.argv.slice(2));
 if(!options) {console.error('Usage: node launch-rune-auth-preview.mjs --opt-in <absolute verified opencode-desktop.exe> <expected SHA256> [--subscription-read] [--chrome-dev-sha256 <independently verified installed Chrome Dev SHA256>]');process.exitCode=2;}
 else try{await launchRuneAuthPreview(options);}catch(error){
   console.error(JSON.stringify({ok:false,code:/^[a-z-]{3,80}$/.test(error?.code??'')?error.code:'preview-unavailable'}));process.exitCode=1;
 }
}