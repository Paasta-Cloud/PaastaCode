import {readRuneModelUsage} from '../src/rune-model-usage-read.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const scope={accountId:'alice',tenantId:'team-a',revision:4};
const model={id:'vendor/text',name:'Name\u202e',codingSubscription:true,supported_parameters:['tools'],input_modalities:['text'],input_modalities_source:'paasta-subscription',input_toman_per_million:100,output_toman_per_million:200};
const state={connected:true,configured:true,codingGate:null,account:{id:'alice',tenantId:'team-a',token:'secret-hidden'},accountRevision:4,billingStatus:{mode:'subscription',active:true},billingPricing:{mode:'subscription',active:true,weights:{[model.id]:.2}},models:[model]};
const overview={mode:'subscription',balanceToman:900000,credits:{burst:{total:100,used:10,remaining:90}},current:{burstSeconds:18000}};
const envelope=value=>({scope,value});
const defaults={approved:true,readState:async()=>envelope(state),readOverview:async()=>envelope(overview),scopeCurrent:()=>true};
test('requires authorization before any callback',async()=>{
 let calls=0;
 const result=await readRuneModelUsage({...defaults,approved:false,scopeCurrent:()=>{calls++;return true}});
 assert.equal(result.status,'not-authorized');assert.equal(calls,0);assert.equal(result.view,null);
});
test('read-only view confirms scope; no credentials, account IDs, balance, wallet fallback or dispatch',async()=>{
 const observed=[];
 const result=await readRuneModelUsage({...defaults,readState:async a=>{observed.push(a.scope);return envelope(state)},readOverview:async a=>{observed.push(a.scope);return envelope(overview)}});
 assert.deepEqual(observed,[null,scope,scope]);assert.equal(result.status,'ready');assert.equal(result.schemaVersion,1);
 assert.equal(result.dispatchEnabled,false);assert.equal(result.walletFallback,false);assert.equal(result.readOnly,true);
 const row=result.view.groups.subscription[0];assert.equal(row.selectable,false);assert.equal(row.eligibleOnLegacyRoute,true);assert.equal(row.name,'Name');
 assert.equal(result.view.quota.burst.remaining,90);assert.equal(result.view.quotaMeta.verifiedFiveHour,true);
 for(const banned of ['alice','team-a','secret-hidden','900000'])assert.equal(JSON.stringify(result).includes(banned),false);
});
for(const [field,value] of [['accountId','mallory'],['tenantId','team-b'],['revision',5]])test(`overview ${field} mismatch yields no partial projection`,async()=>{
 const result=await readRuneModelUsage({...defaults,readOverview:async()=>({scope:{...scope,[field]:value},value:overview})});
 assert.equal(result.status,'stale-context');assert.equal(result.view,null);
});
test('switched credential generation, changed state body, and revisionless overview all fail closed',async()=>{
 let call=0;
 const changed=await readRuneModelUsage({...defaults,readState:async()=>envelope(++call===1?state:{...state,account:{...state.account,tenantId:'team-b'}})});
 const revisionless=await readRuneModelUsage({...defaults,readOverview:async()=>({value:overview})});
 let generation=1;
 const changedGen=await readRuneModelUsage({...defaults,readOverview:async()=>{++generation;return envelope(overview)},scopeCurrent:()=>generation===1});
 for(const r of [changed,revisionless,changedGen]){assert.equal(r.status,'stale-context');assert.equal(r.view,null);}
});
test('cancelled or not configured makes no usage call, duplicates do not become model rows',async()=>{
 let calls=0;
 const aborted=await readRuneModelUsage({...defaults,signal:AbortSignal.abort(),readOverview:async()=>{calls++}});
 const setup=await readRuneModelUsage({...defaults,readState:async()=>envelope({...state,configured:false}),readOverview:async()=>{calls++}});
 const duplicate=await readRuneModelUsage({...defaults,readState:async()=>envelope({...state,models:[model,{...model,name:'other'}]})});
 assert.equal(calls,0);assert.equal(aborted.status,'cancelled');assert.equal(setup.status,'setup-required');
 assert.equal(duplicate.status,'ready');assert.deepEqual(duplicate.view.groups,{subscription:[],wallet:[]});
});
