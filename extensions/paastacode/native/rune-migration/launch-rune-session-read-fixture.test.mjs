import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,realpath,readdir,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {fixtureSession,sessionFixturePrefix,startRuneSessionReadFixture} from "./launch-rune-session-read-fixture.mjs";

test("isolated launcher defines a synthetic project; existing conversation detail and pages render as native wire shape",async()=>{
 const base=await realpath(tmpdir()),profile=await realpath(await mkdtemp(join(base,sessionFixturePrefix)));
 let fixture;
 try{
  process.env.PAASTACODE_HOME=join(profile,"state");
  await assert.rejects(startRuneSessionReadFixture({profile}),/fresh empty synthetic/);
  assert.deepEqual(await readdir(profile),[]);
  fixture=await startRuneSessionReadFixture({approved:true,profile});
  assert.deepEqual(fixture.definition,{syntheticOnly:true,readOnly:true,dispatchEnabled:false,sessionCount:1});
  assert.deepEqual(fixture.nativeArgs(),["--server",fixture.url,"--no-local-server","--no-plugins","--language","fa"]);
  const pw=fixture.nativeEnvironment().OPENCODE_SERVER_PASSWORD;
  assert.match(pw,/^[A-Za-z0-9_-]{43}$/);assert.doesNotMatch(JSON.stringify(fixture.nativeArgs()),new RegExp(pw));
  const headers={Authorization:"Basic "+Buffer.from("opencode:"+pw).toString("base64")};
  const get=(path,method="GET")=>fetch(fixture.url+path,{method,headers});
  // Wrong credentials and unsafe writes fail before any legacy path.
  assert.equal((await fetch(fixture.url+"/api/project")).status,401);
  for(const path of ["/api/login","/api/connect","/api/model","/api/session","/api/session/"+fixtureSession,"/api/session/"+fixtureSession+"/message","/api/session/"+fixtureSession+"/prompt","/api/team/wallet"])
    assert.equal((await get(path,"POST")).status,405);
  const projects=await get("/api/project").then(r=>r.json());
  assert.equal(projects.length,1);assert.equal(projects[0].canonical,fixture.workspace);
  assert.equal((await get("/api/project?archived=true")).status,404);
  const index=await get("/api/session?parentID=null&archived=false&order=desc&limit=500").then(r=>r.json());
  assert.equal(index.data[0].projectID,projects[0].id);assert.equal(index.data[0].id,fixtureSession);
  assert.equal(index.cursor.next,null);
  const existing="/api/session/"+fixtureSession;
  const detail=await get(existing).then(r=>r.json());assert.deepEqual(detail.data,index.data[0]);
  const all=await get(existing+"/message?limit=80&order=desc").then(r=>r.json());
  assert.deepEqual(all.data.map(x=>x.type),["assistant","user"]);
  assert.match(all.data[0].content[0].text,/تاریخچه/);assert.match(all.data[1].text,/گفت‌وگو/);
  assert.equal(all.preview.complete,true);
  const first=await get(existing+"/message?limit=1&order=desc").then(r=>r.json());
  assert.match(first.cursor.next,/^[a-zA-Z0-9_-]{43}$/);
  const next=await get(existing+"/message?limit=1&cursor="+first.cursor.next).then(r=>r.json());
  assert.equal(next.data[0].id,all.data[1].id);assert.equal(next.cursor.next,null);
  const anchor=await get(existing+"/message/"+all.data[1].id).then(r=>r.json());
  assert.deepEqual(anchor.data,next.data[0]);
  assert.equal((await get(existing+"/message?limit=1&cursor="+"x".repeat(43))).status,409);
  assert.equal((await get("/api/session/ses_unauthorized")).status,404);
  assert.equal((await get(existing+"/message?limit=1&order=desc&directory=other")).status,404);
  assert.deepEqual(await get("/api/model").then(r=>r.json()),{data:[]});
  // Running this fixture does not write any account file or user/project data.
  await assert.rejects(readFile(join(profile,"state","account.json")),/ENOENT/);
  assert.deepEqual(await readdir(fixture.workspace),[]);
 }finally{
  await fixture?.close();
  if(dirname(profile)===base&&basename(profile).startsWith(sessionFixturePrefix)&&profile===await realpath(profile).catch(()=>null))
    await rm(profile,{force:true,recursive:true});
 }
});

