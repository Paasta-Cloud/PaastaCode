import {EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromeDevCandidates,resolveChromeDevLauncher} from '../native/rune-migration/windows-chrome-dev-auth.mjs';
import {parseRuneAuthPreviewFlags} from '../native/rune-migration/launch-rune-auth-preview.mjs';
const sha='a'.repeat(64), nativeSha='f'.repeat(64);
const env={ProgramFiles:'C:\\Program Files','ProgramFiles(x86)':'C:\\Program Files (x86)',LOCALAPPDATA:'C:\\Users\\Test\\AppData\\Local',USERPROFILE:'C:\\Users\\Test',SystemRoot:'C:\\Windows',PAASTACODE_TOKEN:'private',OPENCODE_SERVER_PASSWORD:'private',NODE_OPTIONS:'private'};
const installed='C:\\Program Files\\Google\\Chrome Dev\\Application\\chrome.exe';
const good='https://console.paasta.cloud/cli/authorize?code=AB12-CD34';
function fixture({sha2=sha,exitCode=0,symbolic=false,real=installed}={}){
 const calls=[];let currentHash=sha2;
 const inspect={async lstat(){return {isFile:()=>true,isSymbolicLink:()=>symbolic};},async realpath(){return real;},async hashFile(){return currentHash;},
  spawn(path,args,opts){calls.push({path,args,opts});const child=new EventEmitter;child.unref=()=>{};queueMicrotask(()=>{child.emit('spawn');child.emit('exit',exitCode);});return child;}};
 return {calls,opts:{env,inspect,platform:'win32'},update:()=>{currentHash='b'.repeat(64);}};
}
test('only fixed Chrome Dev install locations; signed binary digest opt-in is separate from Rune',()=>{
 assert.equal(chromeDevCandidates(env)[0],installed);
 assert.equal(chromeDevCandidates(env).length,3);
 const a=parseRuneAuthPreviewFlags(['--opt-in','C:\\stage\\opencode-desktop.exe',nativeSha,'--subscription-read','--chrome-dev-sha256',sha]);
 assert.equal(a.chromeDevSha256,sha);assert.equal(a.postLoginRebind,true);
 assert.equal(parseRuneAuthPreviewFlags(['--opt-in','candidate',nativeSha,'--chrome-dev-sha256','C:\\outside.exe']),null);
 assert.equal(parseRuneAuthPreviewFlags(['--opt-in','candidate',nativeSha,'--chrome-dev-sha256',sha,'--chrome-dev-sha256',sha]),null);
});
test('exact Paasta confirmation URL is forwarded without a shell or alternate profile or secret environment',async()=>{
 const f=fixture(),open=await resolveChromeDevLauncher(sha,f.opts);
 for(const val of [good+'\n',good+'&other=1',good.replace('.cloud','.cloud.invalid'),good.replace('/cli/','/home/'),good+'#'])assert.equal(await open(val),false);
 assert.equal(f.calls.length,0);assert.equal(await open(good),true);
 assert.deepEqual(f.calls,[{path:installed,args:[good],opts:{shell:false,windowsHide:false,stdio:'ignore',env:{ProgramFiles:env.ProgramFiles,'ProgramFiles(x86)':env['ProgramFiles(x86)'],LOCALAPPDATA:env.LOCALAPPDATA,USERPROFILE:env.USERPROFILE,SystemRoot:env.SystemRoot}}}]);
});
test('browser changed, bad digest, symlink, revoked window and process error have no fallback',async()=>{
 for(const f of [fixture({sha2:'e'.repeat(64)}),fixture({symbolic:true}),fixture({real:'C:\\outside.exe'})]){
  await assert.rejects(resolveChromeDevLauncher(sha,f.opts),{code:'verified-chrome-dev-not-found'});assert.deepEqual(f.calls,[]);
 }
 const updated=fixture(),open=await resolveChromeDevLauncher(sha,updated.opts);assert.equal(await open(good,{current:()=>false}),false);updated.update();assert.equal(await open(good),false);assert.deepEqual(updated.calls,[]);
 const broken=fixture({exitCode:2}),crash=await resolveChromeDevLauncher(sha,broken.opts);assert.equal(await crash(good),false);assert.equal(broken.calls.length,1);
});
