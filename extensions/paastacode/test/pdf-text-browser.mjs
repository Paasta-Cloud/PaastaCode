import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {recognizePdfRasterWindows} from "../src/pdf-ocr-windows.mjs";

function makePdf(content,pageCount=1,extras=""){
 const objects=[
  "<< /Type /Catalog /Pages 2 0 R "+extras+" >>",
  "<< /Type /Pages /Count "+pageCount+" /Kids ["+Array.from({length:pageCount},(_,i)=>(i+5)+" 0 R").join(" ")+"] >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  "<< /Length "+Buffer.byteLength(content)+" >>\nstream\n"+content+"\nendstream",
  ...Array.from({length:pageCount},()=>"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>")
 ];
 let pdf="%PDF-1.4\n";
 const offsets=[];
 for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";}
 const xref=Buffer.byteLength(pdf);
 pdf+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
 for(const o of offsets)pdf+=String(o).padStart(10,"0")+" 00000 n \n";
 return Buffer.from(pdf+"trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
}
function scannedPdf(jpeg,w,h){
 const image=Buffer.concat([Buffer.from("<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width "+w+" /Height "+h+" /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n"),jpeg,Buffer.from("\nendstream")]);
 const paint="q "+w+" 0 0 "+h+" 0 0 cm /Scan Do Q";
 const objects=[
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>",
  image,
  "<< /Length "+paint.length+" >>\nstream\n"+paint+"\nendstream",
 ];
 const chunks=[Buffer.from("%PDF-1.4\n")],offsets=[];
 let length=chunks[0].length;
 for(const [i,obj] of objects.entries()){
  offsets.push(length);
  const bytes=Buffer.concat([Buffer.from((i+1)+" 0 obj\n"),Buffer.from(obj),Buffer.from("\nendobj\n")]);
  chunks.push(bytes);length+=bytes.length;
 }
 let footer="xref\n0 6\n0000000000 65535 f \n";
 for(const o of offsets)footer+=String(o).padStart(10,"0")+" 00000 n \n";
 footer+="trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+length+"\n%%EOF\n";
 return Buffer.concat([...chunks,Buffer.from(footer)]);
}
const exact=new Set(["/prepare-attachment.js","/attachment-policy.js","/pdf-text.js","/pdfjs/pdf.min.js","/pdfjs/pdf.worker.min.js"]);
const workerCsp="default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'; object-src 'none'";
const server=createServer(async(req,res)=>{
 if(req.url==="/"){
  res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'");
  res.end('<!doctype html><html lang="en"><title>TEST</title><body>TEST</body>');
  return;
 }
 if(!exact.has(req.url)){res.writeHead(404);res.end();return;}
 if(req.url.endsWith("/pdf.worker.min.js"))res.setHeader("Content-Security-Policy",workerCsp);
 res.setHeader("Content-Type","text/javascript");
 res.end(await readFile(new URL("../web"+req.url,import.meta.url)));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try{
 browser=await chromium.launch({channel:process.env.PAASTACODE_TEST_BROWSER||"msedge",headless:true});
 const page=await browser.newPage();
 const requests=[],workers=[];
 page.on("worker",worker=>workers.push(new URL(worker.url()).pathname));
 page.on("request",request=>requests.push([request.method(),new URL(request.url()).pathname]));
 await page.goto("http://127.0.0.1:"+server.address().port);
 const convert=(buf,extractPdf=true)=>page.evaluate(async({bytes,extractPdf})=>{
   const {prepareAttachment}=await import("/prepare-attachment.js");
   try{
     const r=await prepareAttachment(new File([Uint8Array.from(bytes)],"fixture.pdf",{type:"application/pdf"}),{extractPdf});
     return {mime:r.blob.type,title:r.uploadName??null,converted:r.extractedPdf??false,pages:r.pdfPages??null,hasText:r.pdfPagesWithText??null,text:await r.blob.text()};
   }catch(error){return {code:error.code,message:error.message};}
 },{bytes:Array.from(buf),extractPdf});
 const text=makePdf("BT /F1 16 Tf 72 720 Td (Paasta local PDF verification) Tj ET");
 const result=await convert(text);
 assert.equal(result.converted,true,JSON.stringify(result));
 assert.equal(result.mime,"text/plain;charset=utf-8");
 assert.equal(result.title,"fixture.pdf.txt");
 assert.equal(result.pages,1);
 assert.equal(result.hasText,1);
 assert.match(result.text,/PDF page 1[^]*Paasta local PDF verification/);
 assert.doesNotMatch(result.text,/%PDF|endobj/);
 assert.equal((await convert(text,false)).converted,false);
 assert.equal((await convert(Buffer.from("not a PDF"))).code,"pdf-invalid");
 assert.equal((await convert(makePdf("0 0 m 100 100 l S"))).code,"pdf-no-text");
 assert.equal((await convert(makePdf("BT /F1 16 Tf 72 720 Td (limited) Tj ET",41))).code,"pdf-too-many-pages");
 // A JavaScript document-action dictionary is inert: no additional URL,
 // function calls, window opening or network traffic when reading page text.
 assert.equal((await convert(makePdf("BT /F1 16 Tf 72 720 Td (text before action) Tj ET",1,"/OpenAction << /S /URI /URI (https://invalid.example/not-allowed) >>"))).converted,true);
 if(process.env.PAASTACODE_WIN_OCR_TEST==="1"){
  let calls=0;
  await page.exposeFunction("recognizeSyntheticGray",async({width,height,gray})=>{
    calls++;
    assert.ok(width<=1600&&height<=1600);
    return await recognizePdfRasterWindows({width,height,gray:new Uint8Array(gray)});
  });
  const canvasFixture=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=960;canvas.height=380;
    const c=canvas.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,960,380);
    c.fillStyle="#000";c.font="bold 80px Arial";c.fillText("PAASTA OCR TEST",50,200);
    return canvas.toDataURL("image/jpeg",.95).split(",")[1];
  });
  const scan=scannedPdf(Buffer.from(canvasFixture,"base64"),960,380);
  assert.equal((await convert(scan)).code,"pdf-no-text");
  const denied=await page.evaluate(async bytes=>{
    const {prepareAttachment}=await import("/prepare-attachment.js");
    try{
       await prepareAttachment(new File([Uint8Array.from(bytes)],"fixture-scan.pdf",{type:"application/pdf"}),{
         extractPdf:true,recognizePdfRaster:()=>{throw Object.assign(new Error("cancel"),{code:"pdf-ocr-denied"});}
       });
       return "unexpected attachment";
    }catch(error){return error.code;}
  },Array.from(scan));
  assert.equal(denied,"pdf-ocr-denied");assert.equal(calls,0);
  const scanned=await page.evaluate(async bytes=>{
    const {prepareAttachment}=await import("/prepare-attachment.js");
    const result=await prepareAttachment(new File([Uint8Array.from(bytes)],"fixture-scan.pdf",{type:"application/pdf"}),{
      extractPdf:true,recognizePdfRaster:({width,height,gray})=>recognizeSyntheticGray({width,height,gray:Array.from(gray)})
    });
    return {text:await result.blob.text(),language:result.pdfOcrLanguage,count:result.pdfOcrPages,name:result.uploadName};
  },Array.from(scan));
  assert.equal(calls,1);
  assert.equal(scanned.language,"en-US");assert.equal(scanned.count,1);assert.equal(scanned.name,"fixture-scan.pdf.txt");
  assert.match(scanned.text,/PAASTA OCR TEST/i);
  console.log("Windows English OCR recovered known text from a real image-only PDF.");
 }
 assert.ok(workers.includes("/pdfjs/pdf.worker.min.js"));
 assert.ok(requests.every(([m,p])=>m==="GET"&&(p==="/"||exact.has(p))));
 console.log("PDF local browser test passed: real extraction, opaque action, fallbacks and no upload/network.");
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
