import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const module={exports:{}}, source=readFileSync(new URL('../native/rune-migration/plugins/paasta-hub/model-usage-view.js',import.meta.url),'utf8');
runInNewContext(source,{module});
const {createModelUsageView,modelRows}=module.exports;
const row=(id,group,price,attrs={})=>({id,group,name:id,selectable:false,previewOnly:true,categories:['coding'],price:{unit:group==='wallet'?'toman':'credits',value:price,tokens:1e6,inputShare:.9,outputShare:.1,cacheShare:0,estimate:true},capabilities:{},badges:[],...attrs});
const fixture={schemaVersion:1,status:'ready',readOnly:true,dispatchEnabled:false,walletFallback:false,view:{activeMode:'subscription',groups:{
 subscription:[row('a/large','subscription',2.1234,{name:'مدل تصویر',badges:['image','tools'],capabilities:{image:true,tools:false}}),row('b/small','subscription',.5,{name:'مدل کدنویسی'}),row('c/unknown','subscription',null)],wallet:[row('w/wallet','wallet',5300)]},
 quota:{burst:{unit:'credits',total:100,used:10,remaining:90,resetAt:'2026-12-20T15:00:00Z'},week:null,period:null},quotaMeta:{burstSeconds:18000,verifiedFiveHour:true}}};
function surface(lang='fa'){
 let data=fixture,value='',notify;const make=kind=>(p,c=[])=>({kind,p,c});
 const ui={text:(label,p)=>({kind:'text',label,p,c:[]}),button:make('button'),col:make('col'),row:make('row'),frame:make('frame'),field:make('field')};
 const editor={Text:()=>value,SetText:v=>{value=v;notify?.();},Changed:{Connect(cb){notify=cb;}}};
 const view=createModelUsageView({ctx:{CreateEditor:()=>editor},ui,changed:{Fire(){}},read:()=>data,language:()=>lang});
 const nodes=(n=view.render())=>[n,...n.c.flatMap(x=>nodes(x))];
 const labels=()=>nodes().filter(x=>x.kind==='text').map(x=>x.label);
 const click=key=>nodes().find(x=>x.p?.key==='paasta-data-'+key).p.onPress();
 return {labels,click,editor,replace:v=>{data=v;},view};
}
test('native picker searches Persian, sorts one funding unit and hides unsupported badges',()=>{
 const s=surface();assert.ok(s.labels().includes('تصویر'));assert.ok(!s.labels().includes('ابزار'));
 assert.ok(s.labels().some(x=>x.includes('2.1234')));
 s.click('sort-low');assert.ok(s.labels().indexOf('مدل کدنویسی')<s.labels().indexOf('مدل تصویر'));
 s.editor.SetText('كدنويسي');assert.ok(s.labels().includes('مدل کدنویسی'));assert.ok(!s.labels().includes('مدل تصویر'));
 s.editor.SetText('');s.click('funding-wallet');assert.ok(s.labels().some(x=>x.includes('5,300 تومان')));assert.ok(!s.labels().includes('مدل تصویر'));
});
test('usage labels exact windows and hides partially trusted previews and stale content',()=>{
 const s=surface('en');s.click('tab-usage');assert.ok(s.labels().includes('5-hour'));assert.ok(s.labels().some(x=>x.includes('Remaining: 90 credits')));
 s.replace({...fixture,view:{...fixture.view,quotaMeta:{burstSeconds:7200,verifiedFiveHour:true}}});assert.ok(s.labels().includes('Short window'));
 s.replace({...fixture,status:'stale-context'});assert.ok(s.labels().includes('The account changed; previous data is hidden.'));assert.ok(!s.labels().some(x=>x.includes('90')));
 s.replace({...fixture,walletFallback:true});assert.ok(s.labels().includes('Verified model and usage data is unavailable.'));
});
test('model rows never accept enabled rows, malformed price units or exaggerated values',()=>{
 const bad={groups:{wallet:[row('x/x','wallet',1,{selectable:true}),row('y/y','wallet',2,{price:{...fixture.view.groups.subscription[0].price}}),row('z/z','wallet',Infinity)]}};
 const rows=modelRows(bad,'wallet',{sort:'low'});
 assert.equal(rows.length,2);assert.equal(rows[0].price,null);assert.equal(rows[1].price,null);
});
