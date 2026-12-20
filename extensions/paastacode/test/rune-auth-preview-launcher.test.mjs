import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {inertRuneRuntime,verifiedAuthorizationUrl,startRuneAuthPreviewService,windowsAuthPreviewArgs} from '../native/rune-migration/launch-rune-auth-preview.mjs';

test('only the exact official single-code authorization address is eligible',()=>{
 const official='https://console.paasta.cloud/cli/authorize?code=AAA1-BBB2';
 assert.equal(verifiedAuthorizationUrl(official),official);
 for(const val of [official+'&code=ZZZ-ZZZ',official.replace('.cloud','.cloud.invalid'),official.replace('https','http'),official+'#fragment',official.replace('AAA1','A%41A1'),official.replace('/cli','/wallet')])assert.equal(verifiedAuthorizationUrl(val),null);
});
test('no engine start or model tools possible in inert stage',async()=>{
 const runtime=inertRuneRuntime();await runtime.start({});assert.equal(runtime.url,null);
 assert.deepEqual(await runtime.call('/session'),[]);
 for(const [path,opt] of [['/session',{method:'POST'}],['/permission',{}],['/session/fixture/prompt',{}]])
  await assert.rejects(runtime.call(path,opt),{code:'staged-runtime-is-read-only'});
});
test('native launch only targets owned loopback and requests the branded Persian sidebar',()=>{
 assert.deepEqual(windowsAuthPreviewArgs('http://127.0.0.1:8082'),['--server','http://127.0.0.1:8082','--no-local-server','--paasta-brand','--paasta-sessions-sidebar','--language','fa','--paasta-native-panel-ipc']);
 for(const val of ['https://console.paasta.cloud','http://127.0.0.1:8082/wallet','http://user@127.0.0.1:8082'])assert.throws(()=>windowsAuthPreviewArgs(val),{code:'unsafe-native-bridge'});
});
test('actual PaastaAccount + app + private broker sign-in and footer read; only official paths mocked',async()=>{
 const parent=await realpath(tmpdir()),profile=await mkdtemp(join(parent,'paastacode-rune-auth-preview-'));
 process.env.PAASTACODE_HOME=join(profile,'state');let stage,broker,accountInstance;const calls=[];
 const {createRuneNativeOnboarding}=await import('../src/rune-native-onboarding.mjs');
 const {readRuneSidebarAccount}=await import('../src/rune-native-panel-stdio.mjs');
 const fetchReal=globalThis.fetch, id='12345678-4321-4123-8123-123456789012', tenantId='12345678-4321-4123-8123-123456789013';
 const owner={id,tenantId},account={...owner,name:'Synthetic Paasta',balanceToman:7200},context={account,coding:{mode:'subscription',active:true},features:{},models:[{id:"fixture/coding",name:"Fixture coding",codingSubscription:true,supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200}]};
 const code='AAA1-BBB2',url='https://console.paasta.cloud/cli/authorize?code='+code;
 globalThis.fetch=async (input,opts)=>{
  const u=new URL(input),route=(opts?.method??'GET')+' '+u.pathname;
  if(u.protocol==='http:'&&u.hostname==='127.0.0.1')return fetchReal(input,opts);
  assert.equal(u.origin,'https://console.paasta.cloud');calls.push(route);
  if(route==='POST /api/cli/device')return Response.json({clientId:'paastacode',verificationUriComplete:url,userCode:code,deviceCode:'fixture-device-never-exposed',expiresIn:300});
  if(route==='POST /api/cli/device/token')return Response.json({token:'paasta_'+'z'.repeat(43)});
  if(route==='GET /api/paastacode/identity')return Response.json(owner);
  if(route==='GET /api/paastacode/connection')return Response.json(context);
  if(route==='GET /api/paastacode/subscription')return Response.json({mode:'subscription',account});
  if(route==='POST /api/paastacode/connection')return Response.json({key:'fixture-api-key',dailyLimitToman:100});
  if(route==='GET /api/ai/v1/models')return Response.json({data:[{id:'fixture/coding',input_modalities:['text']}]});
  throw Error('Forbidden mock transport target');
 };
 try{
  stage=await startRuneAuthPreviewService({profile,accountFactory:async({state,PreviewAccount})=>{
   accountInstance=new PreviewAccount('https://console.paasta.cloud',state,{owner});return accountInstance;
  }});
  assert.deepEqual(calls,[]);
  const base=stage.bridge.url, headers={Authorization:'Basic '+Buffer.from('opencode:'+stage.bridge.nativeEnvironment().OPENCODE_SERVER_PASSWORD).toString('base64')};
  const get=path=>fetch(base+path,{headers});
  assert.deepEqual(await (await get('/api/model')).json(),{data:[]});
  assert.equal((await get('/api/account/overview')).status,404);
  for(const path of ['/api/login/start','/api/login','/api/connect','/api/prompt','/api/v2/edit/wallet/quote','/api/v2/edit/apply','/api/session'])
    assert.equal((await fetch(base+path,{headers,method:'POST'})).status,405);
  assert.deepEqual(calls,[]);
  let now=0,opened=null;
  broker=createRuneNativeOnboarding({app:stage.app,isCurrent:()=>true,clock:()=>now,openAuthorization:async value=>{opened=verifiedAuthorizationUrl(value);return opened!==null;}});
  assert.equal((await broker.begin({confirmed:false})).state,'confirmation-required');assert.deepEqual(calls,[]);
  assert.equal((await broker.begin({confirmed:true})).state,'browser-approval-required');assert.equal(opened,null);
  assert.equal((await broker.openAuthorization({confirmed:true})).state,'waiting');assert.equal(opened,url);
  now=4000;
  assert.equal((await broker.poll()).state,'subscription-enable-required');
  assert.ok(calls.includes('GET /api/paastacode/identity'));
  assert.deepEqual(await readRuneSidebarAccount({app:stage.app,isCurrent:()=>true}),{name:'Synthetic Paasta',balanceToman:7200});
  assert.ok(calls.includes('GET /api/paastacode/subscription'));
  assert.equal((await broker.enableSubscription({confirmed:true})).state,'subscription-configured');
  await assert.rejects(accountInstance.request('/api/paastacode/subscription',{method:'POST'}),{code:'preview-account-action-denied'});
  await assert.rejects(accountInstance.request('/api/coding/wallet'),{code:'preview-account-action-denied'});
  assert.deepEqual(await (await get('/api/model')).json(),{data:[]});
 }finally{
  globalThis.fetch=fetchReal;broker?.close();
  await stage?.bridge.close();await stage?.app.close();
  if(dirname(profile)===parent&&basename(profile).startsWith('paastacode-rune-auth-preview-'))await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:120});
 }
});