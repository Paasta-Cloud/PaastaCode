// Tested against the official Paasta Chat route with a random marker in a
// synthetic one-page PDF. A generic catalogue "file" flag is not sufficient.
export const directPdfModel="z-ai/glm-5.3-flash";
import {maxDirectPdfBytes} from "../web/attachment-policy.js";
export function directPdfModels(origin,context){
  if(origin!=="https://console.paasta.cloud"||context?.coding?.mode!=="subscription")return [];
  const model=context.models?.find(row=>row.id===directPdfModel);
  return model?.input_modalities_source==="paasta-subscription"&&model.input_modalities?.includes("file")?[directPdfModel]:[];
}
export function validateDirectPdfPart(part){
  const filename=part?.filename,url=part?.url,head="data:application/pdf;base64,";
  const bad=()=>Object.assign(new Error("فقط یک فایل PDF معتبر تا ۱ مگابایت برای ارسال مستقیم انتخاب کن."),{status:400,code:"invalid_direct_pdf"});
  if(part?.mime!=="application/pdf"||typeof filename!=="string"||filename.length>160||!/\.pdf$/i.test(filename)||
    /[<>:"\\/|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(filename)||
    typeof url!=="string"||!url.startsWith(head)||url.length>head.length+Math.ceil(maxDirectPdfBytes/3)*4)throw bad();
  const base64=url.slice(head.length),bytes=Buffer.from(base64,"base64");
  if(bytes.length<30||bytes.length>maxDirectPdfBytes||bytes.toString("base64")!==base64||bytes.subarray(0,5).toString("ascii")!=="%PDF-")throw bad();
  return Object.freeze({filename,url,mime:"application/pdf"});
}
