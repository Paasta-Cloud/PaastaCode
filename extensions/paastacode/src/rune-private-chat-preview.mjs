// Trusted private host only: no HTTP, provider keys, model routing, wallet calls or tools.
import {createHash,timingSafeEqual} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {createRuneSubscriptionChat,parseRuneSubscriptionPrompt} from "./rune-subscription-chat.mjs";
const sid=/^ses_[A-Za-z0-9]{1,120}$/u, mid=/^msg_[A-Za-z0-9_-]{1,120}$/u;
const model=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/u;
const dig=/^[0-9a-f]{64}$/u;
const bad=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|\b(?:paasta(?:_ai)?_|sk-(?:proj-)?|github_pat_|gh[pousr]_)[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----|\bBearer\s+\S{16,}/iu;
const output=(status,_tag)=>({status,body:{_tag}});
const match=(pattern,v)=>typeof v==="string"&&pattern.test(v);
const time=n=>Number.isSafeInteger(n)&&n>=0;
const keyOf=v=>v.sessionID+":"+v.messageID;
export const runeClickDigest=text=>createHash("sha256").update(text,"utf8").digest("hex");

export function createRuneNativeClickGate({approved=false,clock=()=>performance.now()}={}){
 if(approved!==true||typeof clock!=="function")throw TypeError("Dedicated native control channel required.");
 let pending=null,closed=false;
 function grant({sessionID,messageID,modelID,textDigest}={}){
  if(closed||!match(sid,sessionID)||!match(mid,messageID)||!match(model,modelID)||!match(dig,textDigest))return false;
  const now=clock();
  if(pending&&pending.until>now)return false;
  pending={sessionID,messageID,modelID,textDigest,until:now+8000};
  return true;
 }
 function consume(prompt){
  const one=pending;
  if(closed||!one||one.until<=clock()){pending=null;return false;}
  if(!prompt||keyOf(prompt)!==keyOf(one)||prompt.modelID!==one.modelID)return false;
  pending=null;
  return timingSafeEqual(Buffer.from(one.textDigest,"hex"),Buffer.from(runeClickDigest(prompt.text),"hex"));
 }
 function close(){closed=true;pending=null;}
 return Object.freeze({grant,consume,close});
}

function observedRows(rows,sessionID){
 if(!Array.isArray(rows)||rows.length>48)return null;
 const ids=new Set();
 for(const x of rows){
  if(x?.info?.sessionID!==sessionID||!match(mid,x.info.id)||ids.has(x.info.id)||!time(x.info?.time?.created)||!Array.isArray(x.parts))
   return null;
  ids.add(x.info.id);
 }
 return ids;
}

/** Logical terminal projection only. Never forwards tool outputs or foreign messages. */
export function projectRunePrivateTurn({transcript,baseline,sessionID,clientMessageID,modelID,text}={}){
 const ids=observedRows(transcript,sessionID);
 if(!ids||!(baseline instanceof Set)||!match(mid,clientMessageID)||[...baseline].some(id=>!ids.has(id)))return null;
 const newRows=transcript.filter(x=>!baseline.has(x.info.id));
 if(!newRows.length)return null;
 const [user,assistant]=newRows;
 if(newRows.length!==2||user.info.role!=="user"||user.parts.length!==1||
    user.parts[0]?.type!=="text"||user.parts[0]?.text!==text||user.parts[0]?.synthetic===true||
    assistant.info.role!=="assistant"||assistant.info.parentID!==user.info.id||assistant.info.modelID!==modelID||
    assistant.info.projectionOnly||assistant.info.summary||!time(assistant.info.time.completed)||
    assistant.info.time.completed<assistant.info.time.created||assistant.info.time.created<user.info.time.created)
   return null;
 const timeRange={created:assistant.info.time.created,completed:assistant.info.time.completed};
 if(assistant.info.error)return Object.freeze({sessionID,clientMessageID,outcome:"failed",time:timeRange});
 // The native updater can mark an assistant completed even on restart or after
 // a non-stop finish. Do not equate an idle session or completed timestamp with
 // a settled text-only provider answer. Only a verified normalized stop passes.
 if(assistant.info.finish!=="stop")return null;
 const accepted=assistant.parts.filter(p=>p?.type==="text"&&p.synthetic!==true&&p.projectionOnly!==true&&typeof p.text==="string");
 // Only known text and boilerplate start/finish metadata are allowed in this lane.
 if(assistant.parts.some(p=>!accepted.includes(p)&&!["step-start","step-finish"].includes(p?.type)))return null;
 const answer=accepted.map(p=>p.text).join("\n");
 if(!answer.trim()||Buffer.byteLength(answer)>24_000||bad.test(answer))return null;
 return Object.freeze({sessionID,clientMessageID,assistantMessageID:assistant.info.id,outcome:"succeeded",time:timeRange,text:answer});
}

/**
 * This harness is not installed into the general preview HTTP server. The launcher
 * must supply a private native gesture seam plus a dedicated text-only relay and
 * protected lease from the rebind gate. readStatus/readHistory are narrow views of
 * that same freshly isolated authenticated engine session. onTerminal runs only
 * after verified complete matching text, not on token or generic console events.
 */
export function bindRunePrivateTextPreview({
 approved=false,readLease,engine,readStatus,readHistory,onTerminal,
 clock=()=>performance.now(),sleep=delay,shutdownSignal,
}={}){
 if(approved!==true||![readLease,engine?.submit,readStatus,readHistory,onTerminal,clock,sleep].every(x=>typeof x==="function"))
   throw TypeError("Dedicated text-only native host binding required.");
 const clicks=createRuneNativeClickGate({approved,clock}), turns=new Map();
 const stop=new AbortController();
 const signal=shutdownSignal?AbortSignal.any([shutdownSignal,stop.signal]):stop.signal;
 const chat=createRuneSubscriptionChat({approved,readLease,shutdownSignal:signal,
  async submitText(r){
   if(!r.current()||r.signal.aborted)return {status:"not-dispatched"};
   const query={sessionID:r.sessionID,revision:r.revision,signal:r.signal};
   const status=await readStatus(query), before=await readHistory(query);
   const baseline=observedRows(before,r.sessionID);
   if(!r.current()||r.signal.aborted||status!=="idle"||!baseline||baseline.size>44)return {status:"not-dispatched"};
   const rec={baseline,text:r.text,modelID:r.modelID,sessionID:r.sessionID,clientMessageID:r.messageID};
   const key=keyOf(r);turns.set(key,rec);
   try{
    // Do not call generic app prompt HTTP: native plain relay receives one text part only.
    await engine.submit({session:r.sessionID,agent:"build",model:{id:r.modelID},parts:[{type:"text",text:r.text}]});
   }catch(error){turns.delete(key);throw error;}
   return {status:"accepted"};
  },
  async waitForSettlement(r){
   const key=keyOf(r), rec=turns.get(key);
   if(!rec)return {settled:false};
   const until=clock()+180_000;
   const query={sessionID:r.sessionID,revision:r.revision,signal:r.signal};
   try{
    for(let i=0;i<800&&clock()<until&&!r.signal.aborted&&r.current();i++){
     const status=await readStatus(query);
     if(!r.current()||r.signal.aborted)return {settled:false};
     if(status==="idle"){
      const projected=projectRunePrivateTurn({...rec,transcript:await readHistory(query)});
      if(projected&&r.current()&&!r.signal.aborted){
       await onTerminal(projected);return {settled:true};
      }
     }else if(status!=="busy")return {settled:false};
     await sleep(250,undefined,{signal:r.signal});
    }
    return {settled:false};
   }finally{turns.delete(key);}
  },
 });
 async function receive(request){
  const prompt=parseRuneSubscriptionPrompt(request);
  if(!prompt)return output(400,"RuneChatTextOnly");
  if(!clicks.consume(prompt))return output(403,"RuneChatExplicitSendRequired");
  return chat.send({...request,userSend:true});
 }
 function close(){clicks.close();chat.close();stop.abort();turns.clear();}
 return Object.freeze({grantNativeClick:clicks.grant,receive,close});
}
