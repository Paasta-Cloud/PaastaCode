const transientPreview=new Set(["preview-check-busy","preview-check-timeout","preview-check-no-preview"]);
const transientHttp=new Set([408,429,502,503,504]);
const transientNetwork=new Set(["EAI_AGAIN","ECONNRESET","ETIMEDOUT","ECONNREFUSED","UND_ERR_CONNECT_TIMEOUT","UND_ERR_SOCKET"]);
const delays=[120,300,650,1200];
function wait(ms,signal){
  return new Promise(resolve=>{
    if(signal?.aborted)return resolve();
    const done=()=>{clearTimeout(timer);signal?.removeEventListener("abort",done);resolve();};
    const timer=setTimeout(done,ms);
    signal?.addEventListener("abort",done,{once:true});
  });
}
export async function recoverLocalPreview({check,prepare,current,signal,pause=wait}){
  const valid=()=>!signal?.aborted&&!!current();
  const cancelled={code:"preview-check-cancelled"};
  let result={code:"preview-check-unavailable"},prepared=false;
  for(let attempt=1;attempt<=5;attempt++){
    if(!valid())return cancelled;
    if(attempt>=3&&!prepared&&prepare&&result.code==="preview-check-no-preview"){
      prepared=true;
      const failure=await prepare();
      if(!valid())return cancelled;
      // Do not replace a failed/denied preparation with misleading success.
      if(failure){
        result=failure;
        if(!transientPreview.has(result.code))return {...result,attempts:attempt};
        if(attempt<5)await pause(delays[attempt-1],signal);
        continue;
      }
    }
    result=await check();
    if(!valid())return cancelled;
    if(!transientPreview.has(result.code)||attempt===5)return {...result,attempts:attempt};
    await pause(delays[attempt-1],signal);
  }
  return {...result,attempts:5};
}
export async function fetchModelCatalogue(endpoint,{key,current,fetcher=fetch,pause=wait}){
  const budget=AbortSignal.timeout(10500);
  for(let attempt=0;attempt<5;attempt++){
    if(!current()||budget.aborted)return null;
    let delay=delays[attempt];
    try{
      const response=await fetcher(endpoint,{headers:{Authorization:"Bearer "+key},cache:"no-store",redirect:"error",signal:AbortSignal.any([budget,AbortSignal.timeout(2000)])});
      if(response.ok)return current()?await response.json():null;
      const hint=response.headers.get("retry-after");
      await response.body?.cancel().catch(()=>{});
      if(!transientHttp.has(response.status))return null;
      if(hint!==null){
        const ms=/^\d+$/.test(hint)?Number(hint)*1000:Date.parse(hint)-Date.now();
        if(Number.isFinite(ms)){if(ms>1600)return null;delay=Math.max(delay??0,ms);}
      }
    }catch(error){
      if(error.name!=="TimeoutError"&&!transientNetwork.has(error.cause?.code))return null;
    }
    if(attempt<4&&current())await pause(delay,budget);
  }
  return null;
}
export function wantsProjectPreviewQa(text){
  return /(?:\b(?:qa|ui|visual|screenshot|viewport|layout)\b|تست|اسکرین.?شات|بازبینی تصویری|ظاهر صفحه|صفحه[\s\u200c]*(?:سیاه|سفید|خالی)|(?:کاور|جلد)[\s\u200c]*ساز[\s\S]{0,80}(?:نمیاد|باز نمیشه|لود نمیشه)|\b(?:black|blank|white) (?:page|screen)\b)/iu.test(text);
}
