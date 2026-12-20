import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {terminalProfile}=require('../desktop/terminal-profile.cjs');
test('Windows uses the same PowerShell executable and ConPTY',()=>{
 const profile=terminalProfile('win32',{SystemRoot:'C:\\Windows'});
 assert.equal(profile.file,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
 assert.equal(profile.name,'PowerShell');
 assert.deepEqual(profile.args,['-NoLogo','-NoProfile']);
 assert.equal(profile.options.useConptyDll,true);
});
test('Linux opens Bash or sh and excludes arbitrary executable paths',()=>{
 assert.equal(terminalProfile('linux',{SHELL:'/tmp/untrusted'},p=>p==='/bin/bash').file,'/bin/bash');
 assert.equal(terminalProfile('linux',{SHELL:'/bin/missing'},p=>p==='/bin/sh').file,'/bin/sh');
 assert.equal(terminalProfile('linux',{SHELL:'/usr/bin/zsh'},p=>p==='/usr/bin/zsh').name,'Zsh');
 assert.throws(()=>terminalProfile('linux',{SHELL:'/tmp/untrusted'},()=>false),/No supported shell/);
});
test('macOS uses Zsh, never Windows-only PTY parameters',()=>{
 const profile=terminalProfile('darwin',{},p=>p==='/bin/zsh');
 assert.equal(profile.name,'Zsh');
 assert.deepEqual(profile.args,['-f','-i']);
 assert.deepEqual(profile.options,{});
});
