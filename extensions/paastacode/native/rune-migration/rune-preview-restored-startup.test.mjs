import test from 'node:test';
import assert from 'node:assert/strict';
import {createRestoredPreviewStartup} from './rune-preview-restored-startup.mjs';
function fixture(){
 const initial={origin:'https://console.paasta.cloud',id:'fixture',tenantId:'tenant',revision:2};
 let identity=initial,millis=1,clear=0,read=0,install=0,forget=0,revoke=0;
 const options={optIn:true,vault:{restore:async()=>({owner:initial,expiresAt:10,credentials:{mock:true}}),forget:async()=>{forget++}},
 identify:async()=>identity,clock:()=>millis,scopeCurrent:()=>true,clear:()=>{clear++},revoke:async()=>{revoke++;return true},
 install:async()=>{install++;return {readOnly:true,close(){},readUsage:async()=>{read++;return {state:'subscription-preview-ready',quota:{burst:{unit:"credits",total:10,remaining:0,unexpected:"redact"}},unexpected:"redact",dispatchEnabled:false,walletFallback:false}}}}};
 return {options,wrong:()=>{identity={...initial,tenantId:'different'}},revise:()=>{identity={...initial,revision:3}},
 expire:()=>{millis=10},info:()=>({clear,read,install,forget,revoke})};
}
test('not enabled by default; wrong owner never installs',async()=>{
 const x=fixture();assert.throws(()=>createRestoredPreviewStartup({...x.options,optIn:false}));
 x.wrong();const s=createRestoredPreviewStartup(x.options);
 assert.equal((await s.start()).state,'guest'); assert.equal(x.info().install,0);
});
test('fresh same owner restores read-only and keeps legitimate zero',async()=>{
 const x=fixture(),s=createRestoredPreviewStartup(x.options);
 assert.deepEqual(await s.start(),{state:'signed-in-read-only',dispatchEnabled:false,walletFallback:false});
 const dto=await s.usage();assert.equal(dto.quota.burst.remaining,0);assert.equal(JSON.stringify(dto).includes("redact"),false);
 assert.equal(x.info().read,1);s.close();assert.equal((await s.usage()).state,'guest');
});
test('expiry and revision change clear without reading stale quota',async()=>{
 for(const stale of ['expire','revise']){
  const x=fixture(),s=createRestoredPreviewStartup(x.options);await s.start();x[stale]();
  assert.equal((await s.usage()).state,'guest');assert.equal(x.info().read,0);assert.equal(x.info().clear,2);
 }
});
test('forget never automatically revokes; explicit revoke re-attests and is one-shot',async()=>{
 const x=fixture(),s=createRestoredPreviewStartup(x.options);await s.start();
 assert.equal((await s.forget({confirmed:true})).state,'local-forgotten');assert.equal(x.info().revoke,0);
 await s.start();assert.equal((await s.forget({confirmed:true,remote:true})).state,'remote-revoked');
 assert.equal((await s.forget({confirmed:true,remote:true})).state,'remote-not-attempted');assert.equal(x.info().revoke,1);
});
test('change during async read discards captured quota',async()=>{
 const x=fixture(),initial=x.options.install;
 const s=createRestoredPreviewStartup({...x.options,install:async grant=>{
    const v=await initial(grant);return {...v,readUsage:async()=>{const result=await v.readUsage();x.revise();return result;}};
 }});
 await s.start();assert.equal((await s.usage()).state,'guest');assert.equal(x.info().clear,2);
});
