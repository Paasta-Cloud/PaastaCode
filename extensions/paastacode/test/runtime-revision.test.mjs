import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {dirname,basename,join,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {tmpdir} from "node:os";
import {runtimeRevision} from "../src/runtime-revision.mjs";

test("updates to the tool transport and worker queue invalidate an existing broker revision",async()=>{
  const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-runtime-revision-")));
  try{
    await mkdir(join(root,"src"));await mkdir(join(root,"bin"));
    for(const file of ["src/runtime.mjs","bin/workspace-daemon.mjs","bin/workspace-helpers.mjs","bin/workspace-tool-pool.mjs"])
      await writeFile(join(root,file),"initial");
    const dir=pathToFileURL(join(root,"src")+sep),before=await runtimeRevision(dir);
    await writeFile(join(root,"bin/workspace-helpers.mjs"),"transport change");
    const changed=await runtimeRevision(dir);
    assert.notEqual(changed,before);
    await writeFile(join(root,"bin/workspace-tool-pool.mjs"),"queue change");
    assert.notEqual(await runtimeRevision(dir),changed);
  }finally{
    assert.equal(dirname(root),base);assert.match(basename(root),/^paasta-runtime-revision-/);
    await rm(root,{recursive:true,force:true});
  }
});
