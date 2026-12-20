import {readCloudSnapshot} from '../src/rune-cloud-snapshot.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const access={authenticated:true,cloudLinked:true,accountId:'user-a',tenantId:'tenant-a',revision:4,grants:['projects:read']};
function fixture({list=[{name:'project-one',status:'ready',configuration:'private'}],denied=false,rotate=false,initialMismatch=false}={}){
 const paths=[],seen=[];let identities=0;
 const deployment={async identity(){identities++;return {id:'user-a',tenantId:initialMismatch||rotate&&identities>1?'wrong':'tenant-a'};},
  async bindRead(){return {async verify(){return true;},async request(path){
   paths.push(path); if(denied)throw Object.assign(Error('unknown customer payload'),{status:403});
   if(path==='/api/projects')return {projects:list};
   if(path==='/api/projects/project-one/deployments')return {deployments:[{id:'one',status:'ready',logs:'private'}]};
   throw Error('Unexpected request');
  }};}};
 return {options:{approved:true,access:{...access},deployment,scopeCurrent:scope=>{seen.push(scope);return scope.accountId==='user-a'&&scope.tenantId==='tenant-a'&&scope.revision===4;}},paths,seen,identities:()=>identities};
}
test('requires explicit current read grant before even consulting the bound deployment',async()=>{
 for(const [patch,status] of [[{authenticated:false},'account-required'],[{cloudLinked:false},'cloud-connection-required'],[{grants:['projects:write']},'forbidden'],[{grants:[]},'forbidden']]){
  const f=fixture();const r=await readCloudSnapshot({...f.options,access:{...access,...patch}});assert.equal(r.status,status);assert.deepEqual(f.paths,[]);assert.equal(f.identities(),0);
 }
 const f=fixture();assert.equal((await readCloudSnapshot({...f.options,approved:false})).status,'not-authorized');
 assert.equal((await readCloudSnapshot({...f.options,project:'../wallet'})).status,'invalid-project');assert.equal(f.identities(),0);
});
test('keeps authenticated empty, explicitly forbidden and unavailable distinct',async()=>{
 const f=fixture({list:[]});const r=await readCloudSnapshot(f.options);assert.equal(r.status,'empty');assert.equal(r.projectCount,0);assert.equal(r.deploymentCount,null);
 const denied=await readCloudSnapshot(fixture({denied:true}).options);assert.equal(denied.status,'forbidden');assert.equal(denied.projectCount,null);
 const fail=fixture();fail.options.deployment.bindRead=async()=>{throw Error('offline');};assert.equal((await readCloudSnapshot(fail.options)).status,'unavailable');
});
test('node-to-native envelope contains bounded minimal inventory and selected history count only',async()=>{
 const f=fixture(),r=await readCloudSnapshot({...f.options,project:'project-one'});
 assert.equal(r.status,'ready');assert.equal(r.projectCount,1);assert.equal(r.deploymentCount,1);
 assert.deepEqual(r.projects,[{name:'project-one',status:'ready'}]);assert.equal(r.deploymentStatus,'ok');assert.equal(r.dispatchEnabled,false);assert.equal(r.costEffect,false);
 assert.deepEqual(f.paths,['/api/projects','/api/projects/project-one/deployments']);assert.equal(f.identities(),2);
 for(const banned of ['private','configuration','tenant-a','user-a','"id"','projects:read'])assert.ok(!JSON.stringify(r).includes(banned));
 const truncated=await readCloudSnapshot(fixture({list:Array.from({length:105},(_,i)=>({name:`project-${i}`,status:'ready'}))}).options);
 assert.equal(truncated.projectCount,100);assert.equal(truncated.projectsTruncated,true);
});
test('revoked or cross-tenant snapshots return no old count or project rows',async()=>{
 for(const f of [fixture({rotate:true}),fixture({initialMismatch:true})]){
  const r=await readCloudSnapshot(f.options);assert.equal(r.status,'stale-context');assert.equal(r.projectCount,null);assert.deepEqual(r.projects,[]);
 }
 const f=fixture();f.options.scopeCurrent=()=>false;assert.equal((await readCloudSnapshot(f.options)).status,'stale-context');assert.equal(f.identities(),0);
});
