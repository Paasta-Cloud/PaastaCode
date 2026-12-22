import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {mkdtemp,mkdir,readFile,readdir,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {stageOpenCodeV2History,withStableLegacyHistory} from "../src/opencode-v2-history-stage.mjs";
import {engineCommand} from "../src/runtime.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {createOpenCodeV2RuntimeRoutes} from "../src/opencode-v2-runtime-routes.mjs";
import {waitForEngineReady} from "../src/engine-ready.mjs";

async function setup(t){
  const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-history-stage-fixture-")));
  const snapshotRoot=join(root,"snapshots");
  await mkdir(snapshotRoot);
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120}));
  return {root,snapshotRoot};
}

test("stability guard rejects intervening WAL commits even if rows are restored to the same values",async t=>{
  const {root}=await setup(t);
  const sourcePath=join(root,"source.db"), writer=new DatabaseSync(sourcePath);
  try{
    writer.exec("PRAGMA journal_mode=WAL; CREATE TABLE session(title); INSERT INTO session VALUES ('fixture')");
    assert.equal(await withStableLegacyHistory(sourcePath,async()=>23),23);
    await assert.rejects(withStableLegacyHistory(sourcePath,async()=>{
      writer.exec("UPDATE session SET title='changed'; UPDATE session SET title='fixture'");
    }),{code:"legacy_history_changed"});
  }finally{writer.close();}
});

test("staging refuses grant-bearing history before starting a binary or persisting a copy",async t=>{
  const {root,snapshotRoot}=await setup(t);
  const sourcePath=join(root,"source.db"), writer=new DatabaseSync(sourcePath);
  writer.exec("CREATE TABLE credential(dummy TEXT); INSERT INTO credential VALUES ('synthetic-only')");
  writer.close();
  await assert.rejects(stageOpenCodeV2History({sourcePath,snapshotRoot}),/credentials/);
  assert.deepEqual(await readdir(snapshotRoot),[]);
});

const binary=process.env.PAASTACODE_V2_LAB_BINARY;
test("installed V1 and pinned 2.6.6 reproduce isolated staging without any provider",{skip:!binary,timeout:65000},async t=>{
  const {root,snapshotRoot}=await setup(t);
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|temp|tmp|systemdrive|number_of_processors)$/i.test(key)));
  Object.assign(env,{HOME:root,USERPROFILE:root,APPDATA:join(root,"roaming"),LOCALAPPDATA:join(root,"local"),
    XDG_CONFIG_HOME:join(root,"config"),XDG_DATA_HOME:join(root,"data"),XDG_STATE_HOME:join(root,"state"),XDG_CACHE_HOME:join(root,"cache"),
    OPENCODE_SERVER_PASSWORD:"fixture",OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_DISABLE_AUTOUPDATE:"true",
    HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
    OPENCODE_CONFIG_CONTENT:JSON.stringify({permission:{"*":"deny"},plugin:[],autoupdate:false,share:"disabled"})});
  const child=engineCommand(["serve","--hostname","127.0.0.1","--port","0"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
  child.stderr.resume();
  const sourcePath=join(root,"data","opencode","opencode.db");
  let session;
  try{
    const url=await waitForEngineReady(child,{timeout:15000});
    child.stdout.resume();
    const res=await fetch(url+"/session",{method:"POST",headers:{Authorization:"Basic "+Buffer.from("opencode:fixture").toString("base64"),"Content-Type":"application/json"},
      body:JSON.stringify({title:"Fixture history"}),signal:AbortSignal.timeout(6000)});
    assert.equal(res.status,200);
    session=await res.json();
    assert.equal(session.version,"1.19.0");
  }finally{
    if(child.exitCode===null&&child.signalCode===null){const exited=once(child,"exit");child.kill();await exited;}
  }
  const writer=new DatabaseSync(sourcePath);
  try{
    const mid="msg_native_fixture",pid="prt_native_fixture",now=Date.now();
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0");
    writer.prepare("INSERT INTO message (id,session_id,time_created,time_updated,data) VALUES (?,?,?,?,?)")
      .run(mid,session.id,now,now,JSON.stringify({role:"user",time:{created:now},agent:"build",model:{providerID:"fixture",modelID:"synthetic"}}));
    writer.prepare("INSERT INTO part (id,message_id,session_id,time_created,time_updated,data) VALUES (?,?,?,?,?,?)")
      .run(pid,mid,session.id,now,now,JSON.stringify({type:"text",text:"Synthetic migration check"}));
    const preDb=await readFile(sourcePath),preWal=await readFile(sourcePath+"-wal");
    const result=await stageOpenCodeV2History({sourcePath,snapshotRoot,binary});
    const manifest=JSON.parse(await readFile(result.manifestPath,"utf8"));
    assert.deepEqual(manifest,result.manifest);
    assert.deepEqual(manifest.counts,{sessions:1,originalMessages:1,nativeMessages:1,plainUserMessages:1});
    assert.equal(manifest.nativeReadVerified,true);
    assert.equal(manifest.version,"2.6.6");
    assert.equal(manifest.quickCheck,"ok");
    for(const [path,hash] of [[result.legacySnapshotPath,manifest.v1Sha256],[result.targetPath,manifest.v2Sha256]])
      assert.equal(createHash("sha256").update(await readFile(path)).digest("hex"),hash);
    assert.deepEqual(await readdir(result.directory),["migration-integrity.json","opencode-v1-snapshot.db","opencode-v2-rehearsal.db"]);
    await withOpenCodeV2Lab(binary,async({request,workspace:nativeWorkspace})=>{
      const owned=new Set([session.id]);
      let shape;
      const routes=createOpenCodeV2RuntimeRoutes({workspace:root,nativeWorkspace,request:async(path,options)=>{
        const res=await request(path,options);
        if(path==="/api/session"&&options?.body?.parentID)shape={status:res.status,
          parent:res.data?.data?.parentID===session.id,
          directoryMatchesLegacy:res.data?.data?.location?.directory===root,
          directoryMatchesIsolate:res.data?.data?.location?.directory===nativeWorkspace};
        return res;
      },
        ownsSession:id=>owned.has(id),recordSession:id=>owned.add(id),
        beforeDispatch:()=>assert.fail("no dispatch during migration child probe")});
      const diagnostic=await request("/api/session/"+session.id);
      assert.equal(diagnostic.status,200);
      assert.equal(diagnostic.data.data?.location?.directory,root);
      const parent=await routes.call("/session/"+session.id);
      assert.equal(parent.directory,root);
      await assert.rejects(routes.call("/session",{method:"POST",body:{
        title:"Synthetic edit worker",parentID:parent.id,permission:[{permission:"*",pattern:"*",action:"deny"}]}}),{status:502});
      assert.deepEqual(shape,{status:200,parent:true,directoryMatchesLegacy:true,directoryMatchesIsolate:false});
      const worker=await routes.call("/session",{method:"POST",body:{title:"Synthetic isolated edit worker"}});
      assert.equal(worker.parentID,undefined);assert.equal(worker.directory,root);
      assert.deepEqual(await routes.call("/session/"+worker.id+"/message?limit=8"),[]);
    },{legacySnapshot:result.targetPath});
    assert.deepEqual(await readFile(sourcePath),preDb);
    assert.deepEqual(await readFile(sourcePath+"-wal"),preWal);
  }finally{writer.close();}
});
