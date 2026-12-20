import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,symlink,link,realpath,rm} from "node:fs/promises";
import {join,basename,dirname} from "node:path";
import {tmpdir} from "node:os";
import {workspaceInspect,workspaceInspectTools} from "../src/workspace-inspect.mjs";

const call=async(root,name,args)=>JSON.parse(await workspaceInspect(root,name,args));
async function disposable(run){
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-inspect-test-")));
 try{return await run(base);}finally{
  const path=await realpath(base);assert.equal(dirname(path),await realpath(tmpdir()));assert.match(basename(path),/^paasta-inspect-test-/);
  await rm(path,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
}
test("batch source excerpts keep caller order, line offsets, UTF-16 columns and UTF-8 filenames",async()=>disposable(async root=>{
 await mkdir(join(root,"src"));
 await writeFile(join(root,"src","فارسی.js"),"// یک\r\nexport const value = true;\r\n");
 await writeFile(join(root,"src","long.md"),"😀".repeat(2200)+"\nlast\n");
 const ranges=[{path:"src/long.md",start:1,end:3},{path:"src\\فارسی.js",start:2,end:2},{path:"src/missing.js",start:1,end:1}];
 const {results}=await call(root,"read_ranges",{ranges});
 assert.equal(results[0].lines[0].line,1);assert.equal(results[0].nextStart,1);assert.equal(results[0].nextColumn,2049);
 assert.equal(results[0].lines[0].text,"😀".repeat(1024));
 const {sha256,...excerptResult}=results[1];assert.match(sha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(excerptResult,{path:"src/فارسی.js",totalLines:2,lines:[{line:2,column:1,text:"export const value = true;"}],nextStart:null,nextColumn:null});
 assert.deepEqual(results[2],{error:"not-available"});
 const result=(await call(root,"read_ranges",{ranges:[{path:"src/long.md",start:1,end:3,column:results[0].nextColumn}]})).results[0];
 assert.equal(result.lines[0].column,2049);assert.equal(result.lines[0].text,"😀".repeat(1024));
 const overview=await call(root,"file_overview",{paths:["src/فارسی.js","src/long.md"]});
 assert.equal(overview.results[0].lines,2);assert.equal(overview.results[1].bytes,8806);
}));
test("isolated inspection rejects escape, dot/secret paths, aliases, hardlinks, non-text and large files",async()=>disposable(async base=>{
 const root=join(base,"repo"),outside=join(base,"other");
 await mkdir(root);await mkdir(outside);
 await writeFile(join(outside,"secret.js"),"PRIVATE_FIXTURE_SECRET");
 await symlink(outside,join(root,"jump"),process.platform==="win32"?"junction":"dir");
 await link(join(outside,"secret.js"),join(root,"hard.js"));
 await writeFile(join(root,"passwords.json"),"PRIVATE_FIXTURE_SECRET");
 await writeFile(join(root,".env"),"PRIVATE_FIXTURE_SECRET");
 await writeFile(join(root,"bin.js"),Buffer.from([65,0,66]));
 await writeFile(join(root,"large.js"),Buffer.alloc(512*1024+1,65));
 const attempt=["../other/secret.js","jump/secret.js","hard.js",".env","passwords.json","bin.js","large.js","src.js:alt"];
 const r=await call(root,"file_overview",{paths:attempt});
 assert.deepEqual(r.results.map(item=>item.error),["blocked-path","blocked-path","blocked-path","blocked-path","blocked-path","non-text","too-large","blocked-path"]);
 assert(!JSON.stringify(r).includes("PRIVATE_FIXTURE_SECRET"));
 const visible=await call(root,"list_tree",{depth:2});
 assert(!visible.entries.some(e=>/jump|hard|password|env/.test(e.path)));
}));
test("tree and literal-match result paging; malicious IDs/paths are not executed or enumerated",async()=>disposable(async root=>{
 await mkdir(join(root,"unit"));await mkdir(join(root,"node_modules"));
 await writeFile(join(root,"unit","a.js"),"needle [*]\ntext\nneedle [*]\n");
 await writeFile(join(root,"unit","b.log"),"needle log");
 await writeFile(join(root,"node_modules","hidden.js"),"needle dependency");
 const a=await call(root,"list_tree",{depth:2,limit:1});
 assert.deepEqual(a.entries,[{path:"unit",kind:"directory"}]);assert.equal(a.nextOffset,1);
 const b=await call(root,"list_tree",{depth:2,offset:a.nextOffset,limit:1});
 assert.deepEqual(b.entries,[{path:"unit/a.js",kind:"file"}]);assert.equal(b.nextOffset,null);
 const match=(await call(root,"find_text",{paths:["unit/a.js"],query:"[*]",limit:1})).results[0];
 assert.deepEqual(match.matches.map(m=>m.line),[1]);assert.equal(match.nextStart,3);
 const second=(await call(root,"find_text",{paths:["unit/a.js"],query:"[*]",start:match.nextStart,limit:1})).results[0];
 assert.deepEqual(second.matches.map(m=>m.line),[3]);assert.equal(second.nextStart,null);
 await assert.rejects(workspaceInspect(root,"read_ranges",{ranges:[{path:"unit/a.js",start:2,end:1}]}),/Invalid/);
 await assert.rejects(workspaceInspect(root,"find_text",{paths:["unit/a.js"],query:"\r\n",exec:"nope"}),/Invalid/);
 assert.equal(workspaceInspectTools.length,10);assert(workspaceInspectTools.every(t=>t.annotations.readOnlyHint&&!t.annotations.openWorldHint));
}));


test("recognizable tokens are redacted before excerpts or literal searches",async()=>disposable(async root=>{
  const token="ghp_"+"q".repeat(36);
  await writeFile(join(root,"app.js"),'const token = "'+token+'";\n');
  await writeFile(join(root,"key-sample.txt"),"-----BEGIN OPENSSH PRIVATE KEY-----\nfixture\n-----END OPENSSH PRIVATE KEY-----\n");
  const result=await call(root,"read_ranges",{ranges:[{path:"app.js",start:1,end:1},{path:"key-sample.txt",start:1,end:1}]});
  assert.match(JSON.stringify(result),/REDACTED/);
  assert(!JSON.stringify(result).includes(token));
  assert.equal(result.results[1].error,"blocked-path");
  const search=await call(root,"find_text",{paths:["app.js"],query:token});
  assert(!JSON.stringify(search).includes(token));
}));

test("case-insensitive search previews contain late hits after expanding Unicode",async()=>disposable(async root=>{
  await writeFile(join(root,"search.txt"),"x".repeat(900)+" late MARKER\n"+"\u0130".repeat(320)+" another Marker\n");
  const {results}=await call(root,"find_text",{paths:["search.txt"],query:"marker",caseSensitive:false});
  assert.deepEqual(results[0].matches.map(row=>row.line),[1,2]);
  assert(results[0].matches.every(row=>row.clipped&&/marker/i.test(row.preview)));
}));

test("focused source scans retain line numbers, pagination and boundary validation",async()=>disposable(async root=>{
 await writeFile(join(root,"entry.ts"),'import type {Node} from "./types";\nimport "./theme.css";\nexport async function render() {}\nexport function renderAgain() {}\nconst render = () => 1;\n');
 await writeFile(join(root,"module.py"),'from .handler import run\nimport sys, pathlib as p\nasync def render():\n    pass\n');
 const locations=await call(root,"locate_symbols",{paths:["entry.ts","module.py","../outside.ts"],symbols:["render"],context:1,limit:1});
 assert.deepEqual(locations.results.map(item=>item.symbols?.map(row=>row.line)??item.error),[[3],[3],"blocked-path"]);
 assert.equal(locations.results[0].nextStart,5);
 assert.equal(locations.results[0].symbols[0].nearby.length,3);
 const imported=await call(root,"source_imports",{paths:["entry.ts","module.py"],limit:1});
 assert.deepEqual(imported.results.map(item=>item.imports[0]),[{line:1,modules:["./types"]},{line:1,modules:[".handler"]}]);
 assert.equal(imported.results[0].nextStart,2);
 const resumed=await call(root,"source_imports",{paths:["module.py"],start:2});
 assert.deepEqual(resumed.results[0].imports,[{line:2,modules:["sys","pathlib"]}]);
 await assert.rejects(workspaceInspect(root,"locate_symbols",{paths:["entry.ts"],symbols:[".*"]}),/Invalid/);
}));

test("scoped references page exact tokens without reading ignored files; outlines stay compact",async()=>disposable(async root=>{
 await mkdir(join(root,"src"));await mkdir(join(root,"node_modules"));
 await writeFile(join(root,"src","a.js"),"const render = () => render();\nconst renderHelper = 0;\nrender render render render\n");
 await writeFile(join(root,"src","b.py"),"def render():\n    pass\n");
 await writeFile(join(root,"node_modules","hidden.js"),"render");
 await writeFile(join(root,"outside.js"),"render");
 const first=await call(root,"find_references",{folder:"src",symbol:"render",limit:1});
 assert.deepEqual(first.results[0].locations,[{line:1,column:7},{line:1,column:22},{line:3,column:1},{line:3,column:8}]);
 assert.equal(first.results[0].moreInFile,true);assert.equal(first.nextOffset,1);
 const second=await call(root,"find_references",{folder:"src",symbol:"render",offset:first.nextOffset,limit:8});
 assert.deepEqual(second.results,[{path:"src/b.py",locations:[{line:1,column:5}],moreInFile:false}]);
 assert.equal((await call(root,"find_references",{folder:"node_modules",symbol:"render"})).error,"blocked-path");
 const outlined=await call(root,"source_outline",{paths:["src/a.js","src/b.py"],limit:1});
 assert.deepEqual(outlined.results[0].symbols,[{line:1,name:"render",kind:"const"}]);
 assert.equal(outlined.results[0].nextStart,2);
 assert.deepEqual(outlined.results[1].symbols,[{line:1,name:"render",kind:"def"}]);
 assert(!JSON.stringify(outlined).includes("pass"));
}));

test("file overview returns SHA-256 of exact bytes including BOM and CRLF",async()=>disposable(async root=>{
 const {createHash}=await import("node:crypto");
 const raw=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from("one\r\ntwo\r\n")]);
 await writeFile(join(root,"exact.txt"),raw);
 const result=(await call(root,"file_overview",{paths:["exact.txt"]})).results[0];
 assert.deepEqual(result,{path:"exact.txt",bytes:raw.length,lines:2,sha256:createHash("sha256").update(raw).digest("hex")});
 const read=(await call(root,"read_ranges",{ranges:[{path:"exact.txt",start:1,end:2}]})).results[0];
 assert.equal(read.sha256,result.sha256);
}));

test("dependency and log analysis report bounded structured evidence without exposing scripts or log bytes",async()=>disposable(async root=>{
 await writeFile(join(root,"package.json"),JSON.stringify({scripts:{test:"secret command"},dependencies:{alpha:"^1.2.3",beta:"https://fake.example/private"},devDependencies:{"@scope/dev":"~2.1.0"}}));
 await writeFile(join(root,"fixture.log"),"\u001b[31merror TS2322: personal project contents\u001b[0m\nerror TS2322: repeated\nWARN deprecated\nModule not found: /fake/private-path\n");
 const first=(await call(root,"dependency_inventory",{paths:["package.json"],limit:1})).results[0];
 assert.deepEqual(first.dependencies,[{name:"alpha",group:"dependencies",version:"^1.2.3"}]);assert.equal(first.nextOffset,1);
 const resumed=(await call(root,"dependency_inventory",{paths:["package.json"],offset:first.nextOffset})).results[0];
 assert.deepEqual(resumed.dependencies,[{name:"beta",group:"dependencies",version:null,nonRegistrySpec:true},{name:"@scope/dev",group:"devDependencies",version:"~2.1.0"}]);
 assert(!JSON.stringify(resumed).includes("private"));assert(!JSON.stringify(first).includes("secret command"));
 const log=(await call(root,"diagnose_build_log",{paths:["fixture.log"],limit:2})).results[0];
 assert.deepEqual(log.signals,[{kind:"typecheck",severity:"error",firstLine:1,count:2,code:"TS2322"},{kind:"deprecated",severity:"warning",firstLine:3,count:1}]);
 assert.equal(log.nextStart,4);
 const tail=(await call(root,"diagnose_build_log",{paths:["fixture.log","../outside.log"],start:4})).results;
 assert.deepEqual(tail[0].signals,[{kind:"missing-module",severity:"error",firstLine:4,count:1}]);
 assert.deepEqual(tail[1],{error:"blocked-path"});
 assert(!JSON.stringify(tail).includes("private-path"));
 assert.deepEqual((await call(root,"read_ranges",{ranges:[{path:"fixture.log",start:1,end:1}]})).results,[{error:"non-text"}]);
}));
