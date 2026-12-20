import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,readdir,readFile,realpath,rm} from "node:fs/promises";
import {join,resolve,sep} from "node:path";
import {tmpdir} from "node:os";
import {buildManifest} from "./export-paasta-projects.mjs";
import {preparePaastaProjectRegistry,projectRegistryHomeRows,stagedRuneProjectIndex,stagedRuneProjectResponse,attachPaastaProjectReceipt,initializeStagedPaastaRegistry,recordStagedPaastaReceipt,readStagedPaastaRegistry} from "./paasta-project-registry.mjs";

const now=new Date("2026-12-19T13:00:00Z");
const prepared=buildManifest({workspace:"D:/Projects/A",recent:["D:/Projects/B","Z:/Projects/Missing"]},
  {sourcePlatform:"win32",targetPlatform:"linux",mappings:[{from:"D:/Projects",to:"/tmp/paasta-fixtures"}],now});
function reply(path,id="git-fixture-id"){
  return {location:{directory:path,project:{directory:path,id,canonical:path}},projects:[{id,canonical:path}]};
}
test("preserves Paasta folder identities, order, current item, unmapped refs, and strips extra metadata",()=>{
  const edited=structuredClone(prepared);edited.projects[0].token="fixture not copied";
  const result=preparePaastaProjectRegistry(edited);
  assert.deepEqual(result.refs.map(row=>[row.name,row.rank,row.status]),[
    ["A",0,"unchecked-local-path"],["B",1,"unchecked-local-path"],["Missing",2,"path-map-required"]]);
  assert.equal(result.activeReferenceId,result.refs[0].id);
  assert.ok(result.refs.every(row=>row.native===null));
  assert.doesNotMatch(JSON.stringify(result),/token|fixture not copied/);
  const home=projectRegistryHomeRows(result);
  assert.deepEqual(Object.keys(home[0]),["id","name","status","current","nativeAttached"]);
  assert.deepEqual(home.map(row=>row.current),[true,false,false]);
  assert.ok(home.every(row=>!row.nativeAttached));
  assert.doesNotMatch(JSON.stringify(home),/sourcePath|targetPath|Projects|tmp/);
  const tampered=structuredClone(prepared);tampered.projects[0].id="a".repeat(24);
  assert.throws(()=>preparePaastaProjectRegistry(tampered),/ID or display name/);
});
test("approved native association requires exact local path + project-list evidence; many Paasta folders remain separate",()=>{
  const original=preparePaastaProjectRegistry(prepared),[a,b,missing]=original.refs;
  const change={expectedRevision:1,referenceId:a.id,...reply(a.targetPath,"global")};
  assert.throws(()=>attachPaastaProjectReceipt(original,{...change,approved:false}));
  assert.throws(()=>attachPaastaProjectReceipt(original,{...change,...reply(b.targetPath),approved:true}));
  assert.throws(()=>attachPaastaProjectReceipt(original,{...change,projects:[],approved:true}));
  const step=attachPaastaProjectReceipt(original,{...change,approved:true});
  assert.equal(projectRegistryHomeRows(step)[0].nativeAttached,true);
  assert.equal(step.revision,2);assert.equal(step.refs[0].native.kind,"shared-native-project");assert.equal(original.refs[0].native,null);
  assert.equal(attachPaastaProjectReceipt(step,{...change,expectedRevision:2,approved:true}).revision,2);
  assert.throws(()=>attachPaastaProjectReceipt(step,{...change,...reply(a.targetPath,"other"),expectedRevision:2,approved:true}),/different native binding/);
  assert.throws(()=>attachPaastaProjectReceipt(step,{expectedRevision:2,referenceId:missing.id,...reply("/tmp/other"),approved:true}));
  const next=attachPaastaProjectReceipt(step,{expectedRevision:2,referenceId:b.id,...reply(b.targetPath,"global"),approved:true});
  assert.equal(next.refs[0].native.projectId,next.refs[1].native.projectId);
  assert.notEqual(next.refs[0].id,next.refs[1].id);assert.deepEqual(next.refs.map(row=>row.rank),[0,1,2]);
});
test("staging writes new immutable revisions and keeps the original reversible; no-op imports don't overwrite",async t=>{
  const base=await realpath(tmpdir()),stage=await realpath(await mkdtemp(join(base,"paasta-rune-owned-registry-")));
  assert.ok(resolve(stage).startsWith(resolve(base)+sep));
  t.after(()=>rm(stage,{recursive:true,force:true}));
  assert.equal(await readStagedPaastaRegistry({stageDirectory:stage}),null);
  assert.deepEqual(await readdir(stage),[]);
  await assert.rejects(initializeStagedPaastaRegistry({stageDirectory:stage,manifest:prepared,approved:false}));
  const initial=await initializeStagedPaastaRegistry({stageDirectory:stage,manifest:prepared,approved:true});
  const firstFile=join(stage,"paastacode-rune-registry","project-registry-r1.json"),firstBytes=await readFile(firstFile);
  const a=initial.refs[0],change={stageDirectory:stage,referenceId:a.id,expectedRevision:1,approved:true,...reply(a.targetPath)};
  const bound=await recordStagedPaastaReceipt(change);
  assert.equal(bound.revision,2);
  await assert.rejects(recordStagedPaastaReceipt(change),/current staged revision/);
  assert.equal((await readStagedPaastaRegistry({stageDirectory:stage,revision:1})).refs[0].native,null);
  assert.equal((await readStagedPaastaRegistry({stageDirectory:stage})).refs[0].native.projectId,"git-fixture-id");
  assert.deepEqual(await readFile(firstFile),firstBytes);
  assert.equal((await initializeStagedPaastaRegistry({stageDirectory:stage,manifest:prepared,approved:true})).revision,2);
});


test("the stock project route only includes confirmed in-scope bindings; no start commands or external links",async t=>{
  const original=preparePaastaProjectRegistry(prepared),[a,b,missing]=original.refs;
  const registered=attachPaastaProjectReceipt(original,{approved:true,expectedRevision:1,referenceId:a.id,...reply(a.targetPath)});
  const time={created:1,updated:2,active:3};
  const owned=[{id:"unrelated",canonical:"/tmp/another",name:"never list",time},
    {id:"git-fixture-id",canonical:a.targetPath,name:"upstream display",vcs:"git",time,sandboxes:["/tmp/sibling"],
       commands:{start:"not for the index"},icon:{url:"https://example.invalid/icon"}}];
  const result=stagedRuneProjectIndex({registry:registered,engineRows:owned,approved:true});
  assert.deepEqual(result.data,[{id:"git-fixture-id",canonical:a.targetPath,name:a.name,vcs:"git",time,sandboxes:[]}]);
  assert.deepEqual(result.skipped,[{id:b.id,reason:"not-registered"},{id:missing.id,reason:"path-map-required"}]);
  assert.throws(()=>stagedRuneProjectIndex({registry:registered,engineRows:owned,approved:false}));
  assert.deepEqual(stagedRuneProjectIndex({registry:registered,engineRows:[owned[1],owned[1]],approved:true}).data,[]);
  const bridge=createServer((req,res)=>{
    const reply=stagedRuneProjectResponse({method:req.method,url:new URL(req.url,"http://127.0.0.1"),registry:registered,engineRows:owned,approved:true});
    if(!reply){res.writeHead(404).end();return;}
    res.writeHead(reply.status,{"content-type":"application/json","cache-control":"no-store"}).end(JSON.stringify(reply.body));
  });
  await new Promise(resolve=>bridge.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>bridge.close(resolve)));
  const base="http://127.0.0.1:"+bridge.address().port;
  const raw=await fetch(base+"/api/project");
  assert.equal(raw.status,200);assert.deepEqual(await raw.json(),result.data);
  assert.deepEqual(await (await fetch(base+"/api/project?archived=false")).json(),result.data);
  assert.equal((await fetch(base+"/api/project?archived=true")).status,404);
  assert.equal((await fetch(base+"/api/project",{method:"POST"})).status,404);
  assert.equal((await fetch(base+"/api/project/another")).status,404);
});
