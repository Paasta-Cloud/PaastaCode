import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,realpath,rmdir,stat,unlink,writeFile} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {createOpenCodeV1HistorySnapshot} from "./opencode-v2-history-snapshot.mjs";
import {withOpenCodeV2Lab} from "./opencode-v2-lab.mjs";

const V2_NAME = "opencode-v2-rehearsal.db";
const MANIFEST = "migration-integrity.json";
const statusPath = "/api/experimental/migration/v1";
const sensitiveTables = ["account","account_state","control_account","credential","permission","session_share","env_secret"];
const changed = () => Object.assign(new Error("Legacy history changed while staging. Close writers and start with a fresh snapshot."),{code:"legacy_history_changed"});

async function hashFile(path) {
  const sha=createHash("sha256");
  for await (const bytes of createReadStream(path)) sha.update(bytes);
  return sha.digest("hex");
}

// Check for committed SQLite changes through the same observer connection.
// This detects staleness during staging, not subsequent writes; an actual
// cutover must separately quiesce the current engine and import its final state.
export async function withStableLegacyHistory(sourcePath,callback) {
  if(typeof sourcePath!=="string"||!isAbsolute(sourcePath)||typeof callback!=="function"||!(await lstat(sourcePath)).isFile())
    throw new TypeError("A regular absolute legacy database path is required.");
  const source=await realpath(sourcePath), start=await stat(source,{bigint:true});
  const {DatabaseSync}=await import("node:sqlite");
  const watch=new DatabaseSync(source,{readOnly:true});
  try {
    watch.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
    const version=watch.prepare("PRAGMA data_version");
    const baseline=version.get().data_version;
    const assertStable=async()=>{
      let actual;
      try{actual=await stat(sourcePath,{bigint:true});}catch{throw changed();}
      if(actual.dev!==start.dev||actual.ino!==start.ino||version.get().data_version!==baseline)throw changed();
    };
    await assertStable();
    const result=await callback(assertStable);
    await assertStable();
    return result;
  } finally {watch.close();}
}

function rejectLiveAccessState(db) {
  const exists=db.prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'");
  for(const name of sensitiveTables){
    // Identifiers above are fixed, not input from the database.
    if(exists.get(name)&&db.prepare('SELECT 1 FROM "'+name+'" LIMIT 1').get())
      throw new Error("Cannot stage a database containing account grants, credentials, permissions or shares.");
  }
}

function verifyHistory(before,after) {
  const check=after.prepare("PRAGMA quick_check").all();
  if(check.length!==1||check[0]?.quick_check!=="ok")throw new Error("Migrated database failed integrity check.");
  rejectLiveAccessState(after);
  const targetSession=after.prepare("SELECT title,parent_id,time_created FROM session_v2 WHERE id=?");
  let sessionCount=0, messageCount=0, plainUserMessages=0;
  let sampleSession;
  for(const s of before.prepare("SELECT id,title,parent_id,time_created FROM session").iterate()){
    const n=targetSession.get(s.id);
    if(!n||s.title!==n.title||s.parent_id!==n.parent_id||s.time_created!==n.time_created)
      throw new Error("Native migration changed or lost an original session.");
    sessionCount++;
    sampleSession??=s.id;
  }
  if(after.prepare("SELECT COUNT(*) AS n FROM session_v2").get().n!==sessionCount)
    throw new Error("Migrated session inventory differs.");
  const targetMessage=after.prepare("SELECT session_id,time_created,type,json_extract(data,'$.text') AS text FROM session_message WHERE id=?");
  const parts=before.prepare("SELECT data FROM part WHERE message_id=? LIMIT 2");
  for(const m of before.prepare("SELECT id,session_id,time_created,json_extract(data,'$.role') AS role FROM message").iterate()){
    const n=targetMessage.get(m.id);
    if(!n||m.session_id!==n.session_id||m.time_created!==n.time_created)
      throw new Error("Native migration changed or lost an original message identity.");
    messageCount++;
    if(m.role!=="user")continue;
    const [part,next]=parts.all(m.id);
    if(!part||next)continue;
    const value=JSON.parse(part.data);
    if(value.type!=="text"||value.ignored||value.synthetic||typeof value.text!=="string"||value.text.length===0)continue;
    if(n.type!=="user"||n.text!==value.text)throw new Error("Native migration changed an ordinary user message.");
    plainUserMessages++;
  }
  const nativeMessageCount=after.prepare("SELECT COUNT(*) AS n FROM session_message").get().n;
  return {counts:{sessions:sessionCount,originalMessages:messageCount,nativeMessages:nativeMessageCount,plainUserMessages},sampleSession};
}

async function waitForMigration(request) {
  const end=Date.now()+20_000;
  do{
    const reply=await request(statusPath);
    if(reply.status!==200||!reply.data||typeof reply.data.status!=="string")
      throw new Error("Cannot verify native V1 migration status.");
    if(reply.data.status==="completed")return;
    if(!["pending","running","migrating","in_progress"].includes(reply.data.status))
      throw new Error("Native V1 migration failed or did not run.");
    await delay(175);
  }while(Date.now()<end);
  throw new Error("Native V1 migration did not complete before its deadline.");
}

// Only pass account-bound, user-approved local source paths. An integrity
// manifest is migration evidence, not proof of permission/billing or UI parity.
// No production paths are written and neither the output nor source is opened
// by the regular PaastaCode engine by this function.
export async function stageOpenCodeV2History({sourcePath,snapshotRoot,binary} = {}) {
  const {DatabaseSync,backup}=await import("node:sqlite");
  let snapshot, targetPath, manifestPath;
  try {
    return await withStableLegacyHistory(sourcePath,async assertStable=>{
      const probe = new DatabaseSync(sourcePath,{readOnly:true});
      try{probe.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");rejectLiveAccessState(probe);}
      finally{probe.close();}
      snapshot=await createOpenCodeV1HistorySnapshot({sourcePath,snapshotRoot});
      await assertStable();
      targetPath=join(snapshot.directory,V2_NAME);
      manifestPath=join(snapshot.directory,MANIFEST);
      const old=new DatabaseSync(snapshot.snapshotPath,{readOnly:true});
      let proof;
      try{
        old.exec("PRAGMA trusted_schema=OFF");
        rejectLiveAccessState(old);
        proof=await withOpenCodeV2Lab(binary,async ({request,isolatedDatabase,version})=>{
          await waitForMigration(request);
          await assertStable();
          const source=new DatabaseSync(isolatedDatabase,{readOnly:true});
          try{await backup(source,targetPath);}finally{source.close();}
          const after=new DatabaseSync(targetPath);
          let verified;
          try{
            after.exec("PRAGMA trusted_schema=OFF");
            if(after.prepare("PRAGMA journal_mode=DELETE").get()?.journal_mode!=="delete")
              throw new Error("Migrated snapshot depends on its SQLite journal.");
            verified=verifyHistory(old,after);
          }finally{after.close();}
          if(verified.sampleSession){
            const sample=await request("/api/session/"+encodeURIComponent(verified.sampleSession));
            if(sample.status!==200||sample.data?.data?.id!==verified.sampleSession)
              throw new Error("Native V2 could not open a migrated session.");
          }
          return {version,counts:verified.counts,nativeReadVerified:!!verified.sampleSession};
        },{legacySnapshot:snapshot.snapshotPath});
      }finally{old.close();}
      if(await hashFile(snapshot.snapshotPath)!==snapshot.sha256)
        throw new Error("Legacy backup changed during staging.");
      const manifest={schemaVersion:1,kind:"opencode-v2-history-rehearsal",createdAt:new Date().toISOString(),
        v1Sha256:snapshot.sha256,v2Sha256:await hashFile(targetPath),quickCheck:"ok",...proof};
      await assertStable();
      await writeFile(manifestPath,JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
      return Object.freeze({directory:snapshot.directory,legacySnapshotPath:snapshot.snapshotPath,targetPath,manifestPath,manifest});
    });
  }catch(error){
    if(snapshot){
      for(const path of [snapshot.snapshotPath,targetPath,manifestPath].filter(Boolean)){
        for(const suffix of ["","-journal","-wal","-shm"])await unlink(path+suffix).catch(()=>{});
      }
      await rmdir(snapshot.directory).catch(()=>{});
    }
    throw error;
  }
}
