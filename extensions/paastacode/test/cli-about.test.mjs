import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {writePrivate} from "../src/account.mjs";

const bin=fileURLToPath(new URL("../bin/paastacode.mjs",import.meta.url));
test("about CLI reports only local statuses, JSON and Persian without authorization",async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-about-"));
 try{
  const path=join(root,"account.json"),origin="https://invalid.invalid";
  const run=args=>spawnSync(process.execPath,[bin,...args],{encoding:"utf8",timeout:14000,
    env:{...process.env,PAASTACODE_HOME:root,PAASTACODE_CONSOLE:origin}});
  const report=()=>{
    const result=run(["about","--json"]);assert.equal(result.status,0,result.stderr);
    assert.equal(result.stderr,"");
    assert.doesNotMatch(result.stdout,/invalid\.invalid|secret-owner|paasta_/);
    assert(!result.stdout.includes(root));
    return JSON.parse(result.stdout);
  };
  const expected={name:"PaastaCode",version:JSON.parse(await readFile(new URL("../package.json",import.meta.url))).version,
    platform:process.platform,architecture:process.arch,runtime:{name:"Node.js",version:process.versions.node}};
  assert.deepEqual(report(),{...expected,account:{signIn:"not_saved",connection:"not_saved",verifiedOnline:false}});
  const token="paasta_"+"X".repeat(43);
  await writePrivate(path,{token,origin,email:"secret-owner@example.invalid"});
  assert.deepEqual(report().account,{signIn:"saved",connection:"not_saved",verifiedOnline:false});
  await writePrivate(path,{token,origin,aiKey:"secret-owner-ai-key"});
  assert.deepEqual(report().account,{signIn:"saved",connection:"saved",verifiedOnline:false});
  assert.match(run(["about"]).stdout,/اعتبار آنلاین بررسی نشد/);
  await writePrivate(path,{token,origin:"https://other.invalid",aiKey:"secret-owner-ai-key"});
  assert.equal(report().account.signIn,"not_saved");
  await writeFile(path,"not readable credentials");
  assert.deepEqual(report().account,{signIn:"unavailable",connection:"unavailable",verifiedOnline:false});
  assert.equal(run(["about","--bad"]).status,1);
  assert.match(run(["help"]).stdout,/paastacode about \[--json\]/);
 }finally{await rm(root,{recursive:true,force:true});}
});
