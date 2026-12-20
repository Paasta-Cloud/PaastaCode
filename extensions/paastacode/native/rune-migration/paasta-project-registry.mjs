import {createHash,randomUUID} from "node:crypto";
import {link,lstat,mkdir,open,readdir,readFile,realpath,unlink} from "node:fs/promises";
import {isAbsolute,join,normalize,posix,win32} from "node:path";
import {buildManifest,maxRecent} from "./export-paasta-projects.mjs";

const format="cloud.paasta.rune.project-registry";
const schema=1;
const maxBytes=131072,maxVersions=32;
const validId=/^[a-f0-9]{24}$/,nativeId=/^[a-zA-Z0-9._:-]{1,160}$/;
const versionFile=/^project-registry-r([1-9]\d*)\.json$/;
const statuses=["unchecked-local-path","path-map-required","mapping-conflict"];
const equalPath=(a,b,platform)=>typeof a==="string"&&typeof b==="string"&&((platform==="win32")?win32.normalize(a).toLowerCase()===win32.normalize(b).toLowerCase():posix.normalize(a)===posix.normalize(b));
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const validTime=value=>typeof value==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&new Date(value).toJSON()===value;
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const no=message=>{throw new Error(message);};
function sourceCandidate(path,platform){
  try{return buildManifest({workspace:path},{sourcePlatform:platform,now:new Date(0)}).projects[0]??null;}
  catch{return null;}
}
function checkedPath(path,platform){
  const valid=sourceCandidate(path,platform);
  return valid?.sourcePath===path;
}
function checkedReference(row,manifest){
  if(!plain(row)||!validId.test(row.id??"")||typeof row.current!=="boolean"||!statuses.includes(row.status))
    no("The project reference is malformed.");
  const baseline=sourceCandidate(row.sourcePath,manifest.sourcePlatform);
  if(!baseline||row.sourcePath!==baseline.sourcePath||row.name!==baseline.name||row.id!==baseline.id)
    no("The project ID or display name does not match the approved folder.");
  if(row.status==="unchecked-local-path"?!checkedPath(row.targetPath,manifest.targetPlatform):row.targetPath!==null)
    no("The project target is not a canonical mapped local path.");
  return {id:row.id,name:row.name,sourcePath:row.sourcePath,targetPath:row.targetPath,current:row.current,status:row.status};
}

export function preparePaastaProjectRegistry(manifest){
  if(!plain(manifest)||manifest.format!=="cloud.paasta.project-references"||manifest.version!==1||
     !["win32","linux","darwin"].includes(manifest.sourcePlatform)||!["win32","linux","darwin"].includes(manifest.targetPlatform)||
     !validTime(manifest.exportedAt)||!Array.isArray(manifest.projects)||manifest.projects.length>maxRecent)
    no("A PaastaCode v1 project-reference manifest is required.");
  const base={sourcePlatform:manifest.sourcePlatform,targetPlatform:manifest.targetPlatform,exportedAt:manifest.exportedAt};
  const refs=manifest.projects.map((row,index)=>({...checkedReference(row,manifest),rank:index,native:null}));
  if(new Set(refs.map(row=>row.id)).size!==refs.length||refs.filter(row=>row.current).length>1)
    no("The project manifest contains a duplicate or multiple selected folders.");
  const seen=[];
  for(const row of refs)if(row.targetPath){
    if(seen.some(path=>equalPath(path,row.targetPath,base.targetPlatform)))no("Two folders have the same mapped target.");
    seen.push(row.targetPath);
  }
  return {format,version:schema,migrationId:digest({...base,refs}),revision:1,...base,
    activeReferenceId:refs.find(row=>row.current)?.id??null,refs};
}
function normalizedReceipt(ref,platform,{location,projects}){
  if(!ref.targetPath||!plain(location)||!plain(location.project)||!nativeId.test(location.project.id??"")||
    !equalPath(ref.targetPath,location.directory,platform)||!equalPath(location.directory,location.project.directory,platform)||
    !checkedPath(location.project.canonical,platform)||!Array.isArray(projects)||projects.length>1024)
    no("A matching authenticated Rune location and project-list receipt is required.");
  const {id,canonical}=location.project;
  const matches=projects.filter(item=>item?.id===id&&equalPath(item.canonical,canonical,platform));
  if(matches.length!==1)no("Rune did not report this project exactly once.");
  return {projectId:id,canonicalPath:canonical,kind:id==="global"?"shared-native-project":"native-project"};
}
function validatedRegistry(registry){
  if(!plain(registry)||registry.format!==format||registry.version!==schema||!Number.isSafeInteger(registry.revision)||
     registry.revision<1||registry.revision>maxVersions||!Array.isArray(registry.refs))no("Invalid staged project registry.");
  const specimen=preparePaastaProjectRegistry({format:"cloud.paasta.project-references",version:1,
    sourcePlatform:registry.sourcePlatform,targetPlatform:registry.targetPlatform,exportedAt:registry.exportedAt,projects:registry.refs});
  if(specimen.migrationId!==registry.migrationId||specimen.activeReferenceId!==registry.activeReferenceId)
    no("The staged reference fingerprint or active legacy project changed.");
  for(const [index,entry] of registry.refs.entries()){
    if(entry.rank!==index)no("The original PaastaCode project order changed.");
    if(entry.native!==null){
      const witness=entry.native;
      if(!entry.targetPath||!plain(witness)||!nativeId.test(witness.projectId??"")||!checkedPath(witness.canonicalPath,registry.targetPlatform)||
         witness.kind!==(witness.projectId==="global"?"shared-native-project":"native-project"))no("Invalid native project binding.");
      specimen.refs[index].native={projectId:witness.projectId,canonicalPath:witness.canonicalPath,kind:witness.kind};
    }
  }
  return {...specimen,revision:registry.revision};
}
// Only view-safe metadata leaves the isolated project-controller staging path.
export function projectRegistryHomeRows(registry){
  const clean=validatedRegistry(registry);
  return clean.refs.map(row=>({id:row.id,name:row.name,status:row.status,
    current:row.id===clean.activeReferenceId,nativeAttached:row.native!==null}));
}
const timeValue=value=>Number.isSafeInteger(value)&&value>=0;
// Rune keeps its own desktop and sort behavior. This is the v2 /api/project
// response for *already confirmed* isolated binding receipts, never a project importer.
export function stagedRuneProjectIndex({registry,engineRows,approved}={}){
  if(approved!==true||!Array.isArray(engineRows)||engineRows.length>1024)
    no("Approve the isolated Rune project listing and supply the engine's project array.");
  const clean=validatedRegistry(registry),data=[],skipped=[],seen=new Set();
  for(const entry of clean.refs){
    const binding=entry.native;
    const skip=reason=>skipped.push({id:entry.id,reason});
    if(!binding){skip(entry.targetPath?"not-registered":entry.status);continue;}
    if(binding.projectId==="global"){skip("shared-native-project");continue;}
    if(!equalPath(entry.targetPath,binding.canonicalPath,clean.targetPlatform)){skip("different-native-root");continue;}
    if(seen.has(binding.projectId)){skip("duplicate-native-id");continue;}
    const sameId=engineRows.filter(row=>row?.id===binding.projectId);
    if(sameId.length!==1||!equalPath(sameId[0].canonical,binding.canonicalPath,clean.targetPlatform)){
      skip("native-project-not-listed");continue;
    }
    const row=sameId[0],time=row?.time;
    if(!plain(time)||!timeValue(time.created)||!timeValue(time.updated)||!timeValue(time.active)||time.updated<time.created||time.archived!=null){
      skip("native-project-inactive");continue;
    }
    // A copy-only index does not hand external icon URLs, workspace startup
    // commands, or sibling worktree paths to the desktop.
    data.push({id:binding.projectId,canonical:entry.targetPath,name:entry.name,
      ...(row.vcs==="git"?{vcs:"git"}:{}),
      time:{created:time.created,updated:time.updated,active:time.active},sandboxes:[]});
    seen.add(binding.projectId);
  }
  return {data,skipped};
}
export function stagedRuneProjectResponse({method,url,registry,engineRows,approved}={}){
  if(method!=="GET"||!(url instanceof URL)||url.pathname!=="/api/project"||
     !(url.searchParams.size===0||url.searchParams.size===1&&url.searchParams.get("archived")==="false"))return null;
  const {data}=stagedRuneProjectIndex({registry,engineRows,approved});
  // Current Rune's strict parser takes the stock v2 JSON array as the wire body.
  return {status:200,body:data};
}
export function attachPaastaProjectReceipt(registry,{approved,expectedRevision,referenceId,location,projects}={}){
  const clean=validatedRegistry(registry);
  if(approved!==true||expectedRevision!==clean.revision||!validId.test(referenceId??""))
    no("Select and approve a folder against the current staged revision.");
  const target=clean.refs.find(row=>row.id===referenceId);
  if(!target)no("The received folder is outside the approved PaastaCode project list.");
  const binding=normalizedReceipt(target,clean.targetPlatform,{location,projects});
  if(target.native){
    if(JSON.stringify(target.native)===JSON.stringify(binding))return clean;
    no("This PaastaCode folder already has a different native binding; keep the prior version.");
  }
  if(clean.revision>=maxVersions)no("This staging registry reached its revision limit.");
  target.native=binding;
  return {...clean,revision:clean.revision+1};
}
async function normalDirectory(path){
  const stat=await lstat(path,{bigint:true});
  if(!stat.isDirectory()||stat.isSymbolicLink()||!equalPath(await realpath(path),path,process.platform))
    no("Use a canonical normal directory inside a dedicated migration staging area.");
}
function registryFile(staged,revision){return join(staged,"project-registry-r"+revision+".json");}
async function checkedStage(path,{create=false}={}){
  if(typeof path!=="string"||!isAbsolute(path)||normalize(path)!==path)no("Specify an explicit absolute isolated staging directory.");
  const reserved=path.split(/[\\/]/).some(part=>/^(?:\.paastacode|\.opencode|opencode|opencode-rune|ai\.opencode(?:\..*)?|rune-opencode(?:\..*)?|paastacode)$/i.test(part));
  if(reserved)no("Do not write a project registry into an active application-profile path.");
  await normalDirectory(path);
  const staged=join(path,"paastacode-rune-registry");
  if(create)await mkdir(staged,{mode:0o700}).catch(error=>{if(error.code!=="EEXIST")throw error;});
  try{await normalDirectory(staged);}catch(error){if(!create&&error.code==="ENOENT")return null;throw error;}
  return staged;
}
async function readRevision(staged,revision){
  const path=registryFile(staged,revision),stat=await lstat(path,{bigint:true});
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>BigInt(maxBytes))no("Invalid project-registry file.");
  const value=validatedRegistry(JSON.parse(await readFile(path,"utf8")));
  if(value.revision!==revision)no("Project registry revision does not match its filename.");
  return value;
}
async function latest(staged){
  const revisions=(await readdir(staged)).flatMap(name=>versionFile.test(name)?[Number(versionFile.exec(name)[1])]:[]).sort((a,b)=>a-b);
  if(revisions.length>maxVersions||revisions.some((revision,index)=>revision!==index+1))no("Project registry history is incomplete.");
  return revisions.length?readRevision(staged,revisions.at(-1)):null;
}
async function publish(staged,input){
  const value=validatedRegistry(input),bytes=Buffer.from(JSON.stringify(value,null,2)+"\n","utf8");
  if(bytes.length>maxBytes)no("Selected project metadata exceeds the staged registry limit.");
  const temp=join(staged,"paastacode-registry-"+randomUUID()+".tmp");let file,created=false;
  try{
    file=await open(temp,"wx",0o600);created=true;
    await file.writeFile(bytes);await file.sync();await file.close();file=null;
    await normalDirectory(staged);
    // Atomic no-overwrite publication; the previous version is never modified.
    await link(temp,registryFile(staged,value.revision));
  }finally{if(file)await file.close().catch(()=>{});if(created)await unlink(temp).catch(()=>{});}
  return value;
}
export async function initializeStagedPaastaRegistry({stageDirectory,manifest,approved}={}){
  if(approved!==true)no("Approve the reference-list import into the dedicated staging area.");
  const registry=preparePaastaProjectRegistry(manifest),staged=await checkedStage(stageDirectory,{create:true}),before=await latest(staged);
  if(before){
    if(before.migrationId!==registry.migrationId)no("A different project registry already exists; choose a fresh staging area.");
    return before;
  }
  return publish(staged,registry);
}
export async function recordStagedPaastaReceipt({stageDirectory,...input}={}){
  if(input.approved!==true)no("Approve recording the local Rune result before saving.");
  const staged=await checkedStage(stageDirectory),before=staged?await latest(staged):null;
  if(!before)no("Import the approved project references first.");
  const next=attachPaastaProjectReceipt(before,input);
  return next.revision===before.revision?before:publish(staged,next);
}
export async function readStagedPaastaRegistry({stageDirectory,revision}={}){
  const staged=await checkedStage(stageDirectory);
  if(!staged)return null;
  if(revision===undefined)return latest(staged);
  if(!Number.isSafeInteger(revision)||revision<1||revision>maxVersions)no("Invalid project registry revision.");
  return readRevision(staged,revision);
}

