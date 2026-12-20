import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {providerRequestShape,providerFailureShape,providerResponseMetadata,diagnosticRequestLimit,diagnosticErrorLimit} from './provider-diagnostics.mjs';
import {pipeline} from 'node:stream/promises';
import {normalizePaastaChatStreamErrors,observeProviderStream} from './provider-stream-shape.mjs';
import {glmToolHistoryEligible,inspectBoundedRequest,slimGlmToolHistory} from './glm-tool-history.mjs';
// Only the pinned engine's loopback requests may reach this fixed model target.
function boundedCapture(limit){
 let total=0,chunks=[];
 return {
  note(value){const chunk=Buffer.isBuffer(value)?value:Buffer.from(value);total+=chunk.byteLength;
    if(total<=limit)chunks.push(chunk);else chunks=[];},
  read(){return total<=limit?Buffer.concat(chunks,total):null;},
  get size(){return total;}
 };
}
function observeRequest(request,capture,notify){
 return Readable.from((async function*(){
  try{for await(const chunk of request){capture.note(chunk);yield chunk;}}
  finally{notify();}
 })(),{objectMode:false});
}
export async function startTaskBudgetRelay({upstream,apiKey,bridge,responses=false,receiptObserver,diagnosticsObserver,toolHistoryPolicy,dispatchGuard,dispatchSettlement}){
 // Telemetry callbacks are side effects only. A collector failure must not
 // change response status, model retries, billing, or delivery of the stream.
 function notify(ticket,method,value){
  try{void Promise.resolve(ticket?.[method]?.(value)).catch(()=>{});}catch{/* Ignore collector errors. */}
 }
 const capability=randomBytes(32).toString('base64url'),base=upstream.replace(/\/$/,'');
 const server=createServer(async(request,response)=>{
  const controller=new AbortController();response.once('close',()=>controller.abort());
  let diagnostic=null,status=null,errorCapture=null,streamShape=null,outcome='transport-error',receipt=false,metadata={},headersMs=null,settle=null,upstreamStatus=null,transportFailed=false;
  const began=performance.now();
  try{
   const token=request.headers.authorization?.replace(/^Bearer /,'')||'';
   if(!/^[A-Za-z0-9_-]+$/.test(token)||token.length!==capability.length||!timingSafeEqual(Buffer.from(token),Buffer.from(capability))){response.writeHead(403).end();return;}
   if(request.method!=='POST'||request.url!=='/chat/completions'&&!(responses&&request.url==='/responses')){response.writeHead(404).end();return;}
   const rawId=request.headers['x-opencode-session-id'];
   const sessionId=typeof rawId==='string'&&/^ses_[a-zA-Z0-9]{1,120}$/.test(rawId)?rawId:null;
   const headers={'Content-Type':'application/json',Authorization:'Bearer '+apiKey};
   // When the relay is present only for receipts, do not impose the legacy
   // bridge's local request-size cap or rewrite any of the engine's fields.
   let body=request,model;
   if(bridge||dispatchGuard){
    const chunks=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>8*1024*1024){
      response.writeHead(413,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify({error:{code:"model_payload_too_large",message:"حجم درخواست مدل زیاد است؛ پیوست‌ها را در چند پیام بفرست."}}));
      return;
    }chunks.push(chunk);}
    body=Buffer.concat(chunks);
    if(dispatchGuard){
      let payload;
      try{payload=JSON.parse(body);}catch{}
      if(!sessionId||!payload||dispatchGuard({sessionId,path:request.url,payload})!==true){
        response.writeHead(400,{'Content-Type':'application/json','Cache-Control':'no-store'})
          .end(JSON.stringify({error:{code:'engine_dispatch_not_authorized',message:'This engine dispatch is not authorized.'}}));return;
      }
      if(typeof payload.model==='string')model=payload.model;
      try{settle=dispatchSettlement?.({sessionId,path:request.url})??null;}catch{/* Optional runtime lifecycle observer. */}
      body=JSON.stringify(payload);
    }
   }
   if(bridge){
    if(!sessionId)throw Error('Missing engine session');
    const url=new URL(bridge.url);url.searchParams.set('id',sessionId);
    const budgetResponse=await fetch(url,{headers:{Authorization:'Bearer '+bridge.capability},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),redirect:'error'});
    if(!budgetResponse.ok)throw Error('Task budget unavailable');
    const budget=await budgetResponse.json();
    let parsed;
    if(receiptObserver){
      try{parsed=JSON.parse(body);if(typeof parsed?.model==='string')model=parsed.model;}catch{/* Still forward the request unchanged. */}
    }
    if(Number.isSafeInteger(budget.maxOutputTokens)&&budget.maxOutputTokens>=2048&&budget.maxOutputTokens<=4096){
      const input=parsed??JSON.parse(body),transport=request.url==='/responses'?['max_output_tokens']:['max_tokens','max_completion_tokens'];
      const present=transport.filter(key=>Object.hasOwn(input,key));
      for(const key of present.length?present:[transport[0]]){
        const max=input[key];input[key]=Number.isSafeInteger(max)&&max>0?Math.min(max,budget.maxOutputTokens):budget.maxOutputTokens;
      }
      body=JSON.stringify(input);
    }
   }
   let adjustment=null,policyModel;
   if(sessionId&&request.url==="/chat/completions"&&toolHistoryPolicy){
    try{policyModel=toolHistoryPolicy({sessionId,path:request.url});}catch{/* No optimization when a model scope cannot be resolved. */}
   }
   if(glmToolHistoryEligible({model:policyModel,path:request.url})){
    if(body===request){
      const look=await inspectBoundedRequest(request);
      body=look.buffer??look.stream;
    }
    adjustment=slimGlmToolHistory(body,{model:policyModel,path:request.url});
    if(adjustment)body=adjustment.body;
   }
   let ticket,result;
   if(sessionId&&diagnosticsObserver){
    try{
      diagnostic=diagnosticsObserver({sessionId,path:request.url});
      if(diagnostic?.then){void Promise.resolve(diagnostic).catch(()=>{});diagnostic=null;}
    }catch{/* Diagnostics are independent of request delivery. */}
   }
   if(diagnostic){
     const noteRequest=(size,raw)=>{
       const note=providerRequestShape(size,raw);
       if(glmToolHistoryEligible({model:note.model,path:request.url})){
         note.shape.historyGuard=!toolHistoryPolicy?"off":
           !glmToolHistoryEligible({model:policyModel,path:request.url})?"scope-mismatch":
           adjustment?"applied":"unchanged";
       }
       if(adjustment)Object.assign(note.shape,{originalBytes:adjustment.originalBytes,trimmedToolResults:adjustment.trimmedToolResults});
       notify(diagnostic,'request',note);
     };
     if(typeof body==='string'||Buffer.isBuffer(body))noteRequest(Buffer.byteLength(body),body);
     else{
       const capture=boundedCapture(diagnosticRequestLimit);
       body=observeRequest(body,capture,()=>noteRequest(capture.size,capture.read()));
     }
   }
   if(sessionId&&receiptObserver){
    try{
      ticket=receiptObserver({sessionId,path:request.url,model});
      // Scope binding precedes dispatch; never await a collector in billing path.
      if(ticket?.then){void Promise.resolve(ticket).catch(()=>{});ticket=null;}
    }catch{/* Receipt coverage becomes unknown, not a model failure. */}
   }
   try{
    result=await fetch(new URL(base+request.url),{method:'POST',headers,body,duplex:'half',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(350000)]),redirect:'error'});
   }catch(error){notify(ticket,'miss');throw error;}
   upstreamStatus=result.status;
   notify(ticket,'complete',result);
   if(diagnostic){status=result.status;receipt=result.headers.has('x-paasta-request-id');outcome='response';
     headersMs=Math.round(performance.now()-began);metadata=providerResponseMetadata(result.headers);
   }
   if(result.status===409){
     const payload=await result.text();
     if(diagnostic){errorCapture=boundedCapture(diagnosticErrorLimit);errorCapture.note(payload);}
     const problem=await Promise.resolve().then(()=>JSON.parse(payload)).catch(()=>null);
     if(problem?.error?.code==="task_budget_exceeded"){
       // An unchanged request cannot resolve a spending limit by retrying.
       response.writeHead(400,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify({error:{
         code:"task_budget_exceeded",type:"invalid_request_error",
         message:"بودجهٔ این تسک: پاستا رزروِ درخواست بعدی را تأیید نکرد. برای همین درخواست هزینه‌ای ثبت نشد. ماندهٔ کیف پول با سقف کار جداست."
       }}));
       return;
     }
     // The engine SDK can replay HTTP 409. This provider code means the
     // operation was already registered; preserve the body and log the
     // upstream 409, but make this single loopback response non-retryable.
     const duplicate=problem?.error?.code==="idempotency_conflict"||problem?.code==="idempotency_conflict";
     response.writeHead(duplicate?400:409,{"Content-Type":result.headers.get("content-type")||"application/json","Cache-Control":"no-store"}).end(payload);
     return;
   }
   response.writeHead(result.status,{'Content-Type':result.headers.get('content-type')||'application/json','Cache-Control':'no-store'});
   if(result.body){
     const read=Readable.fromWeb(result.body);
     if(diagnostic&&result.status>=400){
       errorCapture=boundedCapture(diagnosticErrorLimit);
       const tap=new Transform({transform(chunk,_,done){errorCapture.note(chunk);done(null,chunk);}});
       await pipeline(read,tap,response);
     }else if(/^text\/event-stream(?:\s*;|\s*$)/i.test(result.headers.get("content-type")||"")&&(diagnostic||request.url==="/chat/completions")){
       const stages=[];
       if(diagnostic||settle){
         streamShape=observeProviderStream(request.url);
         stages.push(new Transform({transform(chunk,_,done){
           try{streamShape?.note(chunk);}catch{streamShape=null;}
           done(null,chunk);
         }}));
       }
       if(request.url==="/chat/completions")stages.push(normalizePaastaChatStreamErrors());
       await pipeline(read,...stages,response);
     }else await pipeline(read,response);
   }else response.end();
  }catch{
   transportFailed=true;
   if(status!==null)outcome='stream-error';
   if(response.headersSent)response.destroy();else response.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({error:{message:'اتصال به مدل کامل نشد. کمی بعد دوباره امتحان کنید.',type:'model_connection_unavailable'}}));
  }finally{
   let seen;
   try{seen=streamShape?.finish(transportFailed);}catch{/* Best effort, never affects the request. */}
   if(typeof settle==='function'){try{settle({httpStatus:upstreamStatus,transportFailed,stream:seen?.flags});}catch{/* Lifecycle observer is optional. */}}
   if(diagnostic){
     let stream,streamFailure={};
     try{
       stream=seen?.flags;
       if(seen?.error)streamFailure=providerFailureShape(JSON.stringify(seen.error));
       if(["in-band-error","socket-closed","incomplete","invalid-tool-input","framing-incomplete","missing-terminal"].includes(stream?.streamEnd))outcome='stream-error';
     }catch{/* Observing a stream cannot change delivery or billing. */}
     notify(diagnostic,'finish',{httpStatus:status,receipt,outcome,headersMs,errorBodyBytes:errorCapture?.size,...metadata,...providerFailureShape(errorCapture?.read()),...stream,...streamFailure});
   }
  }
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return {baseURL:'http://127.0.0.1:'+server.address().port,apiKey:capability,async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
