import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {prepareRuneCandidate,runeCommit,psychoscriptCommit} from "./prepare-rune-candidate.mjs";
test("stages exact pinned plugin in an isolated candidate without overwrite",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-stage-fixture-")));
 try{
   const desktop=join(root,"packages","desktop");
   await mkdir(join(desktop,"plugins"),{recursive:true});
   const lock=join(desktop,"Cargo.lock");
   await writeFile(lock,"mismatch");
   await writeFile(join(desktop,"rust-toolchain.toml"),'[toolchain]\nchannel = "1.99.1"');
   await writeFile(join(desktop,"Cargo.toml"),'[workspace]\nmembers = ["apps/desktop"]');
   await assert.rejects(prepareRuneCandidate(root),/pins/);
   await writeFile(lock,["rune","psychoscript"].map((k,i)=>{const rev=[runeCommit,psychoscriptCommit][i];return "git+https://github.com/anomalyco/"+k+"?rev="+rev+"#"+rev;}).join("\n"));
   const result=await prepareRuneCandidate(root);
   assert.equal(result.files.length,4);assert.match(result.lockSha256,/^[a-f\d]{64}$/);
   const p=join(desktop,"plugins","paasta-about","plugin.toml"),original=await readFile(p);
   await assert.rejects(prepareRuneCandidate(root),{code:"EEXIST"});
   assert.deepEqual(await readFile(p),original);
 }finally{if(dirname(root)===base&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});}
});

