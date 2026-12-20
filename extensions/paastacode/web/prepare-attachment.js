import {mib,maxImageSource,sniffMedia,maxDirectImageBytes,directImageMedia} from "./attachment-policy.js";
import {extractPdfTextLocally,localPdfLimits} from "./pdf-text.js";

const pdfMessage={
 "pdf-too-large":["حجم PDF برای استخراج محلی باید حداکثر ۵ مگابایت باشد.","Use a PDF of at most 5 MB."],
 "pdf-too-many-pages":["PDF بیش از ۴۰ صفحه دارد. صفحه‌های لازم را جدا کنید.","Use at most 40 PDF pages."],
 "pdf-too-much-text":["متن PDF از ظرفیت یک پیوست بیشتر است. بخش لازم را جدا کنید.","The PDF contains too much text for one attachment. Extract only the relevant pages."],
 "pdf-no-text":["متن قابل استخراج پیدا نشد. اگر PDF اسکن است، ابتدا آن را به متن تبدیل کنید.","No extractable text was found. Scanned PDFs need OCR first."],
 "pdf-protected":["متن PDF رمزدار یا دارای محدودیت استخراج خوانده نشد.","Protected or encrypted PDFs cannot be extracted."],
 "pdf-invalid":["فایل PDF معتبر نیست یا متن آن قابل استخراج نیست.","The PDF is invalid or its text could not be extracted."],
 "pdf-timeout":["استخراج متن PDF طول کشید. بخش کوچک‌تری را امتحان کنید.","PDF extraction timed out. Try fewer pages."],
 "pdf-unavailable":["استخراج محلی PDF در این اجرا در دسترس نیست؛ فایل ارسال نشد.","Local PDF extraction is not available; the file was not sent."],
 "pdf-ocr-denied":["خواندن تصویر PDF لغو شد؛ چیزی پیوست نشد.","PDF OCR was canceled; nothing was attached."],
 "pdf-ocr-unavailable":["خواندن تصویر PDF با OCR انگلیسی ویندوز روی این سیستم در دسترس نیست.","English Windows OCR is unavailable on this device."],
 "pdf-ocr-invalid":["تصویر صفحهٔ PDF برای OCR قابل استفاده نیست.","The scanned page could not be read for OCR."],
 "pdf-ocr-timeout":["خواندن تصویر PDF بیش از حد طول کشید.","Scanned PDF OCR timed out."],
 "pdf-ocr-busy":["یک کار OCR دیگر در حال انجام است.","Another OCR operation is in progress."],
 "pdf-busy":["یک PDF در حال خواندن است. پس از پایان دوباره امتحان کنید.","Another PDF is being read. Try again when it finishes."]
};
const localPdfError=code=>Object.assign(new Error((pdfMessage[code]||pdfMessage["pdf-invalid"])[globalThis.document?.documentElement?.lang==="en"?1:0]),{code});


const rasterName=/\.(?:png|jpe?g|jfif|gif|webp|avif|bmp|heic|heif|tiff?)$/i;
export async function prepareAttachment(file,{extractPdf=false,recognizePdfRaster,directImage=false}={}){
  const actual=sniffMedia(new Uint8Array(await file.slice(0,16).arrayBuffer()));
  if(extractPdf&&(actual==="application/pdf"||/\.pdf$/i.test(file.name))){
    if(actual!=="application/pdf")throw localPdfError("pdf-invalid");
    if(file.size>localPdfLimits.bytes)throw localPdfError("pdf-too-large");
    let extracted;
    try{extracted=await extractPdfTextLocally(file,{recognizePdfRaster});}catch(error){throw localPdfError(error?.code);}
    const uploadName=file.name.replace(/\.pdf$/i,"").slice(0,140)+".pdf.txt";
    return {blob:new Blob([extracted.text],{type:"text/plain;charset=utf-8"}),uploadName,extractedPdf:true,pdfPages:extracted.pages,pdfPagesWithText:extracted.pagesWithText,pdfOcrPages:extracted.ocrPages,pdfOcrLanguage:extracted.ocrLanguage};
  }
  if(directImage&&(actual.startsWith("image/")||file.type.startsWith("image/")||rasterName.test(file.name))){
    const en=globalThis.document?.documentElement?.lang==="en";
    if(!directImageMedia.includes(actual)||file.size>maxDirectImageBytes)throw new Error(en?"Use a PNG, JPEG, or WebP of at most 4 MB for direct image sending.":"برای ارسال مستقیم، تصویر PNG، JPEG یا WebP تا 4 مگابایت انتخاب کنید.");
    let bitmap;
    try{bitmap=await createImageBitmap(file);}catch{throw new Error(en?"This image could not be decoded.":"تصویر خوانده نشد.");}
    bitmap.close();
    return {blob:file,media:actual,directImage:true};
  }
  if(actual==="application/pdf"||!actual&&!file.type.startsWith("image/")&&!rasterName.test(file.name))return {blob:file};
  if(file.size>maxImageSource)throw Error("تصویر بزرگ‌تر از 96 مگابایت است.");
  // Decode local pixels only. Retain the original for ordinary images, including small GIFs.
  let bitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw Error("تصویر "+file.name+" قابل خواندن نیست؛ JPG، PNG یا WebP سالم انتخاب کن.");}
  try{
    if(actual&&file.size<=1.5*mib&&Math.max(bitmap.width,bitmap.height)<=2800)return {blob:file,media:actual};
    const canvas=document.createElement("canvas");
    let scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
    for(let i=0;i<5;i++){
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",i?0.79:0.87));
      if(blob?.size&&blob.size<=1.5*mib){
        const ext=blob.type==="image/webp"?"webp":"png";
        const base=file.name.replace(/\.[^.]+$/,"");
        return {blob,media:blob.type,uploadName:base+"."+ext,optimized:true};
      }
      scale*=0.75;
    }
    throw Error("تصویر برای ارسال آماده نشد؛ اندازهٔ کوچک‌تری امتحان کن.");
  }finally{bitmap.close();}
}
