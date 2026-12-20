import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,realpath,mkdir,writeFile,rm} from "node:fs/promises";
import {dirname,basename,join} from "node:path";
import {tmpdir} from "node:os";
import {workspaceHelper,helperTools,workspaceHelperGrants} from "../src/workspace-helpers.mjs";
test("batch de-duplicates ids, has per-item errors, preserves order, refuses actions and runs a real parallel profile",async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-workspace-batch-")));
 try{
   await mkdir(join(root,"src"));await writeFile(join(root,"src","fixture.ts"),"export const sample = 1;\n");
   const ops=[{tool:"read_ranges",id:"first",args:{ranges:[{path:"src/fixture.ts",start:1,end:1}]}},{tool:"project_scripts",id:"second"},
      {tool:"compare_files",id:"third",args:{left:"src/fixture.ts",right:"src/fixture.ts"}},
      {tool:"read_ranges",id:"bad",args:{ranges:[{path:"../external-file",start:1,end:1}]}},
      {tool:"file_overview",id:"last",args:{paths:["src/fixture.ts"]}}];
   const data=JSON.parse(await workspaceHelper(root,"workspace_batch",{operations:ops}));
   assert.equal(data.peakParallel,4);
   assert.deepEqual(data.results.map(x=>x.id),ops.map(x=>x.id));
   assert(data.results[0].ok&&data.results[2].result.equal===true&&data.results[4].ok);
   assert.equal(data.results[3].result?.results?.[0]?.ok??data.results[3].ok,false);
   await assert.rejects(workspaceHelper(root,"workspace_batch",{operations:[ops[0],ops[0]]}));
   for(const tool of ["desktop","workspace_batch","bash","edit","websearch"])
      await assert.rejects(workspaceHelper(root,"workspace_batch",{operations:[{tool}]}));
   assert.equal(helperTools.length,Object.keys(workspaceHelperGrants).length);
   await assert.rejects(workspaceHelper(root,"git_changes",{}, {inspectorOnly:true}));
   await assert.rejects(workspaceHelper(root,"workspace_batch",{operations:[{tool:"git_changes"}]},{inspectorOnly:true}));
   const isolated=JSON.parse(await workspaceHelper(root,"workspace_batch",{operations:[ops[0],ops[1]]},{inspectorOnly:true}));
   assert(isolated.results.every(row=>row.ok));
 }finally{
   assert.equal(dirname(root),await realpath(tmpdir()));assert.match(basename(root),/^paasta-workspace-batch-/);
   await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
});

test("oversized read-only batch retains beginning and end, omits private data and remains bounded",async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-workspace-batch-")));
 try{
  const path="long.ts";
  const log=["START_MARKER",...Array.from({length:70},(_,n)=>"".concat(n===35?"MIDDLE_MARKER":"row_",n,"_","الف😀".repeat(4))),"FINISH_MARKER"].join("\n");
  await writeFile(join(root,path),log);
  await writeFile(join(root,"private.env"),"PRIVATE_SHOULD_NOT_APPEAR");
  const ranges=[{path,start:1,end:72}];
  const operations=Array.from({length:11},(_,n)=>({tool:"read_ranges",id:"r"+n,args:{ranges}}));
  operations.push({tool:"read_ranges",id:"private",args:{ranges:[{path:"private.env",start:1,end:1}]}});
  const result=await workspaceHelper(root,"workspace_batch",{operations});
  assert(Buffer.byteLength(result)<=32000);
  assert(!result.includes("PRIVATE_SHOULD_NOT_APPEAR"));
  const rows=JSON.parse(result).results,preview=rows[0].preview;
  assert.equal(rows[0].limited,true);assert(rows[0].ok);
  assert.match(preview.head,/START_MARKER/);
  assert.match(preview.tail,/FINISH_MARKER/);
  assert.doesNotMatch(preview.head+preview.tail,/MIDDLE_MARKER|\uFFFD/);
  assert(preview.omittedBytes>0);
  assert.equal(rows.at(-1).id,"private");assert.equal(rows.at(-1).ok,false);
 }finally{
  assert.equal(dirname(root),await realpath(tmpdir()));assert.match(basename(root),/^paasta-workspace-batch-/);
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
});
