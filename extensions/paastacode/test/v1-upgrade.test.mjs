import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
process.env.PAASTACODE_HOME=resolve('.artifacts/v1-upgrade-'+process.pid);
const {CodeRuntime,providerConfig}=await import('../src/runtime.mjs');

test('real 1.19 history survives the 2.6.6 upgrade and a second engine restart without replaying tools',{timeout:120000},async()=>{
  const workspace=await realpath(await mkdtemp(join(tmpdir(),'paastacode-upgrade-')));
  const require=createRequire(import.meta.url),metadata=require('opencode-v1/package.json');
  const binary=join(dirname(require.resolve('opencode-v1/package.json')),metadata.bin.opencode);
  const home=join(process.env.PAASTACODE_HOME,'engine','local');await mkdir(home,{recursive:true});
  const header={Authorization:'Basic '+Buffer.from('opencode:synthetic-upgrade').toString('base64'),'Content-Type':'application/json'};
  const config=providerConfig([{id:'synthetic',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:1}],'synthetic','http://127.0.0.1:9');
  const legacy={...config,provider:{paasta:{...config.provider.paasta,npm:'@ai-sdk/openai-compatible'}}};
  const command=(await readFile(binary)).subarray(0,2).toString()==='#!'?[process.execPath,[binary]]:[binary,[]];
  const child=spawn(command[0],[...command[1],'serve','--hostname','127.0.0.1','--port','0'],{cwd:workspace,windowsHide:true,stdio:['ignore','pipe','ignore'],env:{...process.env,XDG_DATA_HOME:join(home,'data'),XDG_CONFIG_HOME:join(home,'config'),XDG_CACHE_HOME:join(home,'cache'),OPENCODE_SERVER_PASSWORD:'synthetic-upgrade',OPENCODE_CONFIG_CONTENT:JSON.stringify(legacy),OPENCODE_DISABLE_PROJECT_CONFIG:'true',OPENCODE_DISABLE_MODELS_FETCH:'true'}});
  const runtime=new CodeRuntime(workspace);
  try{
    const url=await new Promise((resolveReady,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Legacy engine did not start')),30000);
      child.once('error',reject);child.stdout.on('data',chunk=>{const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolveReady(match[0]);}});
    });
    const create=await fetch(url+'/session?directory='+encodeURIComponent(workspace),{method:'POST',headers:header,body:JSON.stringify({title:'Paasta upgrade sentinel'})});assert.equal(create.status,200);const session=await create.json();
    const saved=await fetch(url+'/session/'+session.id+'/message?directory='+encodeURIComponent(workspace),{method:'POST',headers:header,body:JSON.stringify({noReply:true,model:{providerID:'paasta',modelID:'synthetic'},parts:[{type:'text',text:'upgrade-history-sentinel: do not execute any commands'}]})});assert.equal(saved.status,200);
    await new Promise(done=>{child.once('exit',done);child.kill();});
    await runtime.start(config);
    assert.equal((await runtime.call('/session/'+session.id)).title,'Paasta upgrade sentinel');
    assert((await runtime.call('/session/'+session.id+'/message')).some(message=>message.parts.some(part=>part.text?.includes('upgrade-history-sentinel'))));
    assert.deepEqual(await runtime.call('/session/status'),{});
    await runtime.stop();await runtime.start(config);
    assert.equal((await runtime.call('/session/'+session.id)).id,session.id);
    assert((await runtime.call('/session/'+session.id+'/message')).some(message=>message.parts.some(part=>part.text?.includes('upgrade-history-sentinel'))));
    assert.deepEqual(await runtime.call('/session/status'),{});
  }finally{child.kill();await runtime.stop();assert(workspace.startsWith(await realpath(tmpdir()))&&workspace.includes('paastacode-upgrade-'));await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
