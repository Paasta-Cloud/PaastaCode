import {randomUUID} from "node:crypto";
import {publicAgentQuestion,questionReply} from "./agent-questions.mjs";

const sessionPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const maxWait=120_000;
const templates={
 backendPreview:{en:["Start this project's local Python preview using its .venv interpreter and server.py:app? This runs the project's code on this computer and opens only a loopback browser tab.","Start and show once","Do not start"],fa:["پیش‌نمایش بک‌اند همین پروژه با پایتون .venv و server.py:app اجرا شود؟ کد پروژه روی همین رایانه اجرا می‌شود و فقط یک تب محلی باز می‌شود.","یک‌بار اجرا و باز کن","اجرا نکن"],choices:["start","cancel"]},
 priority:{en:["Which part should I prioritize?","Interface","Core logic","Tests"],fa:["کدام بخش را در اولویت بگذارم؟","رابط کاربری","منطق برنامه","تست‌ها"],choices:["interface","logic","tests"]},
 detail:{en:["How much detail would you like?","Brief","Detailed"],fa:["توضیحات چقدر مفصل باشد؟","خلاصه","با جزئیات"],choices:["brief","detailed"]},
 scope:{en:["How broad should this change be?","Only the reported issue","Include closely related issues"],fa:["دامنهٔ تغییر چقدر باشد؟","فقط مشکل گزارش‌شده","مشکلات نزدیک به آن هم بررسی شوند"],choices:["reported","related"]},
 strategy:{en:["What is more important for this change?","Keep compatibility","Simplify the design"],fa:["برای این تغییر کدام مهم‌تر است؟","حفظ سازگاری","ساده‌کردن طراحی"],choices:["compatibility","simplicity"]},
};
export const openCodeV2AgentQuestionTemplates=Object.freeze(Object.keys(templates));
export const isOpenCodeV2AgentQuestionID=id=>typeof id==="string"&&/^que_scope[0-9a-f]{32}$/.test(id);

export function createOpenCodeV2AgentQuestionChannel({ownsSession,now=Date.now,locale=()=>"en"}={}){
 if(typeof ownsSession!=="function")throw TypeError("Session owner check required");
 const pending=new Map();
 let closed=false;
 const owned=id=>{try{return !closed&&ownsSession(id)===true;}catch{return false;}};
 function finish(entry,result){
  if(pending.get(entry.sessionID)!==entry)return false;
  pending.delete(entry.sessionID);
  clearTimeout(entry.timer);
  entry.signal?.removeEventListener("abort",entry.abort);
  entry.resolve(result);
  return true;
 }
 function active(entry){
  if(!entry)return false;
  if(!owned(entry.sessionID)||entry.signal?.aborted){finish(entry,{code:"question-cancelled"});return false;}
  if(entry.expires<=now()){finish(entry,{code:"question-expired"});return false;}
  return true;
 }
 function ask({sessionID,template,signal,expires}={}){
  if(typeof sessionID!=="string"||!sessionPattern.test(sessionID)||!owned(sessionID)||signal?.aborted)return Promise.resolve({code:"question-unavailable"});
  if(active(pending.get(sessionID)))return Promise.resolve({code:"question-busy"});
  if(!Number.isFinite(expires)||expires<=now())return Promise.resolve({code:"question-expired"});
  if(typeof template!=="string"||!Object.hasOwn(templates,template))return Promise.resolve({code:"question-invalid"});
  const selected=templates[template];
  let language;
  try{language=locale()==="fa"?"fa":"en";}catch{return Promise.resolve({code:"question-unavailable"});}
  const [question,...labels]=selected[language];
  const options=labels.map(label=>({label}));
  const raw={id:"que_scope"+randomUUID().replaceAll("-",""),sessionID,questions:[{question,options,multiple:false,custom:false}]};
  const sanitized=publicAgentQuestion(raw);
  if(!sanitized||sanitized.questions.some(q=>q.blocked))return Promise.resolve({code:"question-invalid"});
  const deadline=Math.min(expires,now()+maxWait);
  return new Promise(resolve=>{
   const entry={sessionID,raw,sanitized,choices:selected.choices,labels,expires:deadline,signal,resolve};
   entry.abort=()=>finish(entry,{code:"question-cancelled"});
   pending.set(sessionID,entry);
   entry.timer=setTimeout(()=>finish(entry,{code:"question-expired"}),Math.max(1,deadline-now()));
   entry.timer.unref?.();
   signal?.addEventListener("abort",entry.abort,{once:true});
   if(signal?.aborted)entry.abort();
  });
 }
 function list(){
  return [...pending.values()].filter(active).map(entry=>structuredClone(entry.raw));
 }
 function reply(input){
  if(typeof input?.sessionID!=="string")return false;
  const entry=pending.get(input.sessionID);
  if(!active(entry)||input.id!==entry.raw.id)return false;
  let validated;
  try{validated=questionReply(entry.sanitized,input);}catch{return false;}
  if(input.reject)return finish(entry,{code:"question-rejected"});
  const choice=entry.choices[entry.labels.indexOf(validated.body.answers[0][0])];
  if(!choice)return false;
  return finish(entry,{code:"question-answered",choice});
 }
 function cancel(sessionID){
  const entry=pending.get(sessionID);
  return entry?finish(entry,{code:"question-cancelled"}):false;
 }
 function close(){
  closed=true;
  for(const entry of pending.values())finish(entry,{code:"question-cancelled"});
 }
 return {ask,list,reply,cancel,close};
}
