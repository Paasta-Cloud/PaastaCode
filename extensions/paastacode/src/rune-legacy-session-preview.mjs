// Explicit local-only legacy transcript preview for staged Rune. Caller owns the
// native authentication and window scope; do not mount on a renderer/public server.
import {randomBytes} from "node:crypto";
import {isAbsolute,normalize} from "node:path";
const session=/^ses_[A-Za-z0-9]{1,120}$/;
const message=/^msg_[A-Za-z0-9_-]{1,128}$/;
const outer=/^\/api\/session\/(ses_[A-Za-z0-9]{1,120})(?:\/(message)(?:\/(msg_[A-Za-z0-9_-]{1,128}))?)?$/;
const cursorPattern=/^[A-Za-z0-9_-]{43}$/;
const index="/api/session?parentID=null&archived=false&order=desc&limit=500";
const maxRows=24,maxPage=160,maxSnapshots=4,ttl=60_000;
const pathnameKey=p=>process.platform==="win32"?normalize(p).toLowerCase():normalize(p);
const ntime=x=>Number.isSafeInteger(x)&&x>=0;
const control=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;
const credential=/\b(?:paasta(?:_ai)?_|sk-(?:proj-)?|github_pat_|gh[pousr]_)[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----|\bBearer\s+\S{16,}/i;
const unavailable=(status=404)=>({status,body:{_tag:"RunePreviewUnavailable"}});
const owner=state=>Number.isSafeInteger(state?.accountRevision)&&state.connected===true&&typeof state.account?.id==="string"&&
  state.account.id.length>0&&typeof state.account?.tenantId==="string"&&state.account.tenantId.length>0?
  JSON.stringify([state.accountRevision,state.account.id,state.account.tenantId]):null;

async function boundedJSON(response){
 if(!response.body||!/application\/json/i.test(response.headers.get("content-type")||""))return null;
 const chunks=[];let n=0;
 for await(const part of response.body){n+=part.length;if(n>768*1024)return null;chunks.push(part);}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function target(app){
 if(typeof app?.capability!=="string"||! /^[A-Za-z0-9_-]{20,128}$/.test(app.capability))throw TypeError("Paasta app capability is required");
 const u=new URL(app.url);
 if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||u.pathname!=="/"||u.username||u.password||u.search||u.hash)
   throw TypeError("The exact local Paasta app is required");
 return u.origin;
}
const currentText=part=>part?.type==="text"&&part.synthetic!==true&&part.projectionOnly!==true&&
 typeof part.text==="string"&&!control.test(part.text)&&!credential.test(part.text)&&Buffer.byteLength(part.text)<=24_000;
function projectedTail(body,id){
 if(!Array.isArray(body?.messages)||body.messages.length>maxRows||typeof body.complete!=="boolean")return null;
 const rows=[],ids=new Set();
 let omitted=false;
 for(const row of body.messages){
  const info=row?.info, time=info?.time, role=info?.role;
  if(!info||info.sessionID!==id||typeof info.id!=="string"||!message.test(info.id)||ids.has(info.id)||
     !ntime(time?.created)||!Array.isArray(row.parts))return null;
  ids.add(info.id);
  if(!["user","assistant"].includes(role)||info.projectionOnly||info.summary||info.error){
   omitted=true;continue;
  }
  const texts=row.parts.filter(currentText).map(p=>p.text);
  if(texts.length!==row.parts.length)omitted=true;
  const text=texts.join("\n\n");
  if(!text.trim()||Buffer.byteLength(text)>24_000){omitted=true;continue;}
  // Native parser uses top-level text for user messages, not payload.text.
  if(role==="user")rows.push({id:info.id,sessionID:id,type:"user",time:{created:time.created},text});
  else rows.push({id:info.id,sessionID:id,type:"assistant",time:{created:time.created,
    ...(ntime(time.completed)&&time.completed>=time.created?{completed:time.completed}:{})},
    content:[{type:"text",text}]});
 }
 return {rows:rows.reverse(),complete:body.complete&&!omitted};
}
function contract(method,url){
 if(method!=="GET"||!(url instanceof URL)||url.username||url.password||url.hash)return null;
 const hit=outer.exec(url.pathname);
 if(!hit)return null;
 const [,id,kind,mid]=hit;
 if(!kind||mid)return url.searchParams.size===0?{id,kind:mid?"message":"session",mid}:null;
 const params=url.searchParams;
 if(params.size!==2||params.getAll("limit").length!==1)return null;
 const raw=params.get("limit");
 if(!/^[1-9]\d{0,2}$/.test(raw)||Number(raw)>maxPage)return null;
 const next=params.get("cursor");
 if(params.getAll("cursor").length===1&&cursorPattern.test(next))return {id,kind:"page",limit:Number(raw),cursor:next};
 if(params.getAll("order").length===1&&params.get("order")==="desc")return {id,kind:"page",limit:Number(raw)};
 return null;
}
export function createRuneLegacySessionPreview({app,workspace,approvedSessions,isCurrent,clock=()=>performance.now()}={}){
 if(typeof workspace!=="string"||!isAbsolute(workspace)||typeof isCurrent!=="function"||typeof clock!=="function"||
  !Array.isArray(approvedSessions)||!approvedSessions.length||approvedSessions.length>32||
  approvedSessions.some(id=>typeof id!=="string"||!session.test(id)))throw TypeError("An approved staged transcript scope is required.");
 const origin=target(app),authorized=new Set(approvedSessions),key=pathnameKey(workspace),authorization="Bearer "+app.capability;
 const snapshots=new Map(),cursorMap=new Map(),abort=new AbortController();
 let closed=false,boundOwner=null,inflight=0;
 const current=()=>!closed&&isCurrent()===true;
 function purge(id){
  const snap=snapshots.get(id);
  if(snap){for(const token of snap.tokens.values())cursorMap.delete(token);snapshots.delete(id);}
 }
 function close(){closed=true;abort.abort();snapshots.clear();cursorMap.clear();}
 async function get(path,revision){
  if(!current())return null;
  const response=await fetch(origin+path,{method:"GET",redirect:"error",cache:"no-store",
   signal:AbortSignal.any([abort.signal,AbortSignal.timeout(7000)]),headers:{Authorization:authorization,
    ...(revision===undefined?{}:{"X-PaastaCode-Account":String(revision)})}});
  if(!response.ok){await response.body?.cancel().catch(()=>{});return null;}
  return current()?boundedJSON(response):null;
 }
 function matches(row,id){
  return row?.id===id&&typeof row.title==="string"&&row.title.trim()&&[...row.title].length<=256&&
   !control.test(row.title)&&!credential.test(row.title)&&typeof row.location?.directory==="string"&&
   isAbsolute(row.location.directory)&&pathnameKey(row.location.directory)===key&&
   ntime(row.time?.created)&&ntime(row.time?.updated)&&row.time.updated>=row.time.created&&row.time.archived==null&&row.parentID==null;
 }
 async function request({method,url}={}){
  const task=contract(method,url);
  if(!task)return null;  // Does not own this route.
  const {id,kind,mid,limit,cursor}=task;
  if(!current()||!authorized.has(id))return unavailable();
  if(inflight>=4)return unavailable(429);
  inflight++;
  try{
   const state=await get("/api/state"),who=owner(state),revision=state?.accountRevision;
   if(!who||boundOwner&&who!==boundOwner){close();return unavailable(409);}
   boundOwner=who;
   const list=await get(index,revision),found=Array.isArray(list?.data)?list.data.filter(row=>row?.id===id):[];
   if(found.length!==1||!matches(found[0],id)){purge(id);return unavailable();}
   const row=found[0],detail={id,title:row.title,location:{directory:workspace},time:{created:row.time.created,updated:row.time.updated}};
   let result;
   if(kind==="session")result={data:detail};
   else{
    for(const [sid,item] of snapshots)if(item.until<=clock())purge(sid);
    let snap=snapshots.get(id),offset=0;
    if(cursor){
     const binding=cursorMap.get(cursor);
     if(!binding||!snap||binding.id!==id||binding.snap!==snap||snap.revision!==revision||snap.updated!==row.time.updated)return unavailable(409);
     offset=binding.offset;
    }else if(!snap||snap.updated!==row.time.updated){
     purge(id);
     const projected=projectedTail(await get("/api/messages?id="+id+"&tail=1",revision),id);
     if(!projected)return unavailable(502);
     if(snapshots.size>=maxSnapshots)purge(snapshots.keys().next().value);
     snap={...projected,revision,updated:row.time.updated,until:clock()+ttl,tokens:new Map()};
     snapshots.set(id,snap);
    }
    if(kind==="message"){
     const found=snap.rows.find(row=>row.id===mid);
     if(!found)return unavailable();
     result={data:found,preview:{complete:snap.complete}};
    }else{
     const data=snap.rows.slice(offset,offset+limit),after=offset+data.length;
     let next=null;
     if(after<snap.rows.length){
      next=snap.tokens.get(after);
      if(!next){next=randomBytes(32).toString("base64url");snap.tokens.set(after,next);cursorMap.set(next,{id,snap,offset:after});}
     }
     result={data,cursor:{next},preview:{complete:snap.complete}};
    }
   }
   if(!current()||owner(await get("/api/state",revision))!==who){close();return unavailable(409);}
   return {status:200,body:result};
  }catch{return unavailable(503);}
  finally{inflight--;}
 }
 return Object.freeze({request,close});
}

