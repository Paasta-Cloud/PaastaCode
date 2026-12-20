import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,realpath,mkdir,writeFile,symlink,link,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {workspaceMaintenance,maintenanceTools} from "../src/workspace-maintenance.mjs";

const call=async(...args)=>JSON.parse(await workspaceMaintenance(...args));
async function fixture(t){
  const parent=await realpath(tmpdir()),root=await mkdtemp(join(parent,"paasta-maintenance-test-"));
  t.after(async()=>{const verified=await realpath(root);assert.equal(dirname(verified),parent);
    assert.ok(basename(verified).startsWith("paasta-maintenance-test-"));await rm(verified,{recursive:true,force:true});});
  return root;
}
async function file(root,name,data){
  const path=join(root,...name.split("/"));await mkdir(dirname(path),{recursive:true});await writeFile(path,data);
  return path;
}
test("manifest discovery returns bounded script names and framework markers, not command strings",async t=>{
  const root=await fixture(t);
  await file(root,"package.json",JSON.stringify({scripts:{lint:"PRIVATE-COMMAND",test:"PRIVATE-TEST",zeta:"SHELL",bad:"a",secret:"DO NOT DISCLOSE"}}));
  await file(root,"deno.json",JSON.stringify({tasks:{check:"PRIVATE-DENO"}}));
  await file(root,"go.mod","fixture");
  await file(root,"nested/package.json",JSON.stringify({scripts:{notRoot:"must not be seen"}}));
  const result=await call(root,"project_scripts");
  assert.deepEqual(result.markers,["deno.json","go.mod","package.json"]);
  assert.deepEqual(result.scriptGroups[0].names,["lint","test","bad","zeta"]);
  assert.deepEqual(result.scriptGroups[1].names,["check"]);
  assert(result.tools.includes("go"));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|SHELL|secret|notRoot/);
  assert(maintenanceTools.every(entry=>entry.annotations.readOnlyHint&&entry.inputSchema.additionalProperties===false));
  await assert.rejects(call(root,"project_scripts",{run:"test"}),/Invalid|Unknown/);
});

test("test inventory respects relative filters, stable pagination, and ignored paths",async t=>{
  const root=await fixture(t);
  for(const name of ["src/z.test.ts","tests/unit/suite.py","tests/unit/ignore.jpg","src/a.spec.js","tests/database-credentials.test.ts","node_modules/thirdparty.test.ts","dist/copied.test.ts","src/program.ts"])await file(root,name,"fixture");
  assert.deepEqual(await call(root,"test_inventory",{offset:0,limit:2}),{files:["src/a.spec.js","src/z.test.ts"],matched:3,partial:false,nextOffset:2});
  assert.deepEqual((await call(root,"test_inventory",{offset:2,limit:2})).files,["tests/unit/suite.py"]);
  assert.deepEqual((await call(root,"test_inventory",{folder:"tests",filter:"SuItE"})).files,["tests/unit/suite.py"]);
  for(const bad of [{folder:"../"},{folder:"."},{folder:"src/../../"},{folder:"src:stream"},{offset:-1},{limit:500},{extra:true}])
    await assert.rejects(call(root,"test_inventory",bad),/invalid|unavailable/i);
});

test("content comparison provides byte equality/hash only, never raw text",async t=>{
  const root=await fixture(t),value="non-public-fixture سلام";
  await file(root,"src/a.txt",value);await file(root,"src/b.txt",value);await file(root,"src/c.txt",value+"\n");
  const same=await call(root,"compare_files",{left:"src/a.txt",right:"src/b.txt"});
  assert.deepEqual(same,{equal:true,left:{bytes:Buffer.byteLength(value),sha256:createHash("sha256").update(value).digest("hex")},
    right:{bytes:Buffer.byteLength(value),sha256:createHash("sha256").update(value).digest("hex")}});
  assert(!JSON.stringify(same).includes(value));
  assert.equal((await call(root,"compare_files",{left:"src/a.txt",right:"src/c.txt"})).equal,false);
  await file(root,"src/binary.txt",Buffer.from([1,0,2]));
  await file(root,"src/large.txt","a".repeat(262145));
  await file(root,"src/private-key.txt","must not be read");
  for(const bad of ["../archive","src\\a.txt","src/a.txt:meta","src/binary.txt","src/private-key.txt","src/large.txt","src/a.txt "])
    await assert.rejects(call(root,"compare_files",{left:bad,right:"src/a.txt"}),/unavailable|UTF-8|relative paths/);
});

test("aliases cannot reach another project or expose hard-linked files",async t=>{
  const root=await fixture(t),other=await fixture(t);
  const local=await file(root,"base.txt","local fixture"),outside=await file(other,"project.test.ts","nonpublic-other-fixture");
  await mkdir(join(root,"tests"));
  let made=0;
  try{await symlink(other,join(root,"tests","junction"),process.platform==="win32"?"junction":"dir");made++;}catch(e){if(!["EACCES","EPERM","ENOSYS"].includes(e.code))throw e;}
  try{await link(outside,join(root,"tests","alias.test.ts"));made++;}catch(e){if(!["EACCES","EPERM","ENOSYS","EXDEV"].includes(e.code))throw e;}
  if(!made){t.skip("Link creation is not supported in this fixture environment");return;}
  assert.deepEqual((await call(root,"test_inventory")).files,[]);
  for(const alias of ["tests/junction/project.test.ts","tests/alias.test.ts"])
    await assert.rejects(call(root,"compare_files",{left:alias,right:basename(local)}),/unavailable/);
});


test("project path lookup returns literal, bounded matches without reading contents",async t=>{
  const root=await fixture(t);
  for(const name of ["src/task[2].ts","src/task1.ts","nested/task3.png","secrets/task4.txt","src/task-token.json"])
    await file(root,name,"not part of search results");
  assert.deepEqual(await call(root,"find_project_paths",{filter:"TASK",limit:1}),
    {files:["nested/task3.png"],matched:3,partial:false,nextOffset:1});
  assert.deepEqual((await call(root,"find_project_paths",{folder:"src",filter:"[2]"})).files,["src/task[2].ts"]);
  await assert.rejects(call(root,"find_project_paths",{filter:"  "}),/Provide text/);
});
test("text metrics handle empty and mixed-newline files without exposing contents",async t=>{
  const root=await fixture(t);
  await file(root,"mixed.txt","sensitive\r\nx\nlast\ry");
  await file(root,"empty.txt","");
  await file(root,"binary.txt",Buffer.from([1,0,2]));
  assert.deepEqual(await call(root,"text_file_metrics",{path:"mixed.txt"}),
    {bytes:19,lines:4,lineBreaks:{lf:1,crlf:1,cr:1},endsWithLineBreak:false});
  assert.deepEqual(await call(root,"text_file_metrics",{path:"empty.txt"}),
    {bytes:0,lines:0,lineBreaks:{lf:0,crlf:0,cr:0},endsWithLineBreak:false});
  await assert.rejects(call(root,"text_file_metrics",{path:"binary.txt"}),/Only UTF-8/);
});
test("JSON validity hides parse details and file contents",async t=>{
  const root=await fixture(t);
  await file(root,"valid.json",'{"synthetic marker":true}');
  await file(root,"invalid.json",'{"synthetic marker":');
  assert.deepEqual(await call(root,"check_json_file",{path:"valid.json"}),{valid:true,rootType:"object"});
  assert.deepEqual(await call(root,"check_json_file",{path:"invalid.json"}),{valid:false,reason:"invalid_json"});
  await assert.rejects(call(root,"check_json_file",{path:"../outside.json"}),/relative path/);
});
test("text hygiene reports line numbers only and safely truncates long result sets",async t=>{
  const root=await fixture(t);
  await file(root,"src/conflicts.txt",["<<<<<<< hidden fixture","line ","=======","other tab\t",">>>>>>> hidden fixture",...Array(35).fill("space ")].join("\r\n"));
  const report=await call(root,"inspect_text_hygiene",{path:"src/conflicts.txt"});
  assert.deepEqual(report.possibleConflictMarkers,{count:3,lines:[1,3,5]});
  assert.equal(report.trailingWhitespace.count,37);
  assert.deepEqual(report.trailingWhitespace.lines.slice(0,3),[2,4,6]);
  assert.equal(report.trailingWhitespace.lines.length,24);
  assert(!JSON.stringify(report).includes("hidden fixture"));
});
