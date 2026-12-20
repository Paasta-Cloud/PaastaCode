import {asCredits,creditWeight,modelForPricing} from "../web/credit-pricing.js";

const endpoint="https://console.paasta.cloud/api/ai/v1/chat/completions";
const outputLimit=384;
const inputReserve=1200;
const responseLimit=32768;
const permitted=Object.freeze({
  "context-retrieval":"CONTEXT_OR_OUTPUT_LIMIT",
  "request-scheduling":"RATE_LIMIT",
  "independent-verification":"VERIFICATION_FAILURE"
});
const modelPattern=/^[A-Za-z0-9._:/-]{1,160}$/;
const price=value=>{
  if(typeof value!=="number"&&!(typeof value==="string"&&value.trim()))return null;
  const n=Number(value);
  return Number.isFinite(n)&&n>=0?n:null;
};
function safeOptions(proposals){
  if(!Array.isArray(proposals)||proposals.length>12)return [];
  const seen=new Set(),safe=[];
  for(const item of proposals){
    if(typeof item?.id!=="string"||!Object.hasOwn(permitted,item.id)||permitted[item.id]!==item.category||
       !Number.isSafeInteger(item.evidenceCount)||item.evidenceCount<2||item.evidenceCount>150||seen.has(item.id))continue;
    seen.add(item.id);safe.push({id:item.id,category:permitted[item.id],evidenceCount:item.evidenceCount});
  }
  return safe;
}
export function auraReviewQuote({model,pricing,proposals}={}){
  if(typeof model?.id!=="string"||!modelPattern.test(model.id)||model.disabled||model.available===false||!safeOptions(proposals).length||
     !["payg","subscription"].includes(pricing?.mode))return null;
  if(pricing.mode==="subscription"&&(pricing.active!==true||model.codingSubscription!==true||creditWeight(pricing,model.id)===null))return null;
  const limit=price(model.max_output_tokens);
  if(limit!==null&&limit<outputLimit)return null;
  const context=price(model.context_length);
  if(context!==null&&context<inputReserve+outputLimit)return null;
  const rated=modelForPricing(model,pricing),input=price(rated?.input_toman_per_million),output=price(rated?.output_toman_per_million);
  if(input===null||output===null)return null;
  const toman=(input*inputReserve+output*outputLimit)/1e6;
  if(!Number.isFinite(toman))return null;
  const unit=pricing.mode==="subscription"?"credits":"toman";
  return {modelId:model.id,maxTokens:outputLimit,amount:unit==="credits"?asCredits(toman):toman,unit};
}
async function smallJson(response){
  if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type")||"")||!response.body){
    await response.body?.cancel().catch(()=>{});return null;
  }
  const bytes=response.headers.get("content-length");
  if(bytes&&Number(bytes)>responseLimit){await response.body.cancel().catch(()=>{});return null;}
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let size=0,text="";
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>responseLimit){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }catch{await reader.cancel().catch(()=>{});return null;}
  finally{reader.releaseLock();}
}
export async function reviewAuraOptions({origin,aiKey,model,pricing,proposals,signal,fetchImpl=fetch}={}){
  const quote=auraReviewQuote({model,pricing,proposals});
  if(origin!=="https://console.paasta.cloud"||typeof aiKey!=="string"||!aiKey||/\s/.test(aiKey)||
     !quote||signal?.aborted)return {recommendedId:null,providerStatus:null};
  const options=safeOptions(proposals);
  let response;
  try{
    const timeout=AbortSignal.timeout(16000);
    response=await fetchImpl(endpoint,{method:"POST",redirect:"error",signal:signal?AbortSignal.any([signal,timeout]):timeout,
      headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer "+aiKey},
      body:JSON.stringify({model:quote.modelId,max_tokens:quote.maxTokens,stream:false,messages:[
        {role:"system",content:'Rank only the listed internal engineering experiments. evidenceCount is a frequency, not confirmed causation. Select the most useful next controlled benchmark, or abstain. Return exactly JSON {"recommendedId":"listed-id"} or {"recommendedId":null}. Do not suggest changes or write text outside JSON.'},
        {role:"user",content:JSON.stringify({options})}
      ]})});
    if(response.url!==endpoint||!response.ok){
      await response.body?.cancel().catch(()=>{});
      return {recommendedId:null,providerStatus:response.url===endpoint?response.status:null};
    }
    const data=await smallJson(response),choice=data?.choices?.[0],raw=choice?.message?.content;
    if(choice?.finish_reason!=="stop"||choice.message.tool_calls?.length||typeof raw!=="string"||raw.length>192)
      return {recommendedId:null,providerStatus:response.status};
    const parsed=JSON.parse(raw);
    const accepted=parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed)&&Object.keys(parsed).length===1&&
      Object.hasOwn(parsed,"recommendedId")&&options.some(option=>option.id===parsed.recommendedId);
    return {recommendedId:accepted?parsed.recommendedId:null,providerStatus:response.status};
  }catch{
    return {recommendedId:null,providerStatus:response?.url===endpoint?response.status:null};
  }
}

