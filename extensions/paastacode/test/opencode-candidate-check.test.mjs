import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {checkOpenCodeCandidate,summarizeCandidateTap} from "../scripts/check-opencode-candidate.mjs";

const tap=({tests=1,pass=1,fail=0,skipped=0,cancelled=0,todo=0}={})=>
  ["TAP version 13","1.."+tests,"# tests "+tests,"# pass "+pass,"# fail "+fail,"# skipped "+skipped,
   "# cancelled "+cancelled,"# todo "+todo].join("\r\n");

test("acceptance summary rejects empty, failed, skipped, cancelled or incomplete runs",()=>{
  assert.equal(summarizeCandidateTap(tap(),0).passed,true);
  for(const [text,code] of [[tap(),null],[tap(),1],[tap({tests:0,pass:0}),0],[tap({pass:0,fail:1}),0],
    [tap({pass:0,skipped:1}),0],[tap({cancelled:1}),0],[tap({todo:1}),0],[tap()+"\n# pass 1",0],["",0]])
    assert.equal(summarizeCandidateTap(text,code).passed,false);
});

test("CLI relative input gives a single safe JSON object",()=>{
  const script=fileURLToPath(new URL("../scripts/check-opencode-candidate.mjs",import.meta.url));
  const result=spawnSync(process.execPath,[script,"relative/opencode.exe"],{encoding:"utf8",windowsHide:true});
  assert.equal(result.status,1);
  assert.equal(result.stderr,"");
  const parsed=JSON.parse(result.stdout);
  assert.equal(parsed.status,"absolute-local-executable-required");
  assert.equal(parsed.installed,false);
  assert.equal(parsed.profileMigrated,false);
  assert.equal(parsed.protocol,null);
});

test("unknown candidate fails closed without running an engine",{skip:process.platform!=="win32"||process.arch!=="x64"},async t=>{
  const dir=await mkdtemp(join(tmpdir(),"paasta-unverified-candidate-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const fake=join(dir,"opencode.exe");
  await writeFile(fake,"synthetic invalid executable");
  const {exit,summary}=await checkOpenCodeCandidate(fake);
  assert.equal(exit,2);
  assert.equal(summary.status,"unsupported-or-unverified-candidate");
  assert.equal(summary.observedVersion,null);
  assert.equal(summary.tests,null);
  assert.equal(summary.artifactVerified,false);
  assert.equal(summary.installed,false);
  assert.equal(summary.profileMigrated,false);
});
