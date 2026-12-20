
import {randomBytes} from "node:crypto";
const endpoint="https://console.paasta.cloud/api/ai/v1",maxBody=4200,maxOutput=768,maxCalls=5,ttl=60_000;
const id=/^[a-z0-9][a-z0-9_.:/-]{0,199}$/i,keyPattern=/^paasta_ai_[a-z0-9_-]{12,210}$/i;
const error=(status,code)=>Object.assign(Error(code),{status,code});
const prices=row=>{
 const rate=x=>typeof x==="number"?x:typeof x==="string"&&/^\d{1,12}(?:\.\d{1,8})?$/.test(x)?Number(x):NaN;
 const input=rate(row?.input_toman_per_million),output=rate(row?.output_toman_per_million);
 if(!Number.isFinite(input)||input<=0||!Number.isFinite(output)||output<=0)return null;
 return {input,output};
};
async function boundedJSON(response,max){
 if(!response.body)throw error(502,"wallet_invalid_response");
 const chunks=[];let total=0;
 const reader=response.body.getReader();
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
   if(total>max){await reader.cancel();throw error(502,"wallet_invalid_response");}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
 }finally{reader.releaseLock();}
}
const diagnostics=response=>{
 const value=response.headers.get("x-paasta-diagnostic-id");
 return typeof value==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)?value.toLowerCase():null;
};
const exactScope=(a,b)=>a?.owner===b?.owner&&a?.revision===b?.revision&&a?.model===b?.model;
export function createV2TeamWallet({fetcher=fetch}={}){
 const pending=new Map(),quoting=new Set();
 const deleteTicket=ticket=>{const row=pending.get(ticket);if(row){clearTimeout(row.timer);pending.delete(ticket);}};
 return Object.freeze({
  async quote({owner,revision,model,walletKey,subscriptionKey,scopeCurrent,signal}){
   if(typeof owner!=="string"||!Number.isInteger(revision)||typeof model!=="string"||!id.test(model)||
      typeof walletKey!=="string"||!keyPattern.test(walletKey)||walletKey===subscriptionKey||typeof scopeCurrent!=="function")
     throw error(400,"wallet_key_required");
   if(!scopeCurrent()||signal?.aborted)throw error(409,"wallet_scope_changed");
   if(quoting.has(owner)||quoting.size>=4)throw error(409,"wallet_quote_busy");
   quoting.add(owner);
   try{
    const response=await fetcher(endpoint+"/models",{method:"GET",headers:{Authorization:"Bearer "+walletKey},cache:"no-store",redirect:"error",signal:AbortSignal.any([AbortSignal.timeout(8000),...(signal?[signal]:[])])});
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw error(400,"wallet_key_not_verified");}
    const result=await boundedJSON(response,900000);
    const matches=Array.isArray(result?.data)?result.data.filter(row=>row?.id===model):[];
    const candidate=matches[0],rate=prices(candidate);
    if(matches.length!==1||!rate||!Array.isArray(candidate.input_modalities)||!candidate.input_modalities.includes("text")||
       Array.isArray(candidate.output_modalities)&&!candidate.output_modalities.includes("text")||
       candidate.codingSubscription===true||candidate.billing_mode==="subscription")throw error(400,"wallet_model_not_verified");
    const ceiling=Math.ceil(maxCalls*(maxBody*rate.input+maxOutput*rate.output)/1e6);
    if(!Number.isSafeInteger(ceiling)||ceiling<=0||ceiling>4000)throw error(400,"wallet_cost_limit");
    if(!scopeCurrent()||signal?.aborted)throw error(409,"wallet_scope_changed");
    for(const [ticket,row] of pending)if(row.owner===owner)deleteTicket(ticket);
    if(pending.size>=8)throw error(409,"wallet_quote_busy");
    const ticket=randomBytes(24).toString("hex"),expiresAt=Date.now()+ttl;
    const timer=setTimeout(()=>deleteTicket(ticket),ttl);timer.unref?.();
    pending.set(ticket,{owner,revision,model,walletKey,ceiling,expiresAt,timer});
    return {ticket,model,estimatedCeilingToman:ceiling,expiresAt};
   }finally{quoting.delete(owner);}
  },
  consume({ticket,owner,revision,model,approvedCount}){
   const row=typeof ticket==="string"&&/^[a-f0-9]{48}$/.test(ticket)?pending.get(ticket):null;
   if(!row||!exactScope(row,{owner,revision,model})||row.expiresAt<=Date.now()||
      !Number.isInteger(approvedCount)||approvedCount<3||approvedCount>maxCalls)throw error(403,"wallet_quote_invalid");
   deleteTicket(ticket);
   let count=0,lastFailure=null;
   async function dispatch({text,signal}){
    if(signal?.aborted||typeof text!=="string"||count>=approvedCount)throw error(409,"wallet_dispatch_invalid");
    const body=JSON.stringify({model,messages:[{role:"user",content:text}],max_tokens:maxOutput,stream:false});
    if(Buffer.byteLength(body)>maxBody)throw error(413,"wallet_input_limit");
    count++;
    const response=await fetcher(endpoint+"/chat/completions",{method:"POST",
     headers:{Authorization:"Bearer "+row.walletKey,"Content-Type":"application/json"},body,redirect:"error",
     signal:AbortSignal.any([AbortSignal.timeout(42000),...(signal?[signal]:[])])});
    if(!response.ok){
     const diagnosticId=diagnostics(response);lastFailure={httpStatus:response.status,...(diagnosticId?{diagnosticId}:{})};
     await response.body?.cancel().catch(()=>{});throw error(502,"wallet_provider_rejected");
    }
    const result=await boundedJSON(response,40000),first=result?.choices?.[0];
    const value=first?.message?.content;
    if(first?.finish_reason!=="stop"||typeof value!=="string"||Buffer.byteLength(value)>12000||first?.message?.tool_calls?.length)
     throw error(502,"wallet_incomplete_response");
    return value;
   }
   return {dispatch,failure:()=>lastFailure,estimatedCeilingToman:row.ceiling};
  },
  clear(){for(const ticket of pending.keys())deleteTicket(ticket);}
 });
}

