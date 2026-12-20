import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {extractPdfTextLocally,localPdfLimits} from "../web/pdf-text.js";
import {prepareAttachment} from "../web/prepare-attachment.js";
import {recognizePdfRasterWindows} from "../src/pdf-ocr-windows.mjs";

test("vendored PDF.js matches the reviewed official package bytes",async()=>{
 const expected={
  "pdf.min.js":"3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440",
  "pdf.worker.min.js":"1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa",
  "LICENSE":"0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594"
 };
 for(const [name,sha] of Object.entries(expected)){
   const asset=await readFile(new URL("../web/pdfjs/"+name,import.meta.url));
   assert.equal(createHash("sha256").update(asset).digest("hex"),sha,name);
 }
});

test("Windows OCR rejects oversized, mismatched and non-grayscale payloads before spawning",async()=>{
 await assert.rejects(recognizePdfRasterWindows({width:1601,height:16,gray:new Uint8Array(1601*16)}),{code:"pdf-ocr-invalid"});
 await assert.rejects(recognizePdfRasterWindows({width:32,height:32,gray:new Uint8Array(32*32*4)}),{code:"pdf-ocr-invalid"});
 await assert.rejects(recognizePdfRasterWindows({width:32,height:32,gray:[0]}),{code:"pdf-ocr-invalid"});
});

test("validate size and signature before any worker or original-upload fallback",async()=>{
 let read=false;
 await assert.rejects(extractPdfTextLocally({size:localPdfLimits.bytes+1,arrayBuffer:async()=>{read=true;throw Error("unexpected");}}),{code:"pdf-too-large"});
 assert.equal(read,false);
 const fake=new File(["not a PDF"],"fixture.pdf",{type:"application/pdf"});
 await assert.rejects(prepareAttachment(fake,{extractPdf:true}),{code:"pdf-invalid"});
 const realHeader=new File(["%PDF-1.7"],"fixture.pdf",{type:"application/pdf"});
 // Missing/unsupported Worker is never replaced with an upload of the PDF.
 await assert.rejects(prepareAttachment(realHeader,{extractPdf:true}),{code:"pdf-unavailable"});
 assert.equal((await prepareAttachment(realHeader)).blob,realHeader);
 const note=new File(["ordinary text"],"note.txt",{type:"text/plain"});
 assert.equal((await prepareAttachment(note,{extractPdf:true})).blob,note);
});
