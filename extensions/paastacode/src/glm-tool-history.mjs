// Narrow compatibility guard for old verbose tool results on this one model.
// The 160 KiB trigger is a conservative local heuristic, not a provider limit.
// Native conversation records, user input, tools, reasoning and newest tool
// results remain untouched, and this one-way transform never retries a request.
const targetModel="z-ai/glm-5.3-flash";
export const glmToolHistoryInspectLimit=1024*1024;
const onset=160*1024,goal=140*1024, minResult=16*1024, retainBytes=12*1024;
const allowed=new Set(["read","bash"]);
const bytes=value=>Buffer.byteLength(value);
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
export const glmToolHistoryEligible=({model,path}={})=>model===targetModel&&path==="/chat/completions";

function excerpts(text,name){
 const raw=Buffer.from(text),head=raw.subarray(0,4*1024),tail=raw.subarray(-8*1024);
 const decode=value=>value.toString("utf8").replace(/^\uFFFD|\uFFFD$/g,"");
 const detail=name==="read"?"For exact omitted lines, request only the necessary file range.":"The command already ran. Do not execute it again just to recover the omitted output.";
 return decode(head)+"\n\n[Older "+name+" tool output excerpted for this request only; original retained in local history. "+detail+"]\n\n"+decode(tail);
}

export function slimGlmToolHistory(body,{model,path}={}){
 if(!glmToolHistoryEligible({model,path})||!(typeof body==="string"||Buffer.isBuffer(body)))return null;
 const originalBytes=bytes(body);
 if(originalBytes<onset||originalBytes>glmToolHistoryInspectLimit)return null;
 let request;
 try{request=JSON.parse(body);}catch{return null;}
 if(!plain(request)||request.model!==targetModel||!Array.isArray(request.messages))return null;
 if(request.messages.length>8192)return null;
 const history=request.messages,latestToolBatch=history.findLastIndex(msg=>msg?.role==="assistant"&&
   Array.isArray(msg.tool_calls)&&msg.tool_calls.length>0),candidates=[];
 if(latestToolBatch<1)return null;
 const calls=new Map();
 for(let i=0;i<latestToolBatch;i++){
   const msg=history[i];
   if(msg?.role==="assistant"&&Array.isArray(msg.tool_calls)){
     for(const call of msg.tool_calls){
       if(typeof call?.id!=="string"||!call.id||call.id.length>160)continue;
       if(calls.has(call.id))calls.set(call.id,null);
       else calls.set(call.id,call.type==="function"&&allowed.has(call.function?.name)?call.function.name:null);
     }
   }
   if(msg?.role!=="tool"||typeof msg.content!=="string"||msg.content.includes("[Older ")||!calls.has(msg.tool_call_id))continue;
   const tool=calls.get(msg.tool_call_id),size=bytes(msg.content);
   if(tool&&size>=minResult)candidates.push({i,tool,size});
 }
 if(!candidates.length)return null;
 candidates.sort((a,b)=>b.size-a.size||a.i-b.i);
 let trimmedToolResults=0,estimatedBytes=originalBytes;
 for(const {i,tool,size} of candidates){
   if(trimmedToolResults>=4||estimatedBytes<=goal)break;
   const former=history[i],text=excerpts(former.content,tool),nextBytes=bytes(text);
   if(nextBytes>=size||nextBytes>retainBytes+1024)continue;
   // Ignore any malformed tool output; no other field changes.
   history[i]={...former,content:text};
   estimatedBytes-=size-nextBytes;trimmedToolResults++;
 }
 if(!trimmedToolResults)return null;
 const serialized=JSON.stringify(request);
 if(bytes(serialized)>=originalBytes)return null;
 return {body:serialized,originalBytes,trimmedToolResults};
}
export async function inspectBoundedRequest(request){
 const next=request[Symbol.asyncIterator](),pre=[];
 let total=0;
 for(;;){
   const {done,value}=await next.next();
   if(done)return {buffer:Buffer.concat(pre,total)};
   total+=value.byteLength;pre.push(value);
   if(total>glmToolHistoryInspectLimit){
     // The inspect ceiling is not a request-size limit. Relay all bytes.
     return {stream:(async function*(){
       try{
         yield* pre;
         for(;;){const entry=await next.next();if(entry.done)break;yield entry.value;}
       }finally{await next.return?.();}
     })()};
   }
 }
}

