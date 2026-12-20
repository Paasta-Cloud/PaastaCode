import {diagnosticZip} from "./attachment-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {attachmentParts} from "../src/prompt-attachments.mjs";
const file=(name,value)=>({name,data:Buffer.from(value).toString("base64")});
test("attachments deliver UTF-8 source and preserve model modality boundaries",()=>{
  const parts=attachmentParts([file("ورود.ts","export const title = 'سلام';")]);assert.equal(parts.length,2);assert(parts[1].synthetic);assert(parts[1].text.includes("export const"));
  const png=file("design.png",Buffer.from("89504e470d0a1a0a000000000000","hex"));assert.throws(()=>attachmentParts([png],{input_modalities:["text"]}),/مدل/);const image=attachmentParts([png],{input_modalities:["image"]})[0];assert.equal(image.mime,"image/png");assert(image.url.startsWith("data:image/png;base64,"));
  assert.throws(()=>attachmentParts([file("guide.pdf","%PDF-1.4")],{input_modalities:["image"]}),/PDF/);
});
test("attachments reject traversal, remote data, binary bytes and excess budgets before engine calls",()=>{
  for(const input of [[file("../secret","data")],[{name:"file",data:"https://example.test"}],[file("archive.zip",Buffer.from([0,1,2]))],[file("large",Buffer.alloc(4*1024*1024+1))],[file("a",Buffer.alloc(4*1024*1024,65)),file("b",Buffer.alloc(3*1024*1024,65))]])assert.throws(()=>attachmentParts(input));
  assert.deepEqual(attachmentParts(),[]);
  assert(attachmentParts([file("large.txt",Buffer.alloc(4*1024*1024,65))])[1].text.length>4*1024*1024);
});

test("ZIP diagnostics preview nested text and the end of long logs without sending the archive or hidden credentials",()=>{
  const zip=diagnosticZip([
    ["report/notes.txt","sample report"],
    ["logs/runtime.log","start of capture\n"+"event recorded\n".repeat(9000)+"END_DIAGNOSTIC_SENTINEL"],
    ["logs/windows.txt",Buffer.concat([Buffer.from([255,254]),Buffer.from("Windows log sample","utf16le")])],
    ["report/.env","ignored fixture marker"],
  ]);
  const [label,part]=attachmentParts([file("diagnostics.zip",zip)],{input_modalities:["text"]});
  assert.equal(label.type,"text");assert.equal(part.type,"text");assert(part.synthetic);
  assert.match(part.text,/logs\/runtime\.log/);
  assert.match(part.text,/END_DIAGNOSTIC_SENTINEL/);
  assert.match(part.text,/Windows log sample/);
  assert.doesNotMatch(part.text,/ignored fixture marker|report\/\.env/);
  assert(part.text.length<32000);
});

test("twelve ZIPs and nine text attachments share one message without a count cutoff",()=>{
  const files=Array.from({length:12},(_,i)=>file("report-"+i+".zip",diagnosticZip([["capture.log","capture-"+i+"-ok"]])));
  files.push(...Array.from({length:9},(_,i)=>file("note-"+i+".txt","context")));
  const parts=attachmentParts(files,{context_length:32000});
  for(let i=0;i<12;i++){
    assert(parts.some(part=>part.text==="پیوست ZIP: report-"+i+".zip"));
    assert(parts.some(part=>part.synthetic&&part.text.includes("capture-"+i+"-ok")));
  }
  assert.equal(parts.length,42);
});
