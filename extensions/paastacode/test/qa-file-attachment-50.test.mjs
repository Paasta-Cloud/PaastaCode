import test from "node:test";
import a from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from "node:fs/promises";
import {join,dirname,basename} from "node:path";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {workspaceInspect} from "../src/workspace-inspect.mjs";
import {attachmentParts,ensureAttachmentModel} from "../src/prompt-attachments.mjs";
import {archivePreview} from "../src/zip-preview.mjs";
import {prepareAttachment} from "../web/prepare-attachment.js";
import {sniffMedia,maxInlineFile} from "../web/attachment-policy.js";
import {diagnosticZip} from "./attachment-fixtures.mjs";

const tool=async(r,n,x)=>JSON.parse(await workspaceInspect(r,n,x));
const single=async(r,n,path,x={})=>(await tool(r,n,{paths:[path],...x})).results[0];
const range=async(r,path,start,end,more={})=>(await tool(r,"read_ranges",{ranges:[{path,start,end,...more}]})).results[0];
const one=(n,f)=>test(n,async()=>{
  const tmp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(tmp,"paasta-qa-300-")));
  const put=async(name,value)=>{const path=join(root,...name.split("/"));await mkdir(dirname(path),{recursive:true});await writeFile(path,value);};
  try{await f(root,put);}
  finally{const path=await realpath(root).catch(()=>null);
    if(path===root&&dirname(path)===tmp&&basename(path).startsWith("paasta-qa-300-"))await rm(path,{recursive:true,force:true,maxRetries:4,retryDelay:50});
  }
});
const item=(name,s)=>({name,data:Buffer.from(s).toString("base64")});
const zip=(entries,opts)=>archivePreview(diagnosticZip(entries),opts).trim().split("\n").map(JSON.parse);
const face="\u{1f642}",han="\u8cc7\u6599";
one("file-01 UTF8 BOM excluded from lines but included in byte count and hash",async(r,p)=>{
 const bytes=Buffer.from("\ufeff"+han+"\r\n");await p("info.txt",bytes);
 a.deepEqual(await single(r,"file_overview","info.txt"),{path:"info.txt",lines:1,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});
 a.equal((await range(r,"info.txt",1,1)).lines[0].text,han);
});
one("file-02 zero-byte overview is distinct from a single blank line",async(r,p)=>{
 await p("empty.txt","");await p("blank.txt","\n");
 a.equal((await single(r,"file_overview","empty.txt")).lines,0);
 a.equal((await single(r,"file_overview","blank.txt")).lines,1);
});
one("file-03 120-row continuation restarts exactly at row 121",async(r,p)=>{
 await p("rows.txt",Array.from({length:128},(_,i)=>"row "+(i+1)).join("\n"));
 const head=await range(r,"rows.txt",1,128);a.equal(head.lines.length,120);a.equal(head.nextStart,121);
 const tail=await range(r,"rows.txt",head.nextStart,128,{column:head.nextColumn});a.equal(tail.lines.at(-1).text,"row 128");
});
one("file-04 4096-byte excerpt reconstructs one multi-byte line across pages",async(r,p)=>{
 const input=(han+face).repeat(1000);await p("multi.txt",input);
 let column=1,found="";
 do{const result=await range(r,"multi.txt",1,1,{column});a.ok(Buffer.byteLength(result.lines[0].text)<=4096);found+=result.lines[0].text;column=result.nextColumn;}while(column&&found.length<input.length);
 a.equal(found,input);
});
one("file-05 column after last scalar is empty, next column past end is invalid",async(r,p)=>{
 await p("one.txt","abc");a.equal((await range(r,"one.txt",1,1,{column:4})).lines[0].text,"");
 a.deepEqual(await range(r,"one.txt",1,1,{column:5}),{error:"invalid-range"});
});
one("file-06 changed bytes alter fingerprint with no output content leaked by overview",async(r,p)=>{
 await p("state.txt","alpha");const x=await single(r,"file_overview","state.txt");await p("state.txt","bravo");
 const y=await single(r,"file_overview","state.txt");a.equal(x.bytes,y.bytes);a.notEqual(x.sha256,y.sha256);a.equal(Object.hasOwn(y,"text"),false);
});
one("file-07 exact 512 KiB is inspectable, one more byte is too large",async(r,p)=>{
 await p("cap.txt",Buffer.alloc(512*1024,65));a.equal((await single(r,"file_overview","cap.txt")).bytes,512*1024);
 await p("cap.txt",Buffer.alloc(512*1024+1,65));a.deepEqual(await single(r,"file_overview","cap.txt"),{error:"too-large"});
});
one("file-08 tree with subfolder excludes root siblings and uses root-relative paths",async(r,p)=>{
 await p("docs/readme.md","a");await p("docs/help/guide.md","b");await p("outside.md","c");
 const x=await tool(r,"list_tree",{path:"docs",depth:2});a.equal(x.path,"docs");a.deepEqual(x.entries.map(y=>y.path),["docs/help","docs/readme.md","docs/help/guide.md"]);
});
one("file-09 two tree pages concatenate without duplicates or omission",async(r,p)=>{
 for(const f of ["bb/a.ts","aa/z.py","bb/z.ts","top.md"])await p(f,"x");
 const x=await tool(r,"list_tree",{depth:2,limit:4}),y=await tool(r,"list_tree",{depth:2,offset:x.nextOffset,limit:4});
 a.deepEqual([...x.entries,...y.entries],(await tool(r,"list_tree",{depth:2})).entries);a.equal(y.nextOffset,null);
});
one("file-10 directory input distinguishes unsupported direct file overview",async(r,p)=>{
 await p("static.json/child.mjs","x");a.deepEqual(await single(r,"file_overview","static.json"),{error:"blocked-path"});
});
one("file-11 missing item does not spoil adjacent successful batch slots",async(r,p)=>{
 await p("before.txt","one");await p("after.txt","two");
 const result=await tool(r,"file_overview",{paths:["before.txt","missing.txt","after.txt"]});
 a.deepEqual(result.results.map(x=>x.path??x.error),["before.txt","not-available","after.txt"]);
});
one("file-12 literal regex punctuation doesn't match ordinary characters",async(r,p)=>{
 await p("terms.txt","aaaa\n.*\nax\n");a.deepEqual((await single(r,"find_text","terms.txt",{query:".*"})).matches.map(x=>x.line),[2]);
});
one("file-13 search resumes at next matching line across sparse results",async(r,p)=>{
 await p("match.txt","yes\nno\nno\nyes\nno\nyes");
 const x=await single(r,"find_text","match.txt",{query:"yes",limit:1});a.equal(x.nextStart,4);
 const y=await single(r,"find_text","match.txt",{query:"yes",start:x.nextStart,limit:2});a.deepEqual(y.matches.map(z=>z.line),[4,6]);a.equal(y.nextStart,null);
});
one("file-14 case expansion does not shift a late search preview away from the raw hit",async(r,p)=>{
 await p("fold.txt","\u0130".repeat(90)+"ZZ NEEDLE "+face);
 const x=await single(r,"find_text","fold.txt",{query:"needle",caseSensitive:false});
 a.match(x.matches[0].preview,/ZZ NEEDLE/);a.equal(x.matches[0].clipped,true);
});
one("file-15 matches are one row per line and not duplicated for repeat hits",async(r,p)=>{
 await p("repeat.txt","hey hey hey\nhey");
 a.deepEqual((await single(r,"find_text","repeat.txt",{query:"hey"})).matches.map(x=>x.line),[1,2]);
});
one("file-16 bounded source context stops at file ends and clips by bytes",async(r,p)=>{
 await p("bounds.py","def start():\n    text='"+face.repeat(50)+"'\ndef end():\n    pass");
 const x=await single(r,"locate_symbols","bounds.py",{symbols:["start","end"],context:2});
 a.deepEqual(x.symbols[0].nearby.map(y=>y.line),[1,2,3]);a.equal(x.symbols[0].nearby[1].clipped,true);a.ok(Buffer.byteLength(x.symbols[0].nearby[1].text)<=120);
 a.deepEqual(x.symbols[1].nearby.map(y=>y.line),[1,2,3,4]);
});
one("file-17 import pagination carries forward to the next declaration, not next row",async(r,p)=>{
 await p("imports.ts",'import {a} from "./a";\n// skip\n\nexport {c} from "./c";');
 const x=await single(r,"source_imports","imports.ts",{limit:1});a.equal(x.nextStart,4);
 const y=await single(r,"source_imports","imports.ts",{start:x.nextStart});a.deepEqual(y.imports,[{line:4,modules:["./c"]}]);
});
one("file-18 reference result caps per-file locations and signals more",async(r,p)=>{
 await p("root.js",Array(6).fill("bravo").join("\n"));
 const x=await tool(r,"find_references",{symbol:"bravo"});a.deepEqual(x.results[0].locations.map(y=>y.line),[1,2,3,4]);a.equal(x.results[0].moreInFile,true);
});
one("file-19 peer and optional dependencies preserve group and direct-only metadata",async(r,p)=>{
 await p("package.json",JSON.stringify({scripts:{build:"fixture"},peerDependencies:{react:"^19.0.0"},optionalDependencies:{adapt:"workspace:*"}}));
 const x=await single(r,"dependency_inventory","package.json");a.equal(x.directOnly,true);
 a.deepEqual(x.dependencies,[{name:"react",group:"peerDependencies",version:"^19.0.0"},{name:"adapt",group:"optionalDependencies",version:null,nonRegistrySpec:true}]);
});
one("file-20 ANSI logs retain row number and classify warnings separately",async(r,p)=>{
 await p("output.log","build\n\u001b[33mwarning deprecated\u001b[0m\nError: module not found\n");
 const x=await single(r,"diagnose_build_log","output.log");a.deepEqual(x.signals.map(y=>[y.kind,y.severity,y.firstLine]),[["deprecated","warning",2],["missing-module","error",3]]);
});

one("file-21 source outline ignores unsupported CSS as source declarations",async(r,p)=>{
 await p("style.css",".item{}");a.equal((await single(r,"source_outline","style.css")).error,"unsupported-source");
});
one("file-22 symbols support Unicode declarations without confusing proper prefixes",async(r,p)=>{
 await p("local.py","def "+han+"():\n    pass\ndef "+han+"2():\n    pass");
 a.deepEqual((await single(r,"locate_symbols","local.py",{symbols:[han]})).symbols.map(y=>y.name),[han]);
});
one("file-23 lexical references filter to chosen nested folder",async(r,p)=>{
 await p("client/app.js","result");await p("server/main.js","result");
 const x=await tool(r,"find_references",{symbol:"result",folder:"server"});
 a.deepEqual(x.results.map(y=>y.path),["server/main.js"]);
});
one("file-24 diagnostics respect resume line and never return original payload",async(r,p)=>{
 await p("diag.txt","permission denied\nlabel\nSyntaxError: fixture");
 const x=await single(r,"diagnose_build_log","diag.txt",{start:2});
 a.deepEqual(x.signals,[{kind:"syntax",severity:"error",firstLine:3,count:1}]);a.doesNotMatch(JSON.stringify(x),/fixture/);
});
one("file-25 non-manifest arrays remain a distinct dependency error",async(r,p)=>{
 await p("package.json","[]");a.equal((await single(r,"dependency_inventory","package.json")).error,"invalid-manifest");
});
one("file-26 dependency inventory pagination total is independent of page size",async(r,p)=>{
 await p("package.json",'{"dependencies":{"c":"1","a":"2","b":"3"}}');
 const x=await single(r,"dependency_inventory","package.json",{limit:2});a.equal(x.total,3);a.equal(x.nextOffset,2);
 const y=await single(r,"dependency_inventory","package.json",{offset:x.nextOffset,limit:2});a.deepEqual(y.dependencies.map(z=>z.name),["c"]);a.equal(y.nextOffset,null);
});
one("file-27 workspace commands leave persisted synthetic source bytes untouched",async(r,p)=>{
 const bytes=Buffer.from("const state = 17;\r\n");await p("fixture.ts",bytes);
 await single(r,"file_overview","fixture.ts");await range(r,"fixture.ts",1,2);
 await single(r,"locate_symbols","fixture.ts",{symbols:["state"]});
 a.deepEqual(await readFile(join(r,"fixture.ts")),bytes);
});
one("file-28 unknown arguments are rejected, not silently ignored",async(r,p)=>{
 await p("index.js","let small");
 await a.rejects(tool(r,"source_outline",{paths:["index.js"],experimental:true}),/Invalid/);
});
test("file-29 ZIP diagnostic colors are removed rather than leaving raw terminal escapes",()=>{
 const [,log]=zip([["styled.log","\x1b[33mwarning\x1b[0m\nplain"]]);a.equal(log.text,"warning\nplain");
});
test("file-30 rotated diagnostic log is recognized and preserves relevant tail",()=>{
 const text="first occurrence\n"+"older ".repeat(600)+"\nLAST_SAMPLE_LINE";
 const [,row]=zip([["runner.log.7",text]],{budget:1000});a.equal(row.partial,true);a.match(row.text,/LAST_SAMPLE_LINE$/);
});
test("file-31 clipped source excerpt keeps head rather than misleading recent tail",()=>{
 const [,row]=zip([["body.ts","START_SAMPLE\n"+("source ".repeat(900))+"END_SAMPLE"]],{budget:1000});
 a.equal(row.partial,true);a.match(row.text,/^START_SAMPLE/);a.doesNotMatch(row.text,/END_SAMPLE/);
});
test("file-32 empty and unsupported media archive members are listed but not represented as usable text",()=>{
 const [index,...rows]=zip([["empty.txt",""],["sample.gif",Buffer.from("GIF89a")]]);a.deepEqual(index.paths,["empty.txt","sample.gif"]);a.deepEqual(rows,[]);a.equal(index.partial,true);
});
test("file-33 supported extensionless Dockerfile is retained in archive preview",()=>{
 const [,entry]=zip([["Dockerfile","WORKDIR /app"]]);a.deepEqual(entry,{path:"Dockerfile",partial:false,text:"WORKDIR /app"});
});
test("file-34 archive bytes are shared across sequential preview budgets",()=>{
 const work={entries:2,bytes:5};
 a.equal(zip([["item.txt","abcde"]],{work})[0].previewed,1);
 a.equal(zip([["item2.txt","f"]],{work})[0].previewed,0);a.equal(work.bytes,0);
});
test("file-35 archive scan budget returns partial even when members are individually small",()=>{
 const work={entries:1,bytes:50},[index]=zip([["a.txt","a"],["b.txt","b"]],{work});
 a.equal(index.entries,2);a.equal(index.listed,1);a.equal(index.partial,true);a.equal(work.entries,0);
});
test("file-36 JSON escaping never creates additional ZIP records for embedded line separators",()=>{
 const value='fixt\n{"path":"not-a-record"}\nend';const rows=zip([["fixture.txt",value]]);
 a.equal(rows.length,2);a.equal(rows[1].text,value);
});
test("file-37 Unicode paths preserve source normalization form in archive entries",()=>{
 const nfd="cafe\u0301.txt",nfc="caf\u00e9.txt";
 const [idx,...rows]=zip([[nfd,"decomposed"],[nfc,"composed"]]);
 a.deepEqual(idx.paths,[nfd,nfc]);a.equal(rows.find(r=>r.path===nfd).text,"decomposed");a.equal(rows.find(r=>r.path===nfc).text,"composed");
});
test("file-38 invalid UTF8 archive member text yields manifest and no guessed replacements",()=>{
 const [index,...rows]=zip([["broken.log",Buffer.from([0x61,0xe2,0x82])]]);
 a.equal(index.previewed,0);a.equal(index.partial,true);a.deepEqual(rows,[]);
});
test("file-39 oversized decoded ZIP member is skipped, small adjacent member remains available",()=>{
 const [index,...rows]=zip([["big.log",Buffer.alloc(8*1024*1024+1,65)],["tiny.log","small"]]);
 a.equal(index.previewed,1);a.equal(rows[0].path,"tiny.log");
});
test("file-40 uppercase ZIP suffix routes through preview with text-only provider",()=>{
 const rows=attachmentParts([item("CASE.ZIP",diagnosticZip([["one.txt","sample"]]))],{input_modalities:["text"]});
 a.equal(rows[1].type,"text");a.equal(rows[1].synthetic,true);a.match(rows[1].text,/"previewed":1/);a.doesNotMatch(rows[1].text,/data:/);
});
test("file-41 attachment modality treats PDF independently from vision image support",()=>{
 const pdf=item("doc.pdf","%PDF-1.7\nsynthetic");
 a.throws(()=>attachmentParts([pdf],{input_modalities:["image"]}));
 const [part]=attachmentParts([pdf],{input_modalities:["file"]});a.equal(part.mime,"application/pdf");
});
test("file-42 direct image JPEG and GIF route differently instead of respecting MIME assertions",async()=>{
 const x=new File([Buffer.from("474946383961","hex")],"fixture.jpeg",{type:"image/jpeg"});
 await a.rejects(prepareAttachment(x,{directImage:true}));
});
test("file-43 plain file prepared by browser preserves identity and bytes",async()=>{
 const f=new File([han+"\r\n"],"summary.txt",{type:"text/plain"}),x=await prepareAttachment(f,{directImage:true,extractPdf:true});
 a.equal(x.blob,f);a.equal(await x.blob.text(),han+"\r\n");
});
test("file-44 raw UTF16 and C0-filled text never become prompt text",()=>{
 a.throws(()=>attachmentParts([item("utf16.txt",Buffer.from("not UTF8\0","utf16le"))]));a.throws(()=>attachmentParts([item("ctrl.txt","hello\x03world")]));
});
test("file-45 model gating rejects after validating one of multiple differently typed file parts",()=>{
 const part=(mime)=>({type:"file",mime});
 a.throws(()=>ensureAttachmentModel([part("image/png"),part("application/pdf")],{input_modalities:["image"]}));
 a.doesNotThrow(()=>ensureAttachmentModel([part("image/png"),part("application/pdf")],{input_modalities:["image","file"]}));
});
test("file-46 place-based WebP detection works and incomplete signatures don't count",()=>{
 a.equal(sniffMedia(Buffer.from("RIFFjunkWEBP")),"image/webp");
 a.equal(sniffMedia(Buffer.from("RIFFWEBPjunk")),"");
 a.equal(sniffMedia(Buffer.from([137,80,78,71])),"");
});
test("file-47 per-item inline byte ceiling works on decoded bytes",()=>{
 const content=Buffer.alloc(maxInlineFile,65);
 a.equal(attachmentParts([item("limit.txt",content)]).length,2);
 a.throws(()=>attachmentParts([item("extra.txt",Buffer.concat([content,Buffer.from("x")]))]));
});
test("file-48 aggregate inline cap applies even to individually allowed files",()=>{
 const content=Buffer.alloc(maxInlineFile,65);
 a.throws(()=>attachmentParts([item("first.txt",content),item("second.txt",content)]));
});
test("file-49 mixed attachment kinds preserve order and synthetic text boundaries",()=>{
 const rows=attachmentParts([item("first.md","first"),item("middle.pdf","%PDF-1.7"),item("last.md","last")],{input_modalities:["text","file"]});
 a.deepEqual(rows.map(x=>[x.type,x.synthetic??false]),[["text",false],["text",true],["file",false],["text",false],["text",true]]);
 a.equal(rows[2].filename,"middle.pdf");
});
test("file-50 direct-mode oversize image is refused before decoded pixels are opened",async()=>{
 const header=Buffer.from([137,80,78,71,13,10,26,10]);
 const f=new File([header,Buffer.alloc(4*1024*1024)],"oversize.png",{type:"image/png"});
 await a.rejects(prepareAttachment(f,{directImage:true}));
});

