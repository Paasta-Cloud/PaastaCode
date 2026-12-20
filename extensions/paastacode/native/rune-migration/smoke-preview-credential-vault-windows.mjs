import {readFile,mkdtemp,rm,realpath} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {writePrivate,readPrivate} from '../../src/account.mjs';
if(process.platform!=='win32')throw Error('Windows synthetic only');
const base=await realpath(process.env.TEMP), root=await mkdtemp(join(base,'paasta-vault-fixture-'));
assert.equal(dirname(root),base);assert.match(basename(root),/^paasta-vault-fixture-[^\s\\/]+$/);
const target=join(root,'isolated'), source=await readFile(new URL('./rune-preview-credential-vault.mjs',import.meta.url),'utf8');
const guard=source.split('const guard=String.raw'+String.fromCharCode(96))[1].split(String.fromCharCode(96)+';')[0].replace('} catch {exit 1}','} catch {[Console]::Error.WriteLine(("guard:"+$_.Exception.GetType().Name+":"+$_.Exception.Message));exit 1}');
function start(){
 const ch=spawn(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
 ['-NoProfile','-NonInteractive','-Command',guard],{windowsHide:true,stdio:['pipe','pipe','inherit'],env:{...process.env,PAASTA_PREVIEW_VAULT_PATH:target}});
 const done=new Promise(resolve=>ch.once('close',code=>resolve(code)));
 let text='';
 const ready=new Promise(resolve=>{ch.stdout.on('data',x=>{text+=x;if(text.includes('\n'))resolve(text.trim()==='ready')});ch.once('error',()=>resolve(false));ch.once('close',()=>resolve(false));});
 return {ch,done,ready};
}
let one, two, reopen;
try{
 one=start();assert.equal(await one.ready,true);
 const path=join(target,'credential.dpapi'), fixture={synthetic:'paasta-fake-nonsecrets'};
 await writePrivate(path,fixture);
 assert.deepEqual(await readPrivate(path),fixture);
 assert.equal((await readFile(path)).includes(Buffer.from(fixture.synthetic)),false);
 two=start();assert.equal(await two.ready,false);assert.equal(await two.done,1);
 one.ch.stdin.end();assert.equal(await one.done,0);
 reopen=start();assert.equal(await reopen.ready,true);
 assert.deepEqual(await readPrivate(path),fixture);
 reopen.ch.stdin.end();assert.equal(await reopen.done,0);
 console.log('Windows synthetic owner-only ACL, exclusive lifetime, DPAPI ciphertext, and reopening verified');
}finally{
 for(const proc of [one,two,reopen])if(proc){proc.ch.stdin.end();await proc.done;}
 assert.equal(await realpath(root),root);assert.equal(dirname(root),base);
 await rm(root,{recursive:true});
}
