import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {desktopPackageManifest,stageVerifiedWindowsV2Engine,usesPackagedWindowsV2} from "../scripts/package-engine.mjs";

const desktop={target:"desktop",platform:"win32",arch:"x64"};
test("only Windows x64 desktop package declares engine V2",()=>{
  for(const [mode,expected] of [
    [desktop,true],[{...desktop,target:"portable"},false],[{...desktop,target:"vscode"},false],
    [{...desktop,arch:"arm64"},false],[{...desktop,platform:"linux"},false],[{...desktop,platform:"darwin"},false],
  ]){
    assert.equal(usesPackagedWindowsV2(mode),expected);
    const manifest=desktopPackageManifest({name:"source",paastaDesktopEngine:"stale",dependencies:{a:"1"}},mode);
    assert.deepEqual(manifest.dependencies,{});
    assert.equal(manifest.paastaDesktopEngine,expected?"2.6.4":undefined);
  }
});
test("target staging refuses missing and tampered executables without writing a fallback",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"paasta-package-engine-fixture-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const missing=join(dir,"opencode.exe");
  await assert.rejects(stageVerifiedWindowsV2Engine({source:missing,client:dir}),/V1 cannot be substituted/);
  await writeFile(missing,"invalid fixture");
  await assert.rejects(stageVerifiedWindowsV2Engine({source:missing,client:dir}),/integrity check/);
  assert.deepEqual(await readdir(dir),["opencode.exe"]);
});

const native=process.env.PAASTACODE_V2_LAB_BINARY;
test("official 2.6.4 stages only in the unpacked V2 path",{skip:!native||process.platform!=="win32"},async t=>{
  const dir=await mkdtemp(join(tmpdir(),"paasta-package-native-fixture-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const staged=await stageVerifiedWindowsV2Engine({source:native,client:dir});
  assert.equal(staged,join(dir,"engine-v2","opencode.exe"));
  assert.deepEqual(await readdir(dir),["engine-v2"]);
});
