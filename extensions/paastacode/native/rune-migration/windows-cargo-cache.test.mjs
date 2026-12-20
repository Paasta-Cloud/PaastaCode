import test from "node:test";
import assert from "node:assert/strict";
import {join,dirname,basename} from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {createCargoArtifactCounter,inspectCargoJson,resolveWindowsBuild} from "./windows-cargo-cache.mjs";

async function fixture(t){
  const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-cargo-cache-fixture-")));
  t.after(async()=>{
    assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-cargo-cache-fixture-/);
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120});
  });
  return root;
}
test("Cargo fresh/rebuilt count artifacts, not compiler lines or package names",()=>{
  const counts=createCargoArtifactCounter();
  for(const line of ['Compiling removed-package-path',
    '{"reason":"compiler-artifact","fresh":true,"filenames":["secret_path"],"package_id":"private"}',
    '{"reason":"compiler-artifact","fresh":false,"executable":"secret_path"}',
    '{"reason":"compiler-artifact","fresh":null}',
    '{"reason":"compiler-message","fresh":true,"message":"secret_token"}',
    '{"reason":"build-finished","success":false}'])counts.add(line);
  const result=counts.result();
  assert.deepEqual(result,{artifactMessages:{fresh:1,rebuilt:1,unknown:1,total:3,freshPercent:50},buildFinished:false});
  assert.doesNotMatch(JSON.stringify(result),/secret|private/);
});
test("JSON replay preserves unknown timing, real supplied elapsed time, success and sanitized aggregate",async t=>{
  const root=await fixture(t),input=join(root,"cargo.jsonl");
  await writeFile(input,'{"reason":"compiler-artifact","fresh":true}\n{"broken":\n{"reason":"build-finished","success":true}\n');
  const replay=await inspectCargoJson(input);
  assert.deepEqual(replay,{schema:1,mode:"parse",target:null,profile:null,offline:null,stageCacheReused:null,elapsedMs:null,
    artifactMessages:{fresh:1,rebuilt:0,unknown:0,total:1,freshPercent:100},buildFinished:true,cargoExitCode:null,
    timingsHtml:{requested:false,created:null},ok:true});
  assert.equal((await inspectCargoJson(input,{elapsedMs:12017})).elapsedMs,12017);
  await assert.rejects(inspectCargoJson(input,{elapsedMs:-1}),{code:"invalid-elapsed-ms"});
  await assert.rejects(inspectCargoJson("relative.jsonl"),{code:"absolute-json-path-required"});
  await writeFile(input,'{"reason":"compiler-artifact","fresh":true}');
  assert.equal((await inspectCargoJson(input)).ok,false);
});
test("future build plan pins staged cached dirs, lock, profile and feature set with optional offline",async t=>{
  const root=await fixture(t),crate=join(root,"opencode-2.6.4","packages","desktop");
  await mkdir(crate,{recursive:true});
  await writeFile(join(crate,"Cargo.lock"),"synthetic lock");
  await writeFile(join(crate,"Cargo.toml"),"synthetic manifest");
  await mkdir(join(root,"cargo-home"));
  await assert.rejects(resolveWindowsBuild(root,true),{code:"invalid-stage-layout"});
  await mkdir(join(root,"target-win64"));
  const plan=await resolveWindowsBuild(root,true);
  assert.equal(plan.cargoHome,join(root,"cargo-home"));assert.equal(plan.targetDir,join(root,"target-win64"));
  assert.deepEqual(plan.args,["+stable","build","--locked","--timings","--message-format=json","--target","x86_64-pc-windows-msvc",
    "--profile","dev-fast","-p","opencode-desktop","--no-default-features","--features","knobs,embed-plugins","--jobs","2","--offline"]);
  assert(!((await resolveWindowsBuild(root,false)).args.includes("--offline")));
});
