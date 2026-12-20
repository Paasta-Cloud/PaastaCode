import {createPaastaCloudOverview} from './paasta-cloud-overview.mjs';

// Documented `projects:read` REST: GET /api/projects and GET /api/projects/{name}/deployments.
// The production deployment binding retains its own fixed CLI/MCP read-only fallbacks.
const projectList='/api/projects';
const slug=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const idPattern=/^[a-z0-9][a-z0-9_.-]{0,99}$/i;
const secretLike=/^(?:paasta(?:[_-]ai)?[_-]|sk[_-]|gh[pousr][_-])(?=[a-z0-9_-]{18,}$)/i;
const statuses=new Set(['active','available','building','cancelled','canceled','completed','creating','degraded','deleted','deleting','deployed','deploying','disabled','enabled','error','expired','failed','healthy','inactive','initializing','maintenance','pending','processing','provisioning','queued','ready','registered','restoring','running','stopped','stopping','succeeded','success','suspended','unavailable','unhealthy','updating','uploading','verifying','warning']);
const safeSlug=x=>typeof x==='string'&&slug.test(x)&&!secretLike.test(x);
const safeId=x=>typeof x==='string'&&idPattern.test(x)&&!secretLike.test(x);
const label=x=>typeof x==='string'&&statuses.has(x.toLowerCase())?x.toLowerCase():'unknown';
const empty=(status,extra={})=>({schemaVersion:1,status,readOnly:true,dispatchEnabled:false,costEffect:false,projects:[],truncated:false,selected:null,...extra});
function failure(error){return [401,403].includes(error?.status)?'permission-required':error?.status===429?'rate-limited':'unavailable';}
function rows(raw){
 if(!Array.isArray(raw?.projects))return null;
 const source=raw.projects.slice(0,100),counts=new Map();
 for(const row of source)if(safeSlug(row?.name))counts.set(row.name,(counts.get(row.name)??0)+1);
 const projects=source.filter(row=>counts.get(row?.name)===1).map(row=>({name:row.name,status:label(row.status)}));
 return source.length&&!projects.length?null:{projects,truncated:raw.projects.length>100};
}
function deploymentRows(snapshot){
 const status=snapshot?.status==='ok'?'ok':snapshot?.status==='forbidden'?'permission-required':'unavailable';
 if(status!=='ok')return {status,items:[],truncated:false};
 const seen=new Set(),items=[];
 for(const row of snapshot.items.slice(0,100)){
  if(!safeId(row?.id)||seen.has(row.id))continue;
  seen.add(row.id);items.push({id:row.id,status:label(row.status),active:typeof row.active==='boolean'?row.active:null,createdAt:row.createdAt??null});
 }
 return {status:snapshot.items.length&&!items.length?'unavailable':'ok',items,truncated:snapshot.truncated===true};
}

/**
 * Trusted native controller only. Pass the app's same-account `PaastaDeployment` instance
 * and a predicate bound to the exact approved window/workspace/revision plus account owner.
 * This function has no endpoints of its own, accepts no origin and returns no credential,
 * arbitrary URLs, provider objects, configuration, source, environment, logs or wallet data.
 */
export async function readRuneCloudProjectInventory({approved=false,deployment,scopeCurrent,project=null,signal}={}){
 if(approved!==true)return empty('not-authorized');
 if(signal?.aborted)return empty('cancelled');
 if(project!==null&&!safeSlug(project))return empty('invalid-project');
 if(typeof deployment?.bindRead!=='function'||typeof scopeCurrent!=='function')return empty('unavailable');
 const current=()=>!signal?.aborted&&scopeCurrent()===true;
 const interrupted=()=>empty(signal?.aborted?'cancelled':'stale-context');
 try{
  if(!current())return interrupted();
  const binding=await deployment.bindRead();
  if(!current())return interrupted();
  if(typeof binding?.request!=='function'||typeof binding?.verify!=='function')return empty('unavailable');
  if(await binding.verify()!==true||!current())return interrupted();
  const expectedHistory=project===null?null:projectList+'/'+project+'/deployments';
  // Only the two approved fixed calls can escape this function. Do not mount overview().
  const request=async path=>{
   if(!current()||(path!==projectList&&path!==expectedHistory))throw new Error('Unapproved project read');
   const value=await binding.request(path);
   if(!current())throw new Error('Project scope changed');
   return value;
  };
  let list;
  try{list=rows(await request(projectList));}catch(e){if(!current()||await binding.verify()!==true||!current())return interrupted();return empty(failure(e));}
  if(await binding.verify()!==true||!current())return interrupted();
  if(!list)return empty('unavailable');
  if(project===null)return empty('ready',list);
  if(!list.projects.some(row=>row.name===project))return empty('project-not-in-snapshot',list);
  const history=await createPaastaCloudOverview({request}).projectDeployments(project);
  if(await binding.verify()!==true||!current())return interrupted();
  return empty('ready',{...list,selected:{name:project,deployments:deploymentRows(history)}});
 }catch(error){
  if(signal?.aborted)return empty('cancelled');
  try{if(scopeCurrent()!==true)return empty('stale-context');}catch{return empty('stale-context');}
  return empty(failure(error));
 }
}
