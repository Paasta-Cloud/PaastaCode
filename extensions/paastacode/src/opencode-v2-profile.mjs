import {constants,createReadStream} from "node:fs";
import {copyFile,link,lstat,mkdir,open,readFile,realpath,rmdir,unlink} from "node:fs/promises";
import {createHash} from "node:crypto";
import {basename,dirname,isAbsolute,join,normalize} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {stageOpenCodeV2History,withStableLegacyHistory} from "./opencode-v2-history-stage.mjs";

const NAME="opencode.db", MARK=".paasta-opencode-v2-ready.json";
const digestID=/^[a-f0-9]{64}$/, sessionID=/^ses_[A-Za-z0-9_-]{1,128}$/, stageID=/^history-v1-[A-Za-z0-9]+$/;
const error=(code,message)=>Object.assign(new Error(message),{code});
const key=p=>process.platform==="win32"?p.toLowerCase():p;
const inside=(a,b)=>key(a)===key(b);
const has=async p=>{try{return await lstat(p);}catch(e){if(e.code==="ENOENT")return null;throw e;}};
async function directory(p,{create=false,optional=false}={}){
  if(create)await mkdir(p,{mode:0o700}).catch(e=>{if(e.code!=="EEXIST")throw e;});
  const found=await has(p);
  if(!found&&optional)return false;
  if(!found?.isDirectory()||!inside(await realpath(p),p))
    throw error("invalid_engine_profile","Engine profile directory is not a canonical local directory.");
  return true;
}
async function file(p,{optional=false}={}){
  const found=await has(p);
  if(!found&&optional)return false;
  if(!found?.isFile()||!inside(await realpath(p),p))
    throw error("invalid_engine_profile","Engine profile file is not a canonical local file.");
  return true;
}
async function digest(p){
  const value=createHash("sha256");
  for await(const bytes of createReadStream(p))value.update(bytes);
  return value.digest("hex");
}
async function acquire(lock){
  const deadline=Date.now()+5000;
  do{
    try{await mkdir(lock,{mode:0o700});return;}catch(e){if(e.code!=="EEXIST")throw e;}
    await delay(100);
  }while(Date.now()<deadline);
  throw error("engine_profile_busy","OpenCode 2 profile initialization is locked; the legacy profile remains unchanged.");
}
async function validateLocation(home,legacyHome){
  if(typeof home!=="string"||!isAbsolute(home)||typeof legacyHome!=="string"||!isAbsolute(legacyHome))
    throw new TypeError("Absolute engine profile paths are required.");
  home=normalize(home);legacyHome=normalize(legacyHome);
  const identity=basename(home), v2root=dirname(home),v1root=dirname(legacyHome),root=dirname(v2root);
  if(!digestID.test(identity)||basename(v2root)!=="engine-v2"||!inside(legacyHome,join(root,"engine",identity))||!inside(dirname(v1root),root))
    throw new TypeError("The engine profiles must reference the same local account.");
  // Windows can supply an 8.3 alias for the top-level profile root. Resolve
  // it once, then require canonical, non-junction children beneath that root.
  if(!(await lstat(root)).isDirectory())throw error("invalid_engine_profile","Engine state root is not a local directory.");
  const canonical=await realpath(root);
  return {home:join(canonical,"engine-v2",identity),legacyHome:join(canonical,"engine",identity),identity,
    v2root:join(canonical,"engine-v2"),v1root:join(canonical,"engine"),root:canonical};
}
async function engineDB(home,expected=false){
  const data=join(home,"data"), opencode=join(data,"opencode");
  if(!await directory(data,{optional:!expected})||!await directory(opencode,{optional:!expected}))return null;
  const path=join(opencode,NAME), present=await file(path,{optional:true});
  for(const name of ["-wal","-shm","-journal"]){
    const side=await file(path+name,{optional:true});
    if(side&&!present)throw error("missing_engine_database","An engine database is missing but its SQLite journal still exists.");
  }
  return present?path:null;
}
async function migratedIDs(root,identity,marker){
  if(marker.mode==="empty")return new Set();
  if(marker.mode!=="migrated"||!stageID.test(marker.backup)||!digestID.test(marker.v1Sha256))
    throw error("invalid_engine_profile","OpenCode 2 migration marker is invalid.");
  const backupRoot=join(root,"migration-v2"),account=join(backupRoot,identity),stage=join(account,marker.backup);
  for(const p of [backupRoot,account,stage])await directory(p);
  const backup=join(stage,"opencode-v1-snapshot.db");
  await file(backup);
  if(await digest(backup)!==marker.v1Sha256)throw error("engine_backup_changed","The original conversation backup failed integrity verification.");
  const {DatabaseSync}=await import("node:sqlite");
  const source=new DatabaseSync(backup,{readOnly:true});
  try{
    source.exec("PRAGMA query_only=ON;PRAGMA trusted_schema=OFF");
    const ids=new Set();
    for(const {id} of source.prepare("SELECT id FROM session").iterate()){
      if(!sessionID.test(id)||ids.size>=100000)throw error("invalid_engine_profile","Migrated session inventory is invalid.");
      ids.add(id);
    }
    return ids;
  }finally{source.close();}
}
function result(home,marker,ids){
  return Object.freeze({home,dataHome:join(home,"data"),databasePath:join(home,"data","opencode",NAME),
    migration:Object.freeze({mode:marker.mode,legacySessions:ids.size}),
    isMigratedSession(id){return typeof id==="string"&&ids.has(id);}
  });
}
async function readMarker(path){
  await file(path);
  if((await lstat(path)).size>4096)throw error("invalid_engine_profile","OpenCode 2 migration marker is invalid.");
  const m=JSON.parse(await readFile(path,"utf8"));
  if(!m||m.version!==1||!["empty","migrated"].includes(m.mode))
    throw error("invalid_engine_profile","OpenCode 2 migration marker is invalid.");
  return m;
}
async function writeMarker(path,marker){
  const temporary=path+".pending";
  const handle=await open(temporary,"wx",0o600);
  try{await handle.writeFile(JSON.stringify(marker)+"\n","utf8");await handle.sync();}finally{await handle.close();}
  // link() atomically publishes without the overwrite semantics of rename().
  await link(temporary,path);
  await unlink(temporary);
}

// Call once the V1 runtime is stopped and app selection has approved V2.
// This helper does not stop V1, launch the profile or choose the app engine.
export async function openOpenCodeV2Profile({home,legacyHome,binary}={}){
  const paths=await validateLocation(home,legacyHome);
  ({home,legacyHome}=paths);
  const {root,v2root,v1root,identity}=paths;
  await directory(v2root,{create:true});
  const lock=join(v2root,".init-"+identity),data=join(home,"data"),opencode=join(data,"opencode"),
    markerPath=join(home,MARK),target=join(opencode,NAME),temp=target+".pending";
  await acquire(lock);
  let reserved=false, dataOwned=false, codeOwned=false, dbOwned=false, dbTempOwned=false;
  try{
    if(await directory(home,{optional:true})){
      if(!await has(markerPath))throw error("engine_profile_incomplete","Existing OpenCode 2 profile is incomplete; it will not be overwritten.");
      const marker=await readMarker(markerPath);
      if(!await engineDB(home,true)&&marker.mode==="migrated")
        throw error("missing_engine_database","Migrated OpenCode 2 history is missing; the profile will not be recreated.");
      return result(home,marker,await migratedIDs(root,identity,marker));
    }
    let source=null;
    if(await directory(v1root,{optional:true})&&await directory(legacyHome,{optional:true}))source=await engineDB(legacyHome);
    const reserve=async()=>{
      await mkdir(home,{mode:0o700});reserved=true;
      await mkdir(data,{mode:0o700});dataOwned=true;
      await mkdir(opencode,{mode:0o700});codeOwned=true;
    };
    if(!source){
      await reserve();
      const marker={version:1,mode:"empty"};
      await writeMarker(markerPath,marker);
      return result(home,marker,new Set());
    }
    return await withStableLegacyHistory(source,async assertStable=>{
      const backupRoot=join(root,"migration-v2"),backupAccount=join(backupRoot,identity);
      await directory(backupRoot,{create:true});await directory(backupAccount,{create:true});
      const staged=await stageOpenCodeV2History({sourcePath:source,snapshotRoot:backupAccount,binary});
      const marker={version:1,mode:"migrated",backup:basename(staged.directory),v1Sha256:staged.manifest.v1Sha256};
      const ids=await migratedIDs(root,identity,marker);
      if(ids.size!==staged.manifest.counts.sessions)throw error("engine_backup_changed","Session inventory changed during migration.");
      await assertStable();
      await reserve();
      await copyFile(staged.targetPath,temp,constants.COPYFILE_EXCL);dbTempOwned=true;
      if(await digest(temp)!==staged.manifest.v2Sha256)
        throw error("invalid_engine_profile","The copied V2 database did not match its verified stage.");
      const handle=await open(temp,"r+");
      try{await handle.sync();}finally{await handle.close();}
      await assertStable();
      await link(temp,target);dbOwned=true;
      await unlink(temp);dbTempOwned=false;
      await writeMarker(markerPath,marker);
      return result(home,marker,ids);
    });
  }catch(e){
    // Cleanup only paths reserved by this call, never a pre-existing engine.
    if(reserved){
      for(const path of [markerPath,markerPath+".pending",...(dbOwned?[target]:[]),...(dbTempOwned?[temp]:[])])
        await unlink(path).catch(()=>{});
      if(codeOwned)await rmdir(opencode).catch(()=>{});
      if(dataOwned)await rmdir(data).catch(()=>{});
      await rmdir(home).catch(()=>{});
    }
    throw e;
  }finally{await rmdir(lock).catch(()=>{});}
}
