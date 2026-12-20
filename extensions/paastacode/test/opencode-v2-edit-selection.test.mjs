import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {changeWorkspaceFile,selectedWorkspaceExcerpt} from "../src/workspace-change.mjs";

test("reviewed contiguous selection keeps CRLF boundaries and rejects a stale original",async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-crlf-selection-"));
 const path="fixture.js",file=join(root,path),initial="a();\r\nb();\r\nc();\r\nd();\r\n";
 try{
  await writeFile(file,initial);
  const expected=createHash("sha256").update(initial).digest("hex");
  const find=await selectedWorkspaceExcerpt(root,{path,expected,start:2,end:3});
  assert.equal(find,"b();\r\nc();");
  assert.equal(await readFile(file,"utf8"),initial);
  await changeWorkspaceFile(root,{action:"replace",path,expected,find,text:"B();\r\nC();"});
  assert.equal(await readFile(file,"utf8"),"a();\r\nB();\r\nC();\r\nd();\r\n");
  await assert.rejects(selectedWorkspaceExcerpt(root,{path,expected,start:2,end:3}),{workspaceChange:"file_changed"});
 }finally{await rm(root,{recursive:true,force:true});}
});
