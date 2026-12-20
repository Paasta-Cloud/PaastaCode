import {readCloudSnapshot} from './rune-cloud-snapshot.mjs';

const origin='https://console.paasta.cloud';
const scopePath='/api/cli/context'; // OpenAPI cli-context: exact GET; x-paasta-scope: projects:read.
const slug=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(s);
const failedStates=new Set(['not-authorized','account-required','cloud-connection-required','forbidden','unavailable','stale-context','cancelled','invalid-project','project-not-in-snapshot','rate-limited']);
const readyStates=new Set(['ready','empty','project-not-in-snapshot']);
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=100?x:null;
function wire(state,summary=null){
 const active=readyStates.has(state)&&summary!==null;
 return {state,cloud:{access:active?'ready':state==='account-required'||state==='cloud-connection-required'?'account-required':'unavailable',
   projectCount:active&&!summary.projectsTruncated?count(summary.projectCount):null,
   deploymentCount:active&&!summary.deploymentsTruncated?count(summary.deploymentCount):null}};
}
function classify(error){return [401,403].includes(error?.status)?'forbidden':error?.status===429?'rate-limited':'unavailable';}
function scopeOf(owner){
 return owner?.authenticated===true&&id(owner.accountId)&&id(owner.tenantId)&&Number.isSafeInteger(owner.revision)&&owner.revision>=0?
  {accountId:owner.accountId,tenantId:owner.tenantId,revision:owner.revision}:null;
}
/**
 * Trusted staged launcher callback, for an already-current per-window/workspace controller.
 * Supply an explicitly authorized, already-connected PaastaDeployment; do not load a
 * legacy deployment file or use the base console or AI key as a cloud credential.
 * `readOwner` is the current authenticated local app observation; `scopeCurrent`
 * also checks the exact account/workspace/window/revision and credential generation.
 * No routes, login, retries, or grant issuance installed by this constructor.
 */
export function createRuneCloudPanelReader({deployment,readOwner,scopeCurrent,selection=()=>null}={}){
 if(typeof readOwner!=='function'||typeof scopeCurrent!=='function'||typeof selection!=='function')throw new TypeError('Trusted native cloud controller required');
 const same=scope=>scopeCurrent({...scope})===true;
 return async function readCloud({confirmed=false,signal}={}){
  if(confirmed!==true)return wire('not-authorized');
  if(signal?.aborted)return wire('cancelled');
  let current=()=>true;
  try{
   const owner=await readOwner({signal});
   if(signal?.aborted)return wire('cancelled');
   const scope=scopeOf(owner);
   if(!scope)return wire(owner?.authenticated===true?'unavailable':'account-required');
   if(!same(scope))return wire('stale-context');
   // Credentials stay opaque here. The production binding verifies the owner's actual token internally.
   const {account,connection}=deployment??{};
   if(account?.origin!==origin||connection?.origin!==origin||account?.clientId!=='paastacode'||connection?.clientId!=='paastacode-deploy'||
      !account.credentials||!connection.credentials||account===connection||account.credentials===connection.credentials||
      typeof deployment.bindRead!=='function'||typeof deployment.identity!=='function')return wire('cloud-connection-required');
   const base=account.credentials,cloud=connection.credentials;
   current=()=>!signal?.aborted&&same(scope)&&deployment.account===account&&deployment.connection===connection&&
    account.credentials===base&&connection.credentials===cloud;
   if(!current())return wire('stale-context');
   const project=selection({...scope});
   if(project!==null&&(typeof project!=='string'||!slug.test(project)))return wire('invalid-project');
   const identity=await deployment.identity();
   if(!current()||identity?.id!==scope.accountId||identity?.tenantId!==scope.tenantId)return wire(signal?.aborted?'cancelled':'stale-context');
   const binding=await deployment.bindRead();
   if(!current()||await binding.verify()!==true||!current())return wire(signal?.aborted?'cancelled':'stale-context');
   // Neither the device client ID nor a local checkbox proves a grant. A documented
   // projects:read control-plane call must succeed under the separate credential,
   // and its documented tenant shape must match the verified owner.
   const checked=await binding.request(scopePath);
   if(!current()||await binding.verify()!==true||!current())return wire(signal?.aborted?'cancelled':'stale-context');
   if(!id(checked?.tenant?.id)||!Array.isArray(checked?.clusters)||!Array.isArray(checked?.plans))return wire('unavailable');
   if(checked.tenant.id!==scope.tenantId)return wire('stale-context');
   const data=await readCloudSnapshot({approved:true,deployment,scopeCurrent:current,project,signal,
    access:{authenticated:true,cloudLinked:true,...scope,grants:['projects:read']}});
   if(!current())return wire(signal?.aborted?'cancelled':'stale-context');
   return wire(readyStates.has(data.status)||failedStates.has(data.status)?data.status:'unavailable',data);
  }catch(error){
   if(signal?.aborted)return wire('cancelled');
   try{if(!current())return wire('stale-context');}catch{return wire('stale-context');}
   return wire(classify(error));
  }
 };
}

// Adapter to be called only after the parent binder vets the private pipe nonce,
// sequence and deliberate native click. This function is not itself a pipe listener.
// The v1 count-only action accepts no project name, grant, URI, or credential.
export async function readRuneCloudPanelPacket({command,seq,readCloud,signal}={}){
 if(command!=='cloud-snapshot'||!Number.isSafeInteger(seq)||seq<1||typeof readCloud!=='function')return null;
 const result=await readCloud({confirmed:true,signal});
 const state=readyStates.has(result?.state)||failedStates.has(result?.state)?result.state:'unavailable';
 const expected=state==='account-required'||state==='cloud-connection-required'?'account-required':
  readyStates.has(state)&&result?.cloud?.access==='ready'?'ready':'unavailable';
 return {seq,state:'cloud-'+state,cloud:{access:expected,projectCount:expected==='ready'?count(result.cloud.projectCount):null,
  deploymentCount:expected==='ready'?count(result.cloud.deploymentCount):null}};
}
