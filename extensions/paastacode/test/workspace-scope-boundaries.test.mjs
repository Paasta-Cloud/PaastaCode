import test from "node:test";
import a from "node:assert/strict";
import {mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
import {requestedWorkspaceRead as read} from "../src/workspace-read-request.mjs";
import {requestedV2ProjectInspection as parse,inspectV2Project as inspect} from "../src/opencode-v2-project-inspection.mjs";

test("single scope survives periods and em dashes with or without whitespace",()=>{
 for(const ask of ["Read data/current.json:4-4. What is the value?","Read data/current.json:4-4.","Read data/current.json:4-4 \u2014 clarify","Read data/current.json:4-4\u2014clarify","Please inspect \x60data/current.json:4-4\x60. Why?"]){
   a.deepEqual(read(ask),{path:"data/current.json",start:4,end:4,confirmed:true},ask);
 }
 a.equal(read("Read a.js:4.What"),null);
});
test("multi-range scope does not include paths mentioned in separated instructions",()=>{
 for(const end of [". Report secret.txt:2, other.mjs:4.","."," \u2014 report unrelated.json:2","\u2014report"]){
   const result=parse("Read ranges: a.mjs:1-3, b.mjs:2"+end);
   a.deepEqual(result?.args.ranges,[{path:"a.mjs",start:1,end:3},{path:"b.mjs",start:2,end:2}]);
 }
});
test("dependency and literal search scan complete scope and preserve dots and dashes in query",()=>{
 const deps=parse("dependencies: package.json. Report what you spotted, not other.js");
 a.deepEqual(deps.args.paths,["package.json"]);a.equal(deps.action,"dependency_inventory");
 const captions=parse('find "Example. More \u2014 text" in a.txt, b.txt. Summarize.');
 a.deepEqual(captions.args.paths,["a.txt","b.txt"]);a.equal(captions.args.query,"Example. More \u2014 text");
});
test("malformed and multiline scope never downgrade to a partial file read",()=>{
 for(const ask of ['"Read a.js:1. report"',"read \x60a.js:1. report","read a.js:1\x60. report","read a.js:1\u2028read b.js:1","read a.js:1, ../outside.js:1. report","read a.js:1; b.js:1-99. report","read .hidden/a.js:1. report","read a/../b.js:1. report"]){
   a.equal(read(ask),null,ask);a.equal(parse(ask),null,ask);
 }
 for(const ask of ["Read ranges: \x60a.js:1, b.js:2. Report","dependencies: a/../package.json. Report","dependencies: .hidden. Report"]){
   a.equal(parse(ask),null,ask);
 }
});
test("missing and binary rows identify only their ordered approved paths",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-scope-boundary-")));
 try{
   await writeFile(join(root,"good.js"),"const fixture = 4;");
   await writeFile(join(root,"binary.js"),Buffer.from([0x61,0,0x63]));
   const request=parse("Read ranges: missing.js:1, good.js:1, binary.js:1. Also read unrelated.js:1");
   const result=await inspect(root,request);
   a.deepEqual(result,{operation:"read_ranges",results:[
      {path:"missing.js",error:"not-available"},
      {path:"good.js",lines:[{line:1,text:"const fixture = 4;"}],truncated:false},
      {path:"binary.js",error:"non-text"}
   ]});
   a.equal((await inspect(root,structuredClone(request))).error,"unapproved_inspection");
 }finally{
   const resolved=await realpath(root).catch(()=>null);
   if(resolved===root&&dirname(resolved)===base&&basename(resolved).startsWith("paasta-scope-boundary-"))
     await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:50});
 }
});
