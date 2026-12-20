export const mib=1024*1024;
export const maxInlineFile=4*mib,maxInlineTotal=6*mib,maxZipFile=64*mib,maxAttachmentTotal=64*mib,maxImageSource=96*mib;
export const maxPromptBody=Math.ceil(maxAttachmentTotal/3)*4+512*1024;
export const maxDirectPdfBytes=mib,maxDirectImageBytes=4*mib;
export const directImageMedia=Object.freeze(["image/png","image/jpeg","image/webp"]);
export const zipName=name=>/\.zip$/i.test(name);
export function sniffMedia(data){
  const at=(index,...bytes)=>bytes.every((byte,i)=>data[index+i]===byte);
  if(at(0,137,80,78,71,13,10,26,10))return "image/png";
  if(at(0,255,216,255))return "image/jpeg";
  if(at(0,71,73,70,56,55,97)||at(0,71,73,70,56,57,97))return "image/gif";
  if(at(0,82,73,70,70)&&at(8,87,69,66,80))return "image/webp";
  if(at(0,37,80,68,70,45))return "application/pdf";
  return "";
}
