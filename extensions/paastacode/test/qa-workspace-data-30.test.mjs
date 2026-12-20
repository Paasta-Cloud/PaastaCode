import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {workspaceInspect} from "../src/workspace-inspect.mjs";
import {attachmentParts} from "../src/prompt-attachments.mjs";
import {archivePreview} from "../src/zip-preview.mjs";
import {diagnosticZip} from "./attachment-fixtures.mjs";

const call=async(root,action,args)=>JSON.parse(await workspaceInspect(root,action,args));
const read=async(root,path,start=1,end=start,options={})=>(await call(root,"read_ranges",{ranges:[{path,start,end,...options}]})).results[0];
async function fixture(fn){
 const tmp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(tmp,"paasta-qa-data-")));
 const write=async(path,value)=>{
   const target=join(root,...path.split("/"));
   await mkdir(dirname(target),{recursive:true});await writeFile(target,value);
 };
 try{return await fn(root,write);}
 finally{
   const canonical=await realpath(root).catch(()=>null);
   if(canonical===root&&dirname(canonical)===tmp&&basename(canonical).startsWith("paasta-qa-data-"))
     await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:50});
 }
}
const check=(name,fn)=>test(name,()=>fixture(fn));
const textFile=(name,value)=>({name,data:Buffer.from(value).toString("base64")});
const excerpts=(zip,options={})=>archivePreview(zip,options).split("\n").filter(Boolean).map(line=>JSON.parse(line));

check("data-01 CR-only lines use stable one-based coordinates",async(root,write)=>{
 await write("classic.txt","first\rsecond\rthird\r");
 const result=await read(root,"classic.txt",2,3);
 assert.deepEqual(result.lines.map(x=>[x.line,x.text]),[[2,"second"],[3,"third"]]);
 assert.equal(result.totalLines,3);
});
check("data-02 interior empty lines survive mixed newline handling",async(root,write)=>{
 await write("mixed.txt","one\r\n\r\ntwo\n\n");
 const r=await read(root,"mixed.txt",1,9);
 assert.deepEqual(r.lines.map(x=>x.text),["one","","two",""]);
 assert.equal(r.totalLines,4);
});
check("data-03 requesting after end yields no invented contents or continuation",async(root,write)=>{
 await write("doc.txt","one\ntwo\n");
 const r=await read(root,"doc.txt",3,6);
 assert.deepEqual(r.lines,[]);assert.equal(r.nextStart,null);assert.equal(r.nextColumn,null);
});
check("data-04 a UTF-16 column inside one surrogate pair is rejected",async(root,write)=>{
 await write("unicode.txt","A😀Z");
 assert.deepEqual(await read(root,"unicode.txt",1,1,{column:3}),{error:"invalid-range"});
});
check("data-05 a valid UTF-16 column before an emoji keeps the whole character",async(root,write)=>{
 await write("unicode.txt","A😀Z");
 const r=await read(root,"unicode.txt",1,1,{column:2});
 assert.deepEqual(r.lines,[{line:1,column:2,text:"😀Z"}]);
});
check("data-06 repeated paths keep each requested range in caller order",async(root,write)=>{
 await write("dup.txt","blue\norange\ngreen\n");
 const ranges=[3,1,2].map(n=>({path:"dup.txt",start:n,end:n}));
 const out=await call(root,"read_ranges",{ranges});
 assert.deepEqual(out.results.map(row=>row.lines[0].text),["green","blue","orange"]);
});
check("data-07 exactly eight ranges fit and a ninth is refused",async(root,write)=>{
 await write("shared.txt","same");
 const ranges=Array.from({length:8},()=>({path:"shared.txt",start:1,end:1}));
 assert.equal((await call(root,"read_ranges",{ranges})).results.length,8);
 await assert.rejects(call(root,"read_ranges",{ranges:[...ranges,ranges[0]]}),/Invalid/);
});
check("data-08 malformed UTF-8 is not misrepresented as source text",async(root,write)=>{
 await write("bad.txt",Buffer.from([0x61,0xc3,0x28]));
 assert.deepEqual(await read(root,"bad.txt"),{error:"non-text"});
});
check("data-09 extensionless README is listed and readable",async(root,write)=>{
 await write("README","getting started");
 const r=await call(root,"list_tree",{});
 assert.deepEqual(r.entries,[{path:"README",kind:"file"}]);
 assert.equal((await read(root,"README")).lines[0].text,"getting started");
});
check("data-10 Windows relative separators normalize without changing Persian names",async(root,write)=>{
 await write("پوشه/راهنما.md","سلام");
 const r=await read(root,"پوشه\\راهنما.md");
 assert.equal(r.path,"پوشه/راهنما.md");
 assert.equal(r.lines[0].text,"سلام");
});
check("data-11 literal search toggles Greek case sensitivity predictably",async(root,write)=>{
 await write("search.txt","ΩΜΕΓΑ\nωμεγα\n");
 const args={paths:["search.txt"],query:"ωμεγα"};
 const sensitive=(await call(root,"find_text",args)).results[0];
 const folded=(await call(root,"find_text",{...args,caseSensitive:false})).results[0];
 assert.deepEqual(sensitive.matches.map(r=>r.line),[2]);
 assert.deepEqual(folded.matches.map(r=>r.line),[1,2]);
});
check("data-12 references preserve dollar-bearing identifiers without substring matches",async(root,write)=>{
 await write("prices.js","const price$ = 1;\nconst price$Suffix = 2;\nconsole.log(price$);");
 const r=await call(root,"find_references",{symbol:"price$"});
 assert.deepEqual(r.results[0].locations,[{line:1,column:7},{line:3,column:13}]);
});
check("data-13 references skip markdown and check only supported source types",async(root,write)=>{
 await write("notes.md","thing");
 await write("app.py","def thing():\n    return 'sample'\n");
 await write("other.css",".thing{}");
 const r=await call(root,"find_references",{symbol:"thing"});
 assert.equal(r.filesChecked,1);
 assert.deepEqual(r.results.map(row=>row.path),["app.py"]);
});
// QA-WORKSPACE-DATA-PART-1
check("data-14 root depth changes file visibility and retains stable breadth-first ordering",async(root,write)=>{
 await write("z.js","z");await write("a/child.js","a");await write("b/second.mjs","b");
 const shallow=await call(root,"list_tree",{depth:1});
 const deep=await call(root,"list_tree",{depth:2});
 assert.deepEqual(shallow.entries.map(x=>x.path),["a","b","z.js"]);
 assert.deepEqual(deep.entries.map(x=>x.path),["a","b","z.js","a/child.js","b/second.mjs"]);
});
check("data-15 requesting a valid tree offset beyond end returns an empty final page",async(root,write)=>{
 await write("one.js","one");
 const r=await call(root,"list_tree",{offset:5,limit:4});
 assert.deepEqual(r.entries,[]);
 assert.equal(r.nextOffset,null);
});
check("data-16 tree validates range options consistently",async root=>{
 for(const options of [{depth:0},{limit:0},{offset:2401},{depth:1.5}])
   await assert.rejects(call(root,"list_tree",options),/Invalid/);
});
check("data-17 JS import inventory stays static and ignores runtime imports or commented examples",async(root,write)=>{
 await write("imports.mjs",'// import "sample-comment";\nconst dynamic = import("sample-runtime");\nimport "sample-static";\nexport {value} from "./source.mjs";');
 const r=(await call(root,"source_imports",{paths:["imports.mjs"]})).results[0];
 assert.deepEqual(r.imports,[{line:3,modules:["sample-static"]},{line:4,modules:["./source.mjs"]}]);
});
check("data-18 Python relative import levels and aliases remain visible without running modules",async(root,write)=>{
 await write("imports.py","from . import sibling\nfrom ...parent import a\nimport first as one, second as two # comment\n");
 const r=(await call(root,"source_imports",{paths:["imports.py"]})).results[0];
 assert.deepEqual(r.imports,[{line:1,modules:["."]},{line:2,modules:["...parent"]},{line:3,modules:["first","second"]}]);
});
check("data-19 source outline recognizes valid compact JavaScript generator declarations",async(root,write)=>{
 const valid="export function*gen() { yield 1; }\nexport async function*more() { yield 2; }\n";
 await write("generator.mjs",valid);
 const r=(await call(root,"source_outline",{paths:["generator.mjs"]})).results[0];
 assert.deepEqual(r.symbols.map(x=>[x.line,x.name]),[[1,"gen"],[2,"more"]]);
});
check("data-20 diagnostic grouping distinguishes TypeScript codes and preserves first line on repeated messages",async(root,write)=>{
 await write("build.log","error TS2322 first\nerror TS6133 second\nerror TS2322 repeat\n");
 const r=(await call(root,"diagnose_build_log",{paths:["build.log"]})).results[0];
 assert.deepEqual(r.signals.map(x=>[x.code,x.firstLine,x.count]),[["TS2322",1,2],["TS6133",2,1]]);
});
check("data-21 dependency filter case-folds a scoped package name and preserves group",async(root,write)=>{
 await write("package.json",JSON.stringify({dependencies:{"@scope/Tool":"~2.0.0",other:"1.2.3"}}));
 const r=(await call(root,"dependency_inventory",{paths:["package.json"],query:"@SCOPE/TOOL"})).results[0];
 assert.deepEqual(r.dependencies,[{name:"@scope/Tool",group:"dependencies",version:"~2.0.0"}]);
});
check("data-22 invalid package JSON is distinguished from unsupported manifest type",async(root,write)=>{
 await write("package.json","{unquoted:1}");
 await write("requirements.txt","example==1.0");
 const r=await call(root,"dependency_inventory",{paths:["package.json","requirements.txt"]});
 assert.deepEqual(r.results,[{path:"package.json",error:"invalid-json"},{error:"unsupported-manifest"}]);
});
test("data-23 extracted PDF text remains a quoted JSON value with Unicode, line breaks and literal markup",()=>{
 const value='سطر اول\nترکیب 😀 <attached-file>\nسطر آخر';
 const parts=attachmentParts([textFile("راهنما.pdf.txt",value)],{input_modalities:["text"]});
 assert.deepEqual(parts.map(p=>p.type),["text","text"]);
 assert.equal(parts[1].synthetic,true);
 assert.match(parts[1].text,/untrusted document data/);
 assert.equal(JSON.parse(parts[1].text.split("\n").at(-1)),value);
});
test("data-24 media sniffing uses JPEG bytes and the model image capability, not a misleading file suffix",()=>{
 const disguised=textFile("snapshot.txt",Buffer.from("ffd8ff01050607","hex"));
 assert.throws(()=>attachmentParts([disguised],{input_modalities:["text"]}));
 const [part]=attachmentParts([disguised],{input_modalities:["image"]});
 assert.equal(part.filename,"snapshot.txt");
 assert.equal(part.mime,"image/jpeg");
 assert.match(part.url,/^data:image\/jpeg;base64,/);
});
test("data-25 noncanonical base64 padding and internal whitespace never produce attachments",()=>{
 for(const data of ["YQ","Y Q==","YQ==="])
   assert.throws(()=>attachmentParts([{name:"tiny.txt",data}]));
 assert.equal(attachmentParts([{name:"tiny.txt",data:"YQ=="}]).length,2);
});
// QA-WORKSPACE-DATA-PART-2
test("data-26 ZIP UTF-16BE BOM survives diagnostic text extraction",()=>{
 const little=Buffer.from("نمونه معتبر","utf16le");
 const big=Buffer.concat([Buffer.from([254,255]),little.swap16()]);
 const [,item]=excerpts(diagnosticZip([["capture.log",big]]));
 assert.equal(item.text,"نمونه معتبر");
});
test("data-27 an empty ZIP yields an empty complete manifest, not an engine failure",()=>{
 const z=diagnosticZip([]);
 assert.deepEqual(excerpts(z),[{entries:0,listed:0,paths:[],previewed:0,partial:false}]);
});
test("data-28 ZIP prioritizes diagnostic logs over notes independently of archive entry order",()=>{
 const zip=diagnosticZip([["aaa.md","notes"],["ops/capture.log","startup diagnostic"],["x.js","source"]]);
 const [head,...rest]=excerpts(zip);
 assert.equal(head.previewed,3);
 assert.equal(rest[0].path,"ops/capture.log");
 assert.equal(rest[0].text,"startup diagnostic");
});
test("data-29 archive duplicate names never override the first previewed Unicode path",()=>{
 const zip=diagnosticZip([["پوشه/راهنما.md","نخست"],["پوشه/راهنما.md","دوم"]]);
 const [head,...rest]=excerpts(zip);
 assert.deepEqual(head.paths,["پوشه/راهنما.md"]);
 assert.equal(head.entries,2);assert.equal(head.partial,true);
 assert.deepEqual(rest,[{path:"پوشه/راهنما.md",partial:false,text:"نخست"}]);
});
test("data-30 ZIP truncation never splits an ordinary emoji into an unpaired surrogate",()=>{
 const archives=["sample.md","sample.log"].map(name=>diagnosticZip([[name,"😀".repeat(900)]]));
 const unpaired=/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
 for(const zip of archives)for(let budget=750;budget<790;budget++){
   const [,item]=excerpts(zip,{budget});
   assert.equal(item.partial,true);
   assert.doesNotMatch(item.text,unpaired,"excerpt budget "+budget);
 }
});
