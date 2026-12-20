import test from 'node:test';
import assert from 'node:assert/strict';
import {modelPickerData,queryPickerGroup} from '../web/rune-model-picker-data.js';
const glm={id:'z-ai/glm',name:'مدل کدنویسی',codingSubscription:true,input_modalities:['text','file'],input_modalities_source:'paasta-subscription',supported_parameters:['tools','web_search'],input_toman_per_million:'100',output_toman_per_million:'100'};
const image={id:'image/bigger',name:'Vision',codingSubscription:true,input_modalities:['text','image'],input_modalities_source:'paasta-subscription',input_toman_per_million:200,output_toman_per_million:100};
const unknown={id:'unknown/path',name:'Unknown',codingSubscription:true,input_modalities:['text','image','file'],input_modalities_source:'unverified-subscription',input_toman_per_million:null,output_toman_per_million:3};
const state={billingStatus:{mode:'subscription',active:true},billingPricing:{mode:'subscription',active:true,weights:{[glm.id]:.1,[image.id]:.2}},directImageModels:[image.id,unknown.id,glm.id],directPdfModels:[],models:[unknown,image,glm]};
const overview={mode:'subscription',current:{burstSeconds:18000},credits:{burst:{total:100,used:30,remaining:70,resetAt:'2026-12-20T15:00:00Z'},week:{total:1000,used:100,remaining:900},period:{total:null,used:-4,remaining:null,resetAt:'unknown'}}};
test('funding rows are separated; published wallet rates are display-only while subscribed',()=>{
 const p=modelPickerData(state,overview),s=p.groups.subscription[2],w=p.groups.wallet[2];
 assert.equal(s.price.unit,'credits');assert.equal(s.rates,null);assert.equal(s.selectable,true);
 assert.equal(w.price.unit,'toman');assert.equal(w.rates.input,100);assert.equal(w.selectable,false);assert.equal(w.previewOnly,true);
 assert.equal(p.activeMode,'subscription');assert.equal(p.groups.wallet[0].price,null);
});
test('badges follow verified exact path, not public flags or matching a CLI name',()=>{
 const p=modelPickerData(state,overview);const [u,i,g]=p.groups.subscription;
 assert.deepEqual(u.badges,[]);assert.deepEqual(i.badges,['image']);assert.deepEqual(g.badges,['file','tools']);
 assert.equal(g.capabilities.webSearch,false);assert.equal(g.capabilities.image,false);
});
test('quota uses exact credit windows and only identifies a five-hour burst on configured duration',()=>{
 const p=modelPickerData(state,overview);assert.equal(p.quota.burst.remaining,70);assert.equal(p.quota.week.remaining,900);assert.equal(p.quota.period,null);
 assert.equal(p.quotaMeta.verifiedFiveHour,true);assert.equal(modelPickerData(state,{...overview,current:{burstSeconds:7200}}).quotaMeta.verifiedFiveHour,false);
 const stale=modelPickerData(state,{...overview,mode:'payg'});assert.equal(stale.quota.burst,null);assert.ok(stale.groups.subscription.every(a=>!a.selectable&&!a.price));
});
test('search is bilingual, unknowns sort last, and mixed currencies preserve original order',()=>{
 const p=modelPickerData(state,overview),s=p.groups.subscription,w=p.groups.wallet;
 assert.deepEqual(queryPickerGroup(s,{query:'كدنويسي',category:'coding'}).map(x=>x.id),[glm.id]);
 assert.deepEqual(queryPickerGroup(s,{category:'economic'}).map(x=>x.id),[glm.id,image.id]);
 assert.deepEqual(queryPickerGroup(s,{sort:'price-high'}).map(x=>x.id),[image.id,glm.id,unknown.id]);
 assert.deepEqual(queryPickerGroup([s[1],w[2]],{sort:'price-low'}),[s[1],w[2]]);
});
test('paused or different funding mode never borrows subscription pricing or badges',()=>{
 const p=modelPickerData({...state,billingStatus:{mode:'payg',active:true}},{mode:'payg'});
 assert.ok(p.groups.subscription.every(a=>!a.selectable&&!a.price&&!a.badges.length));
 assert.equal(p.groups.wallet[2].selectable,true);assert.deepEqual(p.groups.wallet[2].badges,['tools']);
 const paused=modelPickerData({...state,billingStatus:{mode:'paused',active:false}},null);
 assert.ok(paused.groups.wallet.every(a=>!a.selectable));
});
