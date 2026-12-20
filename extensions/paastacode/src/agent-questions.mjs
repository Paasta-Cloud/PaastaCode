const questionID=/^que_[a-zA-Z0-9]+$/;
// Only allow ordinary clarifications; the chat is not a credential entry surface.
const blockedText="این سؤال اطلاعات ورود یا دسترسی می‌خواست و مسدود شد. رمز، توکن یا کد ورود را فقط در تنظیمات اتصال یا صفحهٔ رسمی سرویس وارد کنید.";
const credential=String.raw`(?:\b(?:passwords?|passphrases?|(?:api|access|auth|bot|bearer|refresh|personal access)\s+(?:keys?|tokens?)|tokens?|credentials|client\s+secrets?|private\s+keys?|otp|2fa|mfa|(?:verification|one[ -]time|login|recovery|backup)\s+codes?)\b|(?:رمز(?:\s+(?:عبور|یک\s*بار\s*مصرف))?|گذرواژه|پسورد|توکن|کلید\s+(?:خصوصی|API|دسترسی)|کد\s+(?:تایید|تأیید|ورود|بازیابی|پیامک|احراز|یک\s*بار\s*مصرف)))`;
const ask=String.raw`(?:\b(?:enter|paste|share|send|provide|type|give|tell|input|supply|what (?:is|are)|what's)\b|وارد|ارسال|بفرست|بنویس|بده|بگو|پیست|کپی|چیه|چیست|چند\s+است)`;
const solicitation=new RegExp(ask+"[^.!?؟\\n]{0,80}"+credential+"|"+credential+"[^.!?؟\\n]{0,80}"+ask,"iu");
const justCredential=new RegExp("^\\s*"+credential+"\\s*[?؟:*]?\\s*$","iu");
const genericLabel=new RegExp("^"+credential+"$","iu");
const valueRequest=/(?:\b(?:value|digits|characters)\b|مقدار|ارقام|رقم|کاراکتر)/iu;
function asksForCredential(value){
  const text=String(value??"").slice(0,2000).normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069_]/g," ").replace(/ي/g,"ی").replace(/ك/g,"ک");
  return solicitation.test(text)||justCredential.test(text);
}
function blockedQuestion(q){
  const options=q.options.slice(0,12);
  return [q.header,q.question,...options.flatMap(o=>[o?.description,o?.label])].some(asksForCredential)||
    (genericLabel.test(String(q.header??"").trim())&&valueRequest.test(q.question));
}
export function publicAgentQuestion(value){
  if(!questionID.test(value?.id||"")||typeof value.sessionID!=="string"||!Array.isArray(value.questions)||!value.questions.length||value.questions.length>6)return null;
  const questions=value.questions.map(q=>{
    if(typeof q?.question!=="string"||!q.question.trim()||!Array.isArray(q.options))return null;
    if(blockedQuestion(q))return {text:blockedText,options:[],multiple:false,custom:false,blocked:true};
    const options=q.options.slice(0,12).flatMap(o=>typeof o?.label==="string"&&o.label.trim()&&o.label.length<=180?[{label:o.label,description:typeof o.description==="string"?o.description.slice(0,400):""}]:[]);
    return {text:q.question.slice(0,1400),options,multiple:q.multiple===true,custom:q.custom!==false};
  });
  return questions.includes(null)?null:{id:value.id,sessionID:value.sessionID,questions:questions.some(q=>q.blocked)?[{text:blockedText,options:[],multiple:false,custom:false,blocked:true}]:questions};
}
export function questionReply(request,input){
  if(input?.id!==request.id||typeof input.reject!=="boolean")throw Error("پاسخ سؤال معتبر نیست.");
  if(input.reject){if(input.answers!==undefined)throw Error("پاسخ سؤال معتبر نیست.");return {method:"POST"};}
  if(request.questions.some(q=>q.blocked))throw Error(blockedText);
  if(!Array.isArray(input.answers)||input.answers.length!==request.questions.length)throw Error("برای هر سؤال یک پاسخ بده.");
  const answers=input.answers.map((values,index)=>{
    const q=request.questions[index];
    if(!Array.isArray(values)||!values.length||values.length>(q.multiple?13:1)||values.some(v=>typeof v!=="string"||!v.trim()||v.length>1000))throw Error("تعداد یا طول پاسخ معتبر نیست.");
    const unique=[...new Set(values)];
    const arbitrary=unique.filter(v=>!q.options.some(o=>o.label===v));
    if(arbitrary.length>(q.custom?1:0))throw Error("یکی از گزینه‌های سؤال را انتخاب کن.");
    return unique;
  });
  return {method:"POST",body:{answers}};
}
export {questionID};
