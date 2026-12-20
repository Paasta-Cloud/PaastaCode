import test from "node:test";
import assert from "node:assert/strict";
import {join,resolve} from "node:path";
import {readFile} from "node:fs/promises";
import {isolatedRuneEnv,inspectRunePng,runeSmokeScene,smokeRuneCandidate} from "./smoke-native-candidate.mjs";
const root=resolve("fixture-profile");
test("scratch candidate receives no auth, project state or inherited update/URI settings",()=>{
  const env=isolatedRuneEnv(root,{SYSTEMROOT:"C:/Windows",HOME:"old",USERPROFILE:"old",PAASTACODE_HOME:"private",
    PAASTACODE_TOKEN:"secret",OPENAI_API_KEY:"secret",RUNE_READY_DIR:"old",HTTP_PROXY:"external",
    OPENCODE_UPDATE_ROOT:"outside",OPENCODE_SERVER_URL:"external",NO_PROXY:"*",PATH:"other"});
  for(const name of ["HOME","USERPROFILE","RUNE_DIRS_ROOT"])assert.equal(env[name],root);
  for(const name of ["APPDATA","LOCALAPPDATA","XDG_CONFIG_HOME","TEMP","OPENCODE_CONFIG_DIR"])assert.equal(env[name].startsWith(root),true);
  assert.equal(env.OPENCODE_NO_LOCAL_SERVER,"1");assert.equal(env.OPENCODE_RUNE_OTEL,"0");
  assert.equal(env.HTTPS_PROXY,"http://127.0.0.1:9");assert.equal(env.NO_PROXY,"127.0.0.1");
  for(const name of ["PAASTACODE_HOME","PAASTACODE_TOKEN","OPENAI_API_KEY","RUNE_READY_DIR","OPENCODE_UPDATE_ROOT","OPENCODE_SERVER_URL","PATH"])assert(!Object.hasOwn(env,name));
});
test("rejects malformed, truncated and oversized-dimension frame",async()=>{
  const signature=Buffer.from("89504e470d0a1a0a","hex");
  const chunk=(type,data)=>{const a=Buffer.alloc(12+data.length);a.writeUInt32BE(data.length);a.write(type,4);data.copy(a,8);return a;};
  const image=Buffer.alloc(13);image.writeUInt32BE(400);image.writeUInt32BE(300,4);
  const framed=Buffer.concat([signature,chunk("IHDR",image),chunk("IDAT",Buffer.alloc(4,1)),chunk("IEND",Buffer.alloc(0))]);
  assert.deepEqual(inspectRunePng(framed),{width:400,height:300,bytes:framed.length});
  assert.throws(()=>inspectRunePng(Buffer.from("not PNG")), {code:"invalid-png"});
  assert.throws(()=>inspectRunePng(framed.subarray(0,-1)), {code:"invalid-png"});
  framed.writeUInt32BE(12345,16);
  assert.throws(()=>inspectRunePng(framed), {code:"invalid-png-dimensions"});
});
test("unapproved paths and digests fail before child startup",async()=>{
  await assert.rejects(smokeRuneCandidate({path:"opencode.exe",sha256:"a".repeat(64)}),{code:"explicit-absolute-path-and-digest-required"});
  await assert.rejects(smokeRuneCandidate({path:process.execPath,sha256:"0".repeat(64)}),{code:"candidate-digest-mismatch"});
});

test("pinned Rune uses the verified built-in Home fixture",()=>assert.equal(runeSmokeScene,"home"));
