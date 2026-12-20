import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,realpath} from 'node:fs/promises';
import {win32} from 'node:path';
import {spawn} from 'node:child_process';

const roots=['ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'];
const keep=['SystemRoot','WINDIR','SystemDrive','USERPROFILE','LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','TEMP','TMP','ProgramFiles','ProgramFiles(x86)','CommonProgramFiles','CommonProgramFiles(x86)','PROGRAMDATA','USERNAME','USERDOMAIN','COMPUTERNAME'];
const validHash=hash=>typeof hash==='string'&&/^[a-f0-9]{64}$/i.test(hash);
const envEntry=(env,key)=>Object.entries(env).find(([name,value])=>name.toLowerCase()===key.toLowerCase()&&typeof value==='string'&&value.length);
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
const error=code=>Object.assign(new Error(code),{code});
const trustedRoots=(env)=>roots.flatMap(k=>{
 const raw=envEntry(env,k)?.[1];return raw&&/^[a-z]:\\/i.test(raw)&&win32.isAbsolute(raw)?[win32.normalize(raw)]:[];
});
export const chromeDevCandidates=env=>[...new Set(trustedRoots(env).map(root=>win32.join(root,'Google','Chrome Dev','Application','chrome.exe')))];
const officialAuthorizeUrl=input=>typeof input==='string'&&input===input.trim()&&/^https:\/\/console\.paasta\.cloud\/cli\/authorize\?code=[A-Z0-9]{3,8}-[A-Z0-9]{3,8}$/.test(input)?input:null;
async function hashFile(path){const hash=createHash('sha256');for await(const part of createReadStream(path))hash.update(part);return hash.digest('hex');}
const deps={lstat,realpath,hashFile,spawn};

// Only start the independently verified Google Chrome Dev installation. No profile creation,
// no custom browser path, no Explorer/other browser fallback, and no shell execution.
export async function resolveChromeDevLauncher(expectedSha256,{env=process.env,inspect=deps,platform=process.platform}={}){
 if(platform!=='win32'||!validHash(expectedSha256))throw error('chrome-dev-pin-required');
 const match=async path=>{
  try{
   const stat=await inspect.lstat(path),real=await inspect.realpath(path);
   return stat.isFile()&&!stat.isSymbolicLink()&&same(real,path)&&same(await inspect.hashFile(real),expectedSha256);
  }catch{return false;}
 };
 let path=null;
 for(const candidate of chromeDevCandidates(env))if(await match(candidate)){path=candidate;break;}
 if(!path)throw error('verified-chrome-dev-not-found');
 const browserEnv=Object.fromEntries(keep.flatMap(key=>{const pair=envEntry(env,key);return pair?[[key,pair[1]]]:[];}));
 return async function requestOpen(input,{current=()=>true}={}){
  const url=officialAuthorizeUrl(input);
  if(!url||!current()||!await match(path)||!current())return false;
  return new Promise(ok=>{
   let child,settled=false,timer;
   const done=value=>{if(settled)return;settled=true;clearTimeout(timer);ok(value===true&&current());};
   try{child=inspect.spawn(path,[url],{shell:false,windowsHide:false,stdio:'ignore',env:browserEnv});}
   catch{done(false);return;}
   child.once('error',()=>done(false));
   child.once('exit',code=>done(code===0));
   child.once('spawn',()=>{
    child.unref();
    // Chromium can hand off to another normal-profile window, then exit 0, or stay up.
    // Neither outcome proves the navigation itself; only the authorization poll can confirm consent.
    if(!settled)timer=setTimeout(()=>done(true),350);
   });
  });
 };
}
