import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {openOpenCodeV2Profile} from "../src/opencode-v2-profile.mjs";
import {engineCommand} from "../src/runtime.mjs";
import {waitForEngineReady} from "../src/engine-ready.mjs";

async function setup(t){
  const root=await mkdtemp(join(tmpdir(),"paasta-live-profile-test-"));
  const identity="a".repeat(64),home=join(root,"engine-v2",identity),legacyHome=join(root,"engine",identity);
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120}));
  return {root,home,legacyHome};
}

test("concurrent first opens initialize one empty profile; existing data is not replaced",async t=>{
  const paths=await setup(t);
  const a=await Promise.all([openOpenCodeV2Profile(paths),openOpenCodeV2Profile(paths),openOpenCodeV2Profile(paths)]);
  assert(a.every(p=>p.home===a[0].home&&p.migration.mode==="empty"&&p.isMigratedSession("ses_old")===false));
  const active=new DatabaseSync(a[0].databasePath);
  active.exec("CREATE TABLE canary(value TEXT); INSERT INTO canary VALUES ('new-engine-work')");
  active.close();
  const before=await readFile(a[0].databasePath);
  await openOpenCodeV2Profile(paths);
  assert.deepEqual(await readFile(a[0].databasePath),before);
  assert.equal((await readdir(join(paths.root,"engine-v2"))).length,1);
});

test("rejects foreign identity, and leaves unexpected pre-existing profile untouched",async t=>{
  const {root,home,legacyHome}=await setup(t);
  await assert.rejects(openOpenCodeV2Profile({home,legacyHome:join(root,"engine","b".repeat(64))}),/same local account/);
  await mkdir(home,{recursive:true});
  await writeFile(join(home,"canary"),"old contents");
  await assert.rejects(openOpenCodeV2Profile({home,legacyHome}),{code:"engine_profile_incomplete"});
  assert.deepEqual(await readdir(home),["canary"]);
  assert.equal(await readFile(join(home,"canary"),"utf8"),"old contents");
});

const binary=process.env.PAASTACODE_V2_LAB_BINARY;
test("Windows native V1 history activates once into the isolated V2 profile",{skip:!binary,timeout:65000},async t=>{
  const {root,home,legacyHome}=await setup(t);
  await mkdir(legacyHome,{recursive:true});
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|temp|tmp|systemdrive|number_of_processors)$/i.test(key)));
  Object.assign(env,{HOME:legacyHome,USERPROFILE:legacyHome,APPDATA:join(legacyHome,"roaming"),LOCALAPPDATA:join(legacyHome,"local"),
    XDG_CONFIG_HOME:join(legacyHome,"config"),XDG_DATA_HOME:join(legacyHome,"data"),XDG_STATE_HOME:join(legacyHome,"state"),XDG_CACHE_HOME:join(legacyHome,"cache"),
    OPENCODE_SERVER_PASSWORD:"fixture",OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_DISABLE_AUTOUPDATE:"true",
    HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
    OPENCODE_CONFIG_CONTENT:JSON.stringify({permission:{"*":"deny"},plugin:[],autoupdate:false,share:"disabled"})});
  const child=engineCommand(["serve","--hostname","127.0.0.1","--port","0"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
  child.stderr.resume();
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
  const old=join(legacyHome,"data","opencode","opencode.db"),before=await readFile(old);
  const activated=await openOpenCodeV2Profile({home,legacyHome,binary});
  assert.deepEqual(activated.migration,{mode:"migrated",legacySessions:1});
  assert(activated.isMigratedSession(session.id));
  assert.equal(activated.isMigratedSession("ses_foreign"),false);
  const db=new DatabaseSync(activated.databasePath);
  try{
    assert.equal(db.prepare("SELECT title FROM session_v2 WHERE id=?").get(session.id).title,"Fixture history");
    db.prepare("UPDATE session_v2 SET title='V2 Mutable' WHERE id=?").run(session.id);
  }finally{db.close();}
  const reopen=await openOpenCodeV2Profile({home,legacyHome,binary:"not a binary"});
  assert.equal(reopen.isMigratedSession(session.id),true);
  const reopened=new DatabaseSync(reopen.databasePath,{readOnly:true});
  try{assert.equal(reopened.prepare("SELECT title FROM session_v2 WHERE id=?").get(session.id).title,"V2 Mutable");}
  finally{reopened.close();}
  assert.deepEqual(await readFile(old),before);
});
