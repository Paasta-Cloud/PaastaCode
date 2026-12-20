import {readRuneCloudProjectInventory} from '../src/rune-cloud-project-inventory.mjs';
import {PaastaDeployment} from '../src/deployment.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const owner={id:'fixture-account',tenantId:'fixture-tenant'};
function make({stale=false,cliFallback=false}={}){
 const paths=[], base={origin:'https://console.paasta.cloud',credentials:{token:'base-private'},async identity(){return owner;}}, connect={credentials:{token:'deploy-private'},async load(){},async identity(){return owner;},async request(path,opts){
  paths.push(path);assert.equal(opts?.token,'deploy-private');assert.equal(opts.method,undefined);
  if(path==='/api/projects'&&cliFallback)throw Object.assign(Error('limited grant'),{status:403});
  if(path==='/api/projects'||path==='/api/cli/context')return {projects:[{name:'example',status:'ready',configuration:'SECRET',domain:'private.example'},{name:'two',status:'raw secret'}]};
  if(path==='/api/projects/example/deployments'){
   if(stale)this.credentials={token:'another'};
   return {deployments:[{id:'build-one',status:'ready',active:true,created_at:'2026-12-19T13:00:00Z',logs:'SECRET'},{id:'sk-private-secrets-abcdefghi',status:'ready'}]};
  }
  throw Error('Unexpected request');
 }};
 const deployment=new PaastaDeployment({workspace:process.cwd(),account:base,deploymentAccount:connect,execute:()=>{throw Error('CLI binary execution not permitted');}});
 return {deployment,scopeCurrent:()=>true,paths};
}
test('exact owned project and deployment collections use production bound GET; strip raw data',async()=>{
 const f=make(),r=await readRuneCloudProjectInventory({approved:true,...f,project:'example'});
 assert.equal(r.status,'ready');assert.equal(r.readOnly,true);assert.equal(r.dispatchEnabled,false);assert.equal(r.costEffect,false);
 assert.deepEqual(f.paths,['/api/projects','/api/projects/example/deployments']);
 assert.deepEqual(r.projects,[{name:'example',status:'ready'},{name:'two',status:'unknown'}]);
 assert.deepEqual(r.selected,{name:'example',deployments:{status:'ok',items:[{id:'build-one',status:'ready',active:true,createdAt:'2026-12-19T13:00:00Z'}],truncated:false}});
 for(const banned of ['base-private','deploy-private','SECRET','private.example','fixture-tenant'])assert.ok(!JSON.stringify(r).includes(banned));
});
test('limited existing read grant still uses old fixed CLI context fallback, not an auth renewal',async()=>{
 const f=make({cliFallback:true}),r=await readRuneCloudProjectInventory({approved:true,...f});
 assert.equal(r.status,'ready');assert.equal(r.projects.length,2);
 assert.deepEqual(f.paths,['/api/projects','/api/cli/context']);
});
test('selection outside scoped list does not query history or infer a forbidden project exists',async()=>{
 const f=make();
 const malformed=await readRuneCloudProjectInventory({approved:true,...f,project:'../../wallet'});
 const denied=await readRuneCloudProjectInventory({approved:false,...f,project:'example'});
 const absent=await readRuneCloudProjectInventory({approved:true,...f,project:'another-tenant'});
 assert.equal(malformed.status,'invalid-project');assert.equal(denied.status,'not-authorized');assert.equal(absent.status,'project-not-in-snapshot');
 assert.equal(absent.selected,null);assert.deepEqual(f.paths,['/api/projects']);
});
test('token rotation, local scope expiry, and cancelled reads yield no stale projects',async()=>{
 const f=make({stale:true}),r=await readRuneCloudProjectInventory({approved:true,...f,project:'example'});
 assert.equal(r.status,'stale-context');assert.deepEqual(r.projects,[]);assert.equal(r.selected,null);
 const never={bindRead:async()=>{throw Error('Unexpected read');}};
 const changed=await readRuneCloudProjectInventory({approved:true,deployment:never,scopeCurrent:()=>false});
 const cancelled=await readRuneCloudProjectInventory({approved:true,deployment:never,scopeCurrent:()=>true,signal:AbortSignal.abort()});
 assert.equal(changed.status,'stale-context');assert.equal(cancelled.status,'cancelled');
});
test('known scope denied does not mint permissions; no external resource calls',async()=>{
 const calls=[];
 const r=await readRuneCloudProjectInventory({approved:true,scopeCurrent:()=>true,deployment:{bindRead:async()=>({verify:async()=>true,request:async p=>{calls.push(p);throw Object.assign(Error('missing grant details SECRET'),{status:403});}})}});
 assert.equal(r.status,'permission-required');assert.deepEqual(calls,['/api/projects']);assert.deepEqual(r.projects,[]);
 assert.ok(!JSON.stringify(r).includes('SECRET'));
});
