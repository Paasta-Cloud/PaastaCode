// The display facade receives text; parsing always uses a dedicated worker.
export const localPdfLimits=Object.freeze({bytes:5*1024*1024,pages:40,textBytes:64*1024,deadlineMs:12_000});
const pdfMagic=[0x25,0x50,0x44,0x46,0x2d];
const publicErrors=new Set(["pdf-too-large","pdf-too-many-pages","pdf-too-much-text","pdf-no-text","pdf-protected","pdf-invalid","pdf-timeout","pdf-unavailable","pdf-busy"]);
const fail=code=>Object.assign(new Error(code),{code});
const controlChars=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;
let busy=false;

export async function extractPdfTextLocally(file,{recognizePdfRaster}={}){
 const ocr=typeof recognizePdfRaster==="function"?recognizePdfRaster:null;
 const maxOcrPages=4,maxRasterSide=1600,protectedOcrError=new Set(["pdf-ocr-denied","pdf-ocr-unavailable","pdf-ocr-busy","pdf-ocr-timeout","pdf-ocr-invalid"]);
 if(!file?.arrayBuffer||!Number.isSafeInteger(file.size)||file.size<=0)throw fail("pdf-invalid");
 if(file.size>localPdfLimits.bytes)throw fail("pdf-too-large");
 if(busy)throw fail("pdf-busy");
 busy=true;
 let timer,port,worker,task,cancelled=false;
 const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>{cancelled=true;reject(fail("pdf-timeout"));port?.terminate();},ocr?45_000:localPdfLimits.deadlineMs);
 });
 const available=()=>{
   if(cancelled)throw fail("pdf-timeout");
 };
 async function convert(){
   const data=new Uint8Array(await file.arrayBuffer());available();
   if(data.length!==file.size||!pdfMagic.every((x,i)=>data[i]===x))throw fail("pdf-invalid");
   let library;
   try{library=await import("./pdfjs/pdf.min.js");}catch{throw fail("pdf-unavailable");}
   available();
   try{
     port=new Worker(new URL("./pdfjs/pdf.worker.min.js",import.meta.url),{type:"module",name:"paasta-pdf-text"});
     worker=library.PDFWorker.create({port});
   }catch{throw fail("pdf-unavailable");}
   const startupFailure=new Promise((_,reject)=>{
     port.addEventListener("error",()=>reject(fail("pdf-unavailable")),{once:true});
     port.addEventListener("messageerror",()=>reject(fail("pdf-invalid")),{once:true});
   });
   task=library.getDocument({
     data,worker,stopAtErrors:true,isEvalSupported:false,enableScripting:false,
     disableAutoFetch:true,disableStream:true,disableRange:true,useWorkerFetch:false,useWasm:false,
     disableFontFace:true,useSystemFonts:false,isOffscreenCanvasSupported:false,
     isImageDecoderSupported:false,maxImageSize:ocr?12_000_000:1,canvasMaxAreaInBytes:48*1024*1024,verbosity:library.VerbosityLevel.ERRORS
   });
   return Promise.race([startupFailure,read(task,library.AnnotationMode.DISABLE)]);
 }
 async function read(task,annotationMode){
   const doc=await task.promise;available();
   if(await doc.getPermissions()!==null)throw fail("pdf-protected");
   if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1)throw fail("pdf-invalid");
   if(doc.numPages>localPdfLimits.pages)throw fail("pdf-too-many-pages");
   const encoder=new TextEncoder(),pages=[];
   let used=0,pagesWithText=0;
   for(let number=1;number<=doc.numPages;number++){
     available();
     const page=await doc.getPage(number),reader=page.streamTextContent().getReader();
     const chunks=[];
     while(true){
       const {done,value}=await reader.read();
       if(done)break;
       available();
       for(const item of value.items){
         if(typeof item.str!=="string")continue;
         const text=item.str.replace(controlChars,"");
         if(text||item.hasEOL){
           const part=text+(item.hasEOL?"\n":" ");
           used+=encoder.encode(part).length;
           if(used>localPdfLimits.textBytes)throw fail("pdf-too-much-text");
           chunks.push(part);
         }
       }
     }
     reader.releaseLock();
     page.cleanup();
     const text=chunks.join("").trim();
     if(!text)continue;
     pagesWithText++;
     const labelled="--- PDF page "+number+" ---\n"+text;
     used+=encoder.encode("--- PDF page "+number+" ---\n\n\n").length;
     if(used>localPdfLimits.textBytes)throw fail("pdf-too-much-text");
     pages.push(labelled);
   }
   let ocrPages=0,ocrLanguage;
   // OCR is a fallback for fully scanned PDFs. Keep mixed PDFs on the
   // existing, non-rendering text-only path.
   if(!pagesWithText&&ocr){
     for(let number=1;number<=Math.min(doc.numPages,maxOcrPages);number++){
       available();
       const text=await recognizePage(doc,number,annotationMode);
       available();
       if(!text)continue;
       const labelled="--- PDF page "+number+" (English OCR) ---\n"+text;
       used+=encoder.encode(labelled+"\n\n").length;
       if(used>localPdfLimits.textBytes)throw fail("pdf-too-much-text");
       pages.push(labelled);pagesWithText++;ocrPages++;ocrLanguage="en-US";
     }
   }
   if(!pagesWithText)throw fail("pdf-no-text");
   return {text:pages.join("\n\n"),pages:doc.numPages,pagesWithText,ocrPages,ocrLanguage};
 }
 async function recognizePage(doc,number,annotationMode){
   const page=await doc.getPage(number);available();
   const base=page.getViewport({scale:1});
   if(![base.width,base.height].every(n=>Number.isFinite(n)&&n>=8))throw fail("pdf-invalid");
   const viewport=page.getViewport({scale:Math.min(3,maxRasterSide/Math.max(base.width,base.height))});
   const width=Math.floor(viewport.width),height=Math.floor(viewport.height);
   if(width<16||height<16||width>maxRasterSide||height>maxRasterSide)throw fail("pdf-ocr-invalid");
   const canvas=globalThis.document?.createElement("canvas");
   if(!canvas)throw fail("pdf-ocr-unavailable");
   canvas.width=width;canvas.height=height;
   const context=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
   if(!context)throw fail("pdf-ocr-unavailable");
   try{
     await page.render({canvas,canvasContext:context,viewport,background:"white",annotationMode}).promise;
     available();
     const pixels=context.getImageData(0,0,width,height).data,gray=new Uint8Array(width*height);
     for(let i=0,j=0;i<gray.length;i++,j+=4)
       gray[i]=(77*pixels[j]+150*pixels[j+1]+29*pixels[j+2]+128)>>8;
     let value;
     try{value=await ocr({width,height,gray});}
     catch(error){throw fail(protectedOcrError.has(error?.code)?error.code:"pdf-ocr-unavailable");}
     if(value?.language!=="en-US"||typeof value.text!=="string"||value.text.length>16384)throw fail("pdf-ocr-invalid");
     return value.text.replace(controlChars,"").trim();
   }finally{canvas.width=0;canvas.height=0;page.cleanup();}
 }
 try{return await Promise.race([deadline,convert()]);}
 catch(error){
   if(error?.name==="PasswordException")throw fail("pdf-protected");
   throw fail(publicErrors.has(error?.code)||protectedOcrError.has(error?.code)?error.code:"pdf-invalid");
 }finally{
   clearTimeout(timer);
   // getDocument cleanup may await a dead/blocked parser. Never let it keep
   // the request or the PDF buffer alive; terminating the owned worker is final.
   if(task)void task.destroy().catch(()=>{});
   worker?.destroy();
   port?.terminate();
   busy=false;
 }
}
