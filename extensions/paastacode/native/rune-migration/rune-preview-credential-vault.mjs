import {lstat,realpath,rm} from 'node:fs/promises';
import {dirname,join,normalize,resolve,win32} from 'node:path';
import {spawn} from 'node:child_process';
const origin='https://console.paasta.cloud';
const lifetime=7*24*60*60*1000;
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(s);
const validToken=s=>typeof s==='string'&&/^paasta_[A-Za-z0-9_-]{43}$/.test(s);
const validKey=s=>s==null||typeof s==='string'&&/^[A-Za-z0-9_.-]{16,512}$/.test(s);
const credentials=v=>v?.origin===origin&&validToken(v.token)&&validKey(v.aiKey)?
 Object.freeze({origin,token:v.token,...(v.aiKey?{aiKey:v.aiKey}:{})}):null;
const owner=v=>validId(v?.id)&&validId(v?.tenantId)?{id:v.id,tenantId:v.tenantId}:null;
const same=(a,b)=>a&&b&&a.id===b.id&&a.tenantId===b.tenantId;
const err=()=>new Error('Persistent preview unavailable');
const now=()=>Date.now();

// Windows transport exists only for a trusted main-process launcher. Keep the
// lease in a subprocess so OS releases it on crash; parent death closes stdin.
const guard=String.raw`
$ErrorActionPreference='Stop'
try {
 $path=$env:PAASTA_PREVIEW_VAULT_PATH
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
 $allow=[Security.AccessControl.AccessControlType]::Allow
 $inh=[Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
 $prop=[Security.AccessControl.PropagationFlags]::None
 $dirAcl=[Security.AccessControl.DirectorySecurity]::new()
 $dirAcl.SetAccessRuleProtection($true,$false)
 $dirAcl.SetOwner($sid)
 $dirAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl',$inh,$prop,$allow))
 [IO.Directory]::CreateDirectory($path,$dirAcl)|Out-Null
 function Assert-OwnerOnly($item,$root) {
  $attrs=[IO.File]::GetAttributes($item)
  if($attrs -band [IO.FileAttributes]::ReparsePoint){throw 'reparse'}
  if([bool]($attrs -band [IO.FileAttributes]::Directory) -ne $root){throw 'type'}
  $a=if($root){[IO.Directory]::GetAccessControl($item)}else{[IO.File]::GetAccessControl($item)}
  if($a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid){throw 'owner'}
  if($root -and !$a.AreAccessRulesProtected){throw 'inheritance'}
  $rights=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
  if($rights.Count -ne 1 -or $rights[0].IdentityReference -ne $sid -or $rights[0].AccessControlType -ne $allow -or $rights[0].FileSystemRights -ne 'FullControl'){throw 'acl'}
 }
 Assert-OwnerOnly $path $true
 $lock=[IO.Path]::Combine($path,'.lease')
 if([IO.File]::Exists($lock)){Assert-OwnerOnly $lock $false}
 $held=[IO.File]::Open($lock,'OpenOrCreate','ReadWrite','None')
 try {
  Assert-OwnerOnly $lock $false
  $record=[IO.Path]::Combine($path,'credential.dpapi')
  if([IO.File]::Exists($record)){Assert-OwnerOnly $record $false}
  [Console]::WriteLine('ready')
  [Console]::In.ReadToEnd()|Out-Null
 } finally {$held.Dispose()}
} catch {exit 1}
`;
const clean=(real,input)=>normalize(input).toLowerCase()===normalize(real).toLowerCase();
async function windowsGuard(env) {
 if(process.platform!=='win32')throw err();
 const local=env.LOCALAPPDATA, sys=env.SystemRoot;
 const absolute=p=>typeof p==='string'&&/^[a-z]:\\/i.test(p)&&win32.isAbsolute(p)&&!p.includes('\0');
 if(!absolute(local)||!absolute(sys))throw err();
 for(const path of [local,sys]){
  const st=await lstat(path);
  if(!st.isDirectory()||st.isSymbolicLink()||!clean(await realpath(path),path))throw err();
 }
 const folder=join(local,'PaastaCode-Rune-ReadOnly-Vault-v1');
 if(dirname(folder)!==resolve(local))throw err();
 const cp=spawn(join(sys,'System32','WindowsPowerShell','v1.0','powershell.exe'),
 ['-NoProfile','-NonInteractive','-Command',guard],{windowsHide:true,shell:false,stdio:['pipe','pipe','ignore'],
 env:{SystemRoot:sys,WINDIR:sys,PAASTA_PREVIEW_VAULT_PATH:folder}});
 let alive=true,output='';
 cp.once('close',()=>{alive=false});cp.once('error',()=>{alive=false});cp.stdin.on('error',()=>{alive=false});
 try{
  await new Promise((ok,fail)=>{
   const timer=setTimeout(()=>finish(false),5000);
   const finish=accepted=>{clearTimeout(timer);cp.stdout.off('data',read);cp.off('close',closed);cp.off('error',closed);accepted?ok():fail(err())};
   const closed=()=>finish(false);
   const read=b=>{output+=b;if(output.length>12)closed();else if(output.includes('\n'))finish(output.trim()==='ready');};
   cp.stdout.on('data',read);cp.once('close',closed);cp.once('error',closed);
  });
  const stat=await lstat(folder);
  if(stat.isSymbolicLink()||!stat.isDirectory()||!clean(await realpath(folder),folder))throw err();
  return {path:join(folder,'credential.dpapi'),current:()=>alive&&cp.exitCode===null&&cp.signalCode===null,
   release:()=>{alive=false;cp.stdin.end()}};
 }catch{alive=false;cp.stdin.end();cp.kill();throw err();}
}
export async function makePreviewVault({optIn=false,confirmForget=false,lock,read,write,erase,lookup,clock=now}={}) {
 if(optIn!==true||![lock,read,write,erase,lookup,clock].every(x=>typeof x==='function'))throw err();
 const lease=await lock();
 if(!lease?.current?.()||typeof lease.path!=='string'||typeof lease.release!=='function')throw err();
 let busy=false,closed=false;
 const run=async work=>{
  if(closed||busy||!lease.current())throw err();
  busy=true;
  try{return await work(()=>!closed&&lease.current());}finally{busy=false;}
 };
 return Object.freeze({
  async save({expectedOwner,value,confirmed=false}={}){
   if(confirmed!==true)throw err();
   const cred=credentials(value), expected=owner(expectedOwner);
   if(!cred||!expected)throw err();
   return run(async active=>{
    if(!same(expected,owner(await lookup(cred)))||!active())throw err();
    const issued=clock();
    if(!Number.isSafeInteger(issued)||issued<=0)throw err();
    await write(lease.path,{version:1,owner:expected,issued,expires:issued+lifetime,credential:cred});
    if(!active())throw err();
   });
  },
  async restore(){
   return run(async active=>{
    const row=await read(lease.path);
    if(row===null)return null;
    const issued=Number.isSafeInteger(row?.issued)&&row.issued>0&&row.issued<=clock();
    const expected=owner(row?.owner), cred=credentials(row?.credential);
    if(row?.version!==1||!issued||row.expires!==row.issued+lifetime||clock()>=row.expires||!cred||!expected)return null;
    if(!active()||!same(expected,owner(await lookup(cred)))||!active()||clock()>=row.expires)return null;
    return Object.freeze({owner:Object.freeze(expected),credentials:cred,expiresAt:row.expires});
   });
  },
  async forget({confirmed=false}={}){
   if(confirmed!==true||confirmForget!==true)throw err();
   return run(async active=>{if(!active())throw err();await erase(lease.path);});
  },
  close(){if(busy)throw err();if(!closed){closed=true;lease.release();}},
 });
}
// Additive only; no production caller. The caller supplies the same official
// read-only identity probe used to re-attest the connected owner and tenant.
export async function openWindowsPreviewVault({optIn=false,lookup,confirmForget=false}={}) {
 if(optIn!==true||process.platform!=='win32'||typeof lookup!=='function')throw err();
 const {writePrivate,readPrivate}=await import('../../src/account.mjs');
 const pathCheck=async path=>{
   const st=await lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
   if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>65536||!clean(await realpath(path),path)))throw err();
   return st;
 };
 return makePreviewVault({optIn,confirmForget,lookup,lock:()=>windowsGuard(process.env),
  read:async p=>await pathCheck(p)?readPrivate(p):null,
  write:async (p,row)=>{await pathCheck(p);await writePrivate(p,row);await pathCheck(p);},
  erase:async p=>{if(await pathCheck(p))await rm(p);}});
}
