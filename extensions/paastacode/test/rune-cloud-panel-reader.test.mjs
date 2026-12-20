import {createRuneCloudPanelReader,readRuneCloudPanelPacket} from '../src/rune-cloud-panel-reader.mjs';
import {PaastaDeployment} from '../src/deployment.mjs';
import {PassThrough} from 'node:stream';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
const origin='https://console.paasta.cloud';
const uuid={id:'fixture-account',tenantId:'fixture-tenant'};
const scope={authenticated:true,accountId:uuid.id,tenantId:uuid.tenantId,revision:7};
function fixture({cloudLinked=true,contextStatus='ok',differentAccount=false,count=2}={}){
 const paths=[],checks=[];let current=true;
 const base={origin,clientId:'paastacode',credentials:{token:'fixture-console'},identity:async()=>uuid};
 const cloud={origin,clientId:'paastacode-deploy',credentials:cloudLinked?{token:'fixture-deployment'}:null,async load(){},
  identity:async()=>differentAccount?{...uuid,tenantId:'other'}:uuid,
  async request(path,opts){
   assert.equal(opts.token,'fixture-deployment');paths.push(path);
   if(path==='/api/cli/context'){
    if(contextStatus==='forbidden')throw Object.assign(Error('no grant'),{status:403});
    if(contextStatus==='invalidated')current=false;
    if(contextStatus==='malformed')return {tenant:{id:uuid.tenantId}};
    return {tenant:{id:contextStatus==='wrong-tenant'?'other':uuid.tenantId},clusters:[],plans:[],private:'do-not-show'};
   }
   if(path==='/api/projects')return {projects:Array.from({length:count},(_,i)=>({name:`project-${i}`,status:'ready',configuration:'private'}))};
   if(path==='/api/projects/project-0/deployments')return {deployments:[{id:'one',status:'ready',logs:'private'}]};
   throw Error('Forbidden mock transport target');
  }};
 const deployment=new PaastaDeployment({workspace:process.cwd(),account:base,deploymentAccount:cloud,execute(){throw Error('No cli binary');}});
 const reader=createRuneCloudPanelReader({deployment,readOwner:async()=>scope,scopeCurrent:s=>{
  checks.push(s);return current&&s.accountId===uuid.id&&s.tenantId===uuid.tenantId&&s.revision===7;
 },selection:()=> 'project-0'});
 return {reader,paths,checks};
}
test('private channel fake end-to-end maps the same-account verified control plane to Rust count-only DTO',async()=>{
 const f=fixture(),toNative=new PassThrough();
 const fakeValidatedBinderAction=async()=>{
  const packet=await readRuneCloudPanelPacket({command:'cloud-snapshot',seq:7,readCloud:f.reader});
  toNative.write('PAASTA-RUNE-PANEL/1 '+JSON.stringify(packet)+'\n');
 };
 const data=once(toNative,'data');await fakeValidatedBinderAction();
 const [bytes]=await data;
 const actual=JSON.parse(bytes.toString().slice('PAASTA-RUNE-PANEL/1 '.length));
 assert.deepEqual(actual,{seq:7,state:'cloud-ready',cloud:{access:'ready',projectCount:2,deploymentCount:1}});
 assert.deepEqual(f.paths,['/api/cli/context','/api/projects','/api/projects/project-0/deployments']);
 for(const banned of ['private','configuration','fixture-account','fixture-tenant','fixture-console','fixture-deployment','project-0'])assert.ok(!bytes.toString().includes(banned));
});
test('no user click, no separate cloud credential or mismatched tenant all avoid project reads',async()=>{
 const f=fixture();assert.equal((await f.reader({confirmed:false})).state,'not-authorized');assert.deepEqual(f.paths,[]);
 const none=fixture({cloudLinked:false});const r=await none.reader({confirmed:true});assert.equal(r.state,'cloud-connection-required');assert.equal(r.cloud.access,'account-required');assert.deepEqual(none.paths,[]);
 const mismatch=fixture({differentAccount:true});assert.equal((await mismatch.reader({confirmed:true})).state,'unavailable');assert.deepEqual(mismatch.paths,[]);
});
test('successful device identity alone does not grant cloud reads; verify scope response and current owner',async()=>{
 for(const [x,expected] of [['forbidden','forbidden'],['invalidated','stale-context'],['wrong-tenant','stale-context'],['malformed','unavailable']]){
  const f=fixture({contextStatus:x});const r=await f.reader({confirmed:true});
  assert.equal(r.state,expected);assert.deepEqual(r.cloud,{access:'unavailable',projectCount:null,deploymentCount:null});assert.deepEqual(f.paths,['/api/cli/context']);
 }
});
test('counts cannot misrepresent truncated data; wrong command/noncurrent do not run',async()=>{
 const f=fixture({count:105});const r=await f.reader({confirmed:true});assert.equal(r.cloud.projectCount,null);assert.equal(r.cloud.deploymentCount,1);
 assert.equal(await readRuneCloudPanelPacket({command:'wallet',seq:1,readCloud:()=>{throw Error('Do not call');}}),null);
 const empty=fixture({count:0});const e=await empty.reader({confirmed:true});assert.equal(e.cloud.projectCount,0);assert.equal(e.state,'project-not-in-snapshot');
});
