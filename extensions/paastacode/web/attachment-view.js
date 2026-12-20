import {icon,labelDialog} from "./components.js";

const el=(tag,cls,value)=>{const node=document.createElement(tag);node.className=cls;if(value!=null)node.textContent=value;return node;};
const formats=new Set(["image/png","image/jpeg","image/gif","image/webp"]);
const inline=/^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
export function inlineImageURL(value){
  if(typeof value!=="string"||value.length>6*1024*1024)return null;
  const match=inline.exec(value);
  if(!match)return null;
  try{
    const bytes=typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(match[2]):Uint8Array.from(atob(match[2]),ch=>ch.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes],{type:match[1]}));
  }catch{return null;}
}
export const draftImageURL=file=>formats.has(file.media)?inlineImageURL("data:"+file.media+";base64,"+file.data):null;

function showImage(name,value){
  const url=inlineImageURL(value);if(!url)return;
  const dialog=el("dialog","pc-attachment-lightbox"),header=el("header","pc-attachment-lightbox-header"),title=el("h2","",name),close=el("button","icon-button");
  close.type="button";close.setAttribute("aria-label","بستن تصویر");close.append(icon("close"));close.onclick=()=>dialog.close();
  header.append(title,close);
  const image=el("img","");image.src=url;image.alt=name;image.decoding="async";
  const failed=el("p","","پیش‌نمایش این تصویر در دسترس نیست.");failed.hidden=true;
  image.onerror=()=>{image.hidden=true;failed.hidden=false;};
  dialog.append(header,image,failed);document.body.append(dialog);labelDialog(dialog);
  dialog.addEventListener("close",()=>{URL.revokeObjectURL(url);dialog.remove();},{once:true});dialog.showModal();
}
function showPdfText(name,data){
  if(typeof data!=="string"||data.length>90_000)return;
  let text;try{text=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));}catch{return;}
  const en=document.documentElement.lang==="en",dialog=el("dialog","chat-surface"),heading=el("h2","",name);
  const note=el("p","",en?"Only this text will be sent. OCR can make mistakes.":"فقط همین متن ارسال می‌شود. تشخیص متن ممکن است اشتباه داشته باشد.");
  const output=el("pre","",text);output.dir="auto";output.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;max-height:55vh;overflow:auto";
  const close=el("button","button",en?"Close":"بستن");close.type="button";close.onclick=()=>dialog.close();
  dialog.append(heading,note,output,close);document.body.append(dialog);labelDialog(dialog);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
}
const formatSize=n=>Intl.NumberFormat("fa-IR-u-nu-latn",{maximumFractionDigits:1}).format(n>=1024*1024?n/(1024*1024):n/1024)+(n>=1024*1024?" مگابایت":" کیلوبایت");

export function attachmentCard({name,size,thumb,remove,locked=false,preview,optimized=false,extractedPdf=false,pdfPages,pdfPagesWithText,pdfOcrPages,pdfOcrLanguage,data,directPdf=false}){
  const item=el("div","attachment"),imageKind=!!thumb,zip=/\.zip$/i.test(name),pdf=/\.pdf$/i.test(name);
  if(directPdf)item.title=document.documentElement.lang==="en"?"The original PDF is sent to Paasta when you press Send.":"با زدن ارسال، فایل اصلی PDF برای پاستا فرستاده می‌شود.";
  else if(extractedPdf)item.title="فقط متن استخراج‌شده ارسال می‌شود. فایل PDF اصلی روی دستگاه می‌ماند.";
  else if(optimized)item.title="برای ارسال بهینه شده؛ فایل اصلی تغییر نکرده.";
  const canReadPdf=extractedPdf&&typeof data==="string";
  const badge=el(preview||canReadPdf?"button":"span","pc-attachment-badge"),glyph=icon(imageKind?"media":zip?"folder":"attach");
  if(preview){badge.type="button";badge.setAttribute("aria-label","دیدن تصویر "+name);badge.onclick=()=>showImage(name,preview);}
  if(canReadPdf){badge.type="button";badge.setAttribute("aria-label",(document.documentElement.lang==="en"?"Preview extracted text: ":"پیش‌نمایش متن استخراج‌شده: ")+name);badge.onclick=()=>showPdfText(name,data);}
  if(imageKind){
    const img=el("img","file-thumb");img.alt="";img.decoding="async";img.src=thumb;
    img.onerror=()=>{img.remove();badge.append(glyph);};
    badge.append(img);
  }else badge.append(glyph);
  const detail=el("div","pc-attachment-meta"),filename=el("bdi","pc-attachment-name",name);
  filename.dir="auto";filename.title=name;
  const kind=directPdf?(document.documentElement.lang==="en"?"Direct PDF":"PDF مستقیم"):imageKind?"تصویر":zip?"آرشیو ZIP":pdf?extractedPdf?(document.documentElement.lang==="en"?"PDF text":"متن PDF")+(Number.isSafeInteger(pdfPagesWithText)&&Number.isSafeInteger(pdfPages)?" · "+pdfPagesWithText+"/"+pdfPages:"")+(pdfOcrPages>0?" · OCR "+(pdfOcrLanguage==="en-US"?"EN":""):""):"PDF":"فایل";
  detail.append(filename,el("small","pc-attachment-kind",kind+(Number.isFinite(size)?" · "+formatSize(size):"")));
  item.append(badge,detail);
  if(remove){
    const button=el("button","pc-attachment-remove");button.type="button";button.disabled=locked;button.setAttribute("aria-label","حذف پیوست "+name);button.append(icon("close"));button.onclick=remove;item.append(button);
  }
  return item;
}

export function previewParts(message){
  const files=[],other=[];
  for(const [index,part] of message.parts.entries()){
    if(message.info.role!=="user"){other.push(part);continue;}
    if(part.type==="file"){files.push({name:part.filename||"فایل پیوست",value:part.url});continue;}
    const match=part.type==="text"&&!part.synthetic&&/^پیوست(?: ZIP)?: ([^\r\n]{1,200})$/.exec(part.text||"");
    const next=message.parts[index+1];
    if(match&&next?.type==="text"&&next.synthetic&&next.text?.split("\n",1)[0].endsWith(": "+match[1])){
      files.push({name:match[1]});continue;
    }
    other.push(part);
  }
  return {files,other};
}
