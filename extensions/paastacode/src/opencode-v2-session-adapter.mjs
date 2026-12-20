// Isolated adapter for the observed OpenCode 2.6.4 HTTP contract. Not enabled by the runtime.
import {isAbsolute,normalize} from "node:path";

const sessionID=/^ses_[A-Za-z0-9_-]{1,128}$/;
const messageID=/^msg_[A-Za-z0-9_-]{1,128}$/;
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const normalized=path=>process.platform==="win32"?normalize(path).toLowerCase():normalize(path);
const problem=(status,code)=>Object.assign(new Error(code),{status,code});
const malformed=()=>problem(502,"opencode_v2_invalid_response");
const unsupported=()=>problem(501,"opencode_v2_unsupported");
const missing=()=>problem(404,"opencode_v2_session_not_found");
const bad=()=>problem(400,"opencode_v2_invalid_request");
const routeQueries=(query,expected)=>{
 for(const key of query.keys())if(!expected.includes(key)||query.getAll(key).length!==1)throw bad();
};
function fields(value,allowed){
 if(!object(value))throw bad();
 if(Object.keys(value).some(key=>!allowed.includes(key)))throw unsupported();
 return value;
}
const pairs=new Map([[400,["InvalidRequestError","opencode_v2_invalid_request"]],[404,["SessionNotFoundError","opencode_v2_session_not_found"]]]);
function result(reply,expected){
 if(reply?.status===expected)return reply.data;
 const pair=pairs.get(reply?.status);
 if(pair&&reply.data?._tag===pair[0])throw problem(reply.status,pair[1]);
 if(reply?.status===401||reply?.status===403)throw problem(reply.status,"opencode_v2_not_authorized");
 if(reply?.status===409)throw problem(409,"opencode_v2_conflict");
 throw malformed();
}
function rowShape(row){
 if(!object(row)||!sessionID.test(row.id)||typeof row.title!=="string"||!object(row.location)||
   typeof row.location.directory!=="string"||!isAbsolute(row.location.directory)||!object(row.time)||
   !Number.isSafeInteger(row.time.created)||!Number.isSafeInteger(row.time.updated)||
   (row.time.archived!=null&&(!Number.isSafeInteger(row.time.archived)||row.time.archived<0))||
   (row.parentID!==undefined&&(!sessionID.test(row.parentID)||row.parentID===row.id)))throw malformed();
 return {id:row.id,title:row.title,directory:row.location.directory,time:{created:row.time.created,updated:row.time.updated,...(row.time.archived==null?{}:{archived:row.time.archived})},...(row.parentID===undefined?{}:{parentID:row.parentID})};
}
function userMessage(row,id){
 if(!object(row)||row.sessionID!==id||!messageID.test(row.id)||!Number.isSafeInteger(row.time?.created))throw malformed();
 // Other message kinds and tool state require a dedicated adapter. Never show a partial transcript.
 if(row.type!=="user"||!object(row.payload)||typeof row.payload.text!=="string"||
   Object.entries(row.payload).some(([k,v])=>k!=="text"&&!(["files","agents","skills"].includes(k)&&Array.isArray(v)&&v.length===0)))throw unsupported();
 return {info:{id:row.id,sessionID:id,role:"user",time:{created:row.time.created}},parts:[{type:"text",text:row.payload.text}]};
}

export function createOpenCodeV2SessionAdapter({request,workspace,ownsSession,recordSession,isolatedExclusive=false,projectMessages,nativeWorkspace=workspace}={}){
 if(typeof request!=="function"||typeof ownsSession!=="function"||typeof recordSession!=="function"||
   typeof workspace!=="string"||!isAbsolute(workspace)||typeof nativeWorkspace!=="string"||!isAbsolute(nativeWorkspace))throw new TypeError("An engine request, workspace, and ownership callbacks are required");
 if(projectMessages!==undefined&&typeof projectMessages!=="function")throw new TypeError("Invalid transcript projection");
 const directory=normalized(workspace),nativeDirectory=normalized(nativeWorkspace);
 const scoped=row=>[directory,nativeDirectory].includes(normalized(row.directory));
 const outward=row=>({...row,directory:workspace});
 const fetchRoute=(path,method,body,timeout)=>request(path,{method,body,timeout});
 const itemPath=id=>"/api/session/"+encodeURIComponent(id);
 const allowed=async id=>await ownsSession(id)===true;
 async function checked(id,timeout){
   if(!await allowed(id))throw missing();
   const row=rowShape(result(await fetchRoute(itemPath(id),"GET",undefined,timeout),200)?.data);
   if(row.id!==id||!scoped(row)||!await allowed(id))throw missing();
   return outward(row);
 }
 async function collect(path,params,timeout,maxRows=10_000,allowLimit=false,projectRow){
   const rows=[],seen=new Set();
   for(let page=0;page<100;page++){
     const reply=result(await fetchRoute(path+"?"+params,"GET",undefined,timeout),200);
     if(!Array.isArray(reply?.data)||!object(reply.cursor)||!Object.hasOwn(reply.cursor,"next"))throw malformed();
     rows.push(...(projectRow?reply.data.flatMap(projectRow):reply.data));
     if(allowLimit&&rows.length>=maxRows)return rows.slice(0,maxRows);
     if(rows.length>maxRows)throw problem(502,"opencode_v2_pagination_incomplete");
     if(!reply.data.length||reply.cursor.next===null)return rows;
     const cursor=reply.cursor.next;
     if(typeof cursor!=="string"||!cursor.length||cursor.length>4096||seen.has(cursor))throw malformed();
     seen.add(cursor);params.delete("order");params.set("cursor",cursor);
   }
   throw problem(502,"opencode_v2_pagination_incomplete");
 }
 // Serialize calls within this adapter. In the lab an exclusive engine is also required for
 // create/staging/cascade delete (which must never race untrusted workers or another account).
 let tail=Promise.resolve();
 async function run(path,{method="GET",body,timeout}={}){
   if(typeof path!=="string"||!/^\/session(?:\/[A-Za-z0-9_/-]+)?(?:\?[^#]*)?$/.test(path))throw unsupported();
   const [base,q]=path.split("?",2),query=new URLSearchParams(q);
   const [,resource,id,part,...rest]=base.split("/");
   if(resource!=="session"||rest.length||(body!==undefined&&method==="GET"))throw unsupported();
   if(!id&&method==="GET"){
     routeQueries(query,[]);
     const rows=await collect("/api/session",new URLSearchParams({limit:"100",...(directory===nativeDirectory?{directory:workspace}:{})}),timeout);
     const output=[];
     for(const data of rows){const row=rowShape(data);if(scoped(row)&&await allowed(row.id))output.push(outward(row));}
     return output;
   }
   if(!id&&method==="POST"){
     routeQueries(query,[]);
     if(!isolatedExclusive)throw unsupported();
     const input=fields(body??{},["title","parentID"]);
     if(input.title!==undefined&&typeof input.title!=="string")throw bad();
     if(input.parentID!==undefined){if(!sessionID.test(input.parentID))throw bad();await checked(input.parentID,timeout);}
     const row=rowShape(result(await fetchRoute("/api/session","POST",{...input,location:{directory:nativeWorkspace}},timeout),200)?.data);
     if(normalized(row.directory)!==nativeDirectory||row.parentID!==input.parentID)throw malformed();
     await recordSession(row.id);
     if(!await allowed(row.id))throw missing();
     return outward(row);
   }
   if(id==="status"&&!part&&method==="GET"){
     routeQueries(query,[]);
     const active=result(await fetchRoute("/api/session/active","GET",undefined,timeout),200)?.data;
     if(!object(active))throw malformed();
     const visible={};
     for(const [key,val] of Object.entries(active)){
       if(!sessionID.test(key)||val?.type!=="running")throw malformed();
       if(await allowed(key)){
         try{await checked(key,timeout);}catch(error){if(error.code==="opencode_v2_session_not_found")continue;throw error;}
         visible[key]={type:"busy"};
       }
     }
     return visible;
   }
   if(!sessionID.test(id??""))throw unsupported();
   if(method==="GET"&&!part){routeQueries(query,[]);return checked(id,timeout);}
   if(method==="GET"&&(part==="message"||part==="children")){
     await checked(id,timeout);
     if(part==="children"){
       routeQueries(query,[]);
       const rows=await collect("/api/session",new URLSearchParams({limit:"100",parentID:id}),timeout);
       const output=[];
       for(const data of rows){const row=rowShape(data);if(scoped(row)&&row.parentID===id&&await allowed(row.id))output.push(outward(row));}
       return output;
     }
     routeQueries(query,["limit"]);
     const limit=query.has("limit")?Number(query.get("limit")):null;
     if(limit!==null&&(!/^[1-9]\d*$/.test(query.get("limit"))||!Number.isSafeInteger(limit)||limit>200))throw bad();
     const seenIDs=new Set();
     const projectRow=projectMessages?row=>{
       if(!object(row)||Object.hasOwn(row,"sessionID")&&row.sessionID!==id||typeof row.id!=="string"||
          !messageID.test(row.id)||seenIDs.has(row.id))throw malformed();
       seenIDs.add(row.id);
       if(row.type==="idle"){
         if(!Number.isSafeInteger(row.time?.created)||row.time.created<0||
            !["succeeded","failed","interrupted"].includes(row.outcome)||
            Object.keys(row).some(key=>!["id","time","type","outcome","sessionID","error","metadata"].includes(key)))throw malformed();
         return row.outcome==="failed"||row.outcome==="interrupted"?[{id:row.id,time:row.time,type:"turn-ended",outcome:row.outcome,sessionID:id}]:[];
       }
       if(row.type==="model-switched"){
         const reference=model=>object(model)&&Object.keys(model).every(key=>["id","providerID","variant"].includes(key))&&
           (!Object.hasOwn(model,"variant")||typeof model.variant==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(model.variant))&&
           [model.id,model.providerID].every(value=>typeof value==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(value));
         if(!Number.isSafeInteger(row.time?.created)||row.time.created<0||!reference(row.model)||
            row.previous!==undefined&&!reference(row.previous)||
            Object.keys(row).some(key=>!["id","time","type","model","previous","sessionID"].includes(key)))throw malformed();
         return [];
       }
       return [{...row,sessionID:id}];
     }:undefined;
     const rows=await collect(itemPath(id)+"/message",new URLSearchParams({limit:String(limit??100),order:limit===null?"asc":"desc"}),timeout,limit??10000,limit!==null,projectRow);
     if(!await allowed(id))throw missing();
     const ordered=limit===null?rows:rows.reverse();
     // Check the native identity before letting a projection read row content.
     if(ordered.some(row=>!object(row)||row.sessionID!==id||typeof row.id!=="string"||!messageID.test(row.id)))throw malformed();
     if(!projectMessages)return ordered.map(row=>userMessage(row,id));
     const projected=projectMessages(ordered,{sessionId:id});
     if(!Array.isArray(projected))throw malformed();
     return projected;
   }
   routeQueries(query,[]);
   if(!part&&method==="PATCH"){
     const input=fields(body,["title"]);
     if(typeof input.title!=="string")throw bad();
     await checked(id,timeout);
     result(await fetchRoute(itemPath(id),"PATCH",{title:input.title},timeout),204);
     const updated=await checked(id,timeout);
     if(updated.title!==input.title)throw malformed();
     return updated;
   }
   if(!part&&method==="DELETE"){
     if(!isolatedExclusive||body!==undefined)throw unsupported();
     await checked(id,timeout);
     // V2 deletes descendants too. Refuse even a caller-owned parent with children so no
     // adapter call implicitly removes other conversations.
     const rows=result(await fetchRoute("/api/session?"+new URLSearchParams({limit:"1",parentID:id}),"GET",undefined,timeout),200)?.data;
     if(!Array.isArray(rows))throw malformed();
     if(rows.length)throw problem(409,"opencode_v2_session_has_children");
     if(!await allowed(id))throw missing();
     result(await fetchRoute(itemPath(id),"DELETE",undefined,timeout),204);
     return true;
   }
   if(part==="abort"&&method==="POST"){
     fields(body??{},[]);
     await checked(id,timeout);
     const data=result(await fetchRoute(itemPath(id)+"/interrupt","POST",undefined,timeout),200);
     if(typeof data?.interrupted!=="boolean")throw malformed();
     return data.interrupted;
   }
   // Active prompts require native permissions, provider/model, tool isolation, event and
   // billing compatibility. Do not equate queued input with a successful legacy prompt.
   throw unsupported();
 }
 const enqueue=operation=>{const task=tail.then(operation);tail=task.catch(()=>{});return task;};
 return Object.freeze({
   call:(path,options)=>enqueue(()=>run(path,options)),
   // Explicitly separate fixture-only no-dispatch queue entry from all legacy prompt methods.
   stageFixtureText:(id,text)=>enqueue(async()=>{
     if(!isolatedExclusive)throw unsupported();
     if(!sessionID.test(id??"")||typeof text!=="string"||!text.trim()||text.length>4096)throw bad();
     await checked(id);
     const staged=result(await fetchRoute(itemPath(id)+"/prompt","POST",{text,resume:false}),200)?.data;
     if(staged?.sessionID!==id||!messageID.test(staged?.id??"")||staged?.type!=="user"||staged?.payload?.text!==text)throw malformed();
     if(!await allowed(id))throw missing();
     return {id:staged.id,sessionID:id,queued:true};
   }),
 });
}

