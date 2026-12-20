import {readRuneCloudProjectInventory} from './rune-cloud-project-inventory.mjs';

const scopeName='projects:read';
const slug=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(s);
const snap=(status,extra={})=>({schemaVersion:1,status,readOnly:true,dispatchEnabled:false,costEffect:false,
  projectCount:null,deploymentCount:null,projects:[],projectsTruncated:false,deploymentsTruncated:false,...extra});
function matches(identity,scope){return identity?.id===scope.accountId&&identity?.tenantId===scope.tenantId;}
function classify(status){
 if(status==='permission-required')return 'forbidden';
 if(status==='not-authorized')return 'not-authorized';
 return ['cancelled','stale-context','invalid-project','project-not-in-snapshot','rate-limited'].includes(status)?status:'unavailable';
}
function accessScope(input){
 if(!id(input.accountId)||!id(input.tenantId)||!Number.isSafeInteger(input.revision)||input.revision<0)return null;
 return {accountId:input.accountId,tenantId:input.tenantId,revision:input.revision};
}
/**
 * Read-only Node side of the native PaastaCloud page. `access`, `deployment`, and
 * `scopeCurrent` must be supplied by the owning trusted launcher; never accept
 * them, a scope name, a URI, or arbitrary route from renderer/stdio. `project`
 * may originate from a visible existing row; inventory checks current membership.
 */
export async function readCloudSnapshot({approved=false,access,deployment,scopeCurrent,project=null,signal}={}){
 if(approved!==true)return snap('not-authorized');
 if(signal?.aborted)return snap('cancelled');
 if(project!==null&&(typeof project!=='string'||!slug.test(project)))return snap('invalid-project');
 if(access?.authenticated!==true)return snap('account-required');
 if(access.cloudLinked!==true)return snap('cloud-connection-required');
 const scope=accessScope(access);
 if(!scope||typeof scopeCurrent!=='function'||typeof deployment?.identity!=='function')return snap('unavailable');
 const granted=()=>Array.isArray(access.grants)&&access.grants.length<=64&&access.grants.includes(scopeName);
 const current=()=>!signal?.aborted&&granted()&&scopeCurrent({...scope})===true;
 const interrupted=()=>snap(signal?.aborted?'cancelled':'stale-context');
 if(!granted())return snap('forbidden');
 try{
  if(!current())return interrupted();
  if(!matches(await deployment.identity(),scope)||!current())return interrupted();
  const inventory=await readRuneCloudProjectInventory({approved:true,deployment,scopeCurrent:current,project,signal});
  if(!current())return interrupted();
  if(inventory.status!=='ready'&&inventory.status!=='project-not-in-snapshot')return snap(classify(inventory.status));
  if(!matches(await deployment.identity(),scope)||!current())return interrupted();
  const detail=inventory.selected?.deployments;
  const projects=inventory.projects.map(({name,status})=>({name,status}));
  const state=inventory.status==='project-not-in-snapshot'?inventory.status:projects.length?'ready':'empty';
  return snap(state,{projectCount:projects.length,projects,projectsTruncated:inventory.truncated===true,
    deploymentCount:detail?.status==='ok'?detail.items.length:null,deploymentsTruncated:detail?.truncated===true,
    ...(detail?{deploymentStatus:detail.status==='permission-required'?'forbidden':detail.status}:{}),
  });
 }catch(error){
  try{if(!current())return interrupted();}catch{return interrupted();}
  return snap([401,403].includes(error?.status)?'forbidden':error?.status===429?'rate-limited':'unavailable');
 }
}
