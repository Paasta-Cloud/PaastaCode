import {normalizeQaVisionObservations} from "./qa-vision-review.mjs";
import {providerFailureShape,providerRequestShape,providerResponseMetadata} from "./provider-diagnostics.mjs";

const maxResponse=64*1024,maxError=16*1024,maxContent=8192;
const error=code=>Object.assign(Error("The vision provider request did not complete."),{code,status:502});
const invalid=()=>error("qa_vision_provider_response_shape");
function tell(ticket,method,value){
  try{void Promise.resolve(ticket?.[method]?.(value)).catch(()=>{});}catch{/* Diagnostics cannot break a review. */}
}
async function boundedBody(response,limit,signal){
  if(!response.body||signal.aborted)throw signal.aborted?error("qa_vision_scope_ended"):invalid();
  const reader=response.body.getReader(),pieces=[];let total=0;
  const abort=()=>void reader.cancel().catch(()=>{});
  signal.addEventListener("abort",abort,{once:true});
  if(signal.aborted)abort();
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(signal.aborted)throw error("qa_vision_scope_ended");
      if(done)break;
      total+=value.byteLength;
      if(total>limit){abort();throw invalid();}
      pieces.push(Buffer.from(value));
    }
    return Buffer.concat(pieces,total);
  }finally{signal.removeEventListener("abort",abort);reader.releaseLock();}
}
function providerText(response){
  const one=Array.isArray(response?.choices)&&response.choices.length===1?response.choices[0]:null;
  if(one?.finish_reason==="length"||one?.finish_reason==="max_tokens")throw error("qa_vision_provider_output_limit");
  if(one?.finish_reason!=="stop"||!one.message||one.message.refusal)throw invalid();
  const content=one.message.content;
  let text;
  if(typeof content==="string")text=content;
  else if(Array.isArray(content)&&content.length>=1&&content.length<=8&&
    content.every(part=>part?.type==="text"&&typeof part.text==="string"&&Object.keys(part).every(key=>key==="type"||key==="text")))
    text=content.map(part=>part.text).join("");
  if(!text?.trim()||Buffer.byteLength(text)>maxContent)throw invalid();
  // Accept an exact, closed Markdown JSON wrapper, never prose around an answer.
  const plain=text.trim().replace(/^\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i,"$1");
  try{normalizeQaVisionObservations(plain);}catch{throw invalid();}
  return plain;
}
export async function dispatchQaVisionProvider({endpoint,key,body,signal,fetcher,diagnostic}){
  if(signal.aborted)throw error("qa_vision_scope_ended");
  const started=performance.now(),payload=JSON.stringify(body);
  tell(diagnostic,"request",providerRequestShape(Buffer.byteLength(payload),payload));
  let snapshot={outcome:"transport-error",failureCode:"qa_connection_failed"};
  try{
    let response;
    try{
      response=await fetcher(endpoint,{method:"POST",
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",Accept:"application/json"},
        body:payload,signal,redirect:"error"});
    }catch{
      throw error(signal.aborted?"qa_vision_scope_ended":"qa_vision_provider_connect_error");
    }
    if(signal.aborted){void response.body?.cancel().catch(()=>{});throw error("qa_vision_scope_ended");}
    snapshot={outcome:"response",httpStatus:response.status,receipt:response.headers.has("x-paasta-request-id"),
      headersMs:Math.round(performance.now()-started),...providerResponseMetadata(response.headers)};
    if(!response.ok){
      snapshot.failureCode="qa_http_error";
      try{
        const bodyBytes=await boundedBody(response,maxError,signal),shape=providerFailureShape(bodyBytes);
        snapshot={...snapshot,...Object.fromEntries(Object.entries(shape).filter(([,value])=>value!=null)),errorBodyBytes:bodyBytes.length};
      }catch{/* Preserve the original HTTP status and allowed header correlation. */}
      throw error(signal.aborted?"qa_vision_scope_ended":"qa_vision_provider_http_error");
    }
    snapshot.outcome="qa-response-invalid";snapshot.failureCode="qa_invalid_response_shape";
    let decoded;
    try{decoded=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await boundedBody(response,maxResponse,signal)));}
    catch{throw error(signal.aborted?"qa_vision_scope_ended":"qa_vision_provider_response_shape");}
    let result;
    try{result=providerText(decoded);}
    catch(failure){if(failure.code==="qa_vision_provider_output_limit")snapshot.failureCode="qa_output_incomplete";throw failure;}
    snapshot.outcome="response";delete snapshot.failureCode;
    return result;
  }finally{
    if(signal.aborted){
      snapshot.outcome="qa-cancelled";
      snapshot.failureCode=signal.reason?.code==="qa_vision_timeout"?"qa_request_timed_out":"qa_request_cancelled";
    }
    tell(diagnostic,"finish",snapshot);
  }
}
