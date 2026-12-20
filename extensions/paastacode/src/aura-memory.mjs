import {createHash,randomUUID} from "node:crypto";
import {lstat,mkdir,realpath} from "node:fs/promises";
import {dirname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {readPrivate,writePrivate} from "./account.mjs";

export const auraMemoryVersion=1;
export const auraMemoryLimits=Object.freeze({records:120,title:140,content:2400,provenance:400,key:140,audit:240});
export const auraMemoryTypes=Object.freeze(["working","episodic","semantic","decision","procedural"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sessionPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const secret=/-----BEGIN [^\r\n-]*(?:PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:ghp_|github_pat_|gho_|ghs_|sk-|hae_|paasta_|xox[baprs]-)[A-Za-z0-9_-]{18,}|\bAIza[A-Za-z0-9_-]{30,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}|(?:^|[\s"',{])(password|passwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'$\r\n]{8,}["']|\bBearer\s+[A-Za-z0-9_.=+\/-]{16,}/im;
const control=/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const invalid=()=>error("درخواست حافظهٔ پروژه معتبر نیست.");
const conflicts=()=>error("حافظهٔ پروژه تغییر کرده است. فهرست را دوباره بگیرید.",409);
const hash=value=>createHash("sha256").update(value).digest("hex");
const fold=value=>process.platform==="win32"?value.toLowerCase():value;
const same=(a,b)=>fold(a)===fold(b);
const queues=new Map();
function serial(file,work){
  const job=(queues.get(file)||Promise.resolve()).catch(()=>{}).then(work);
  queues.set(file,job);
  return job.finally(()=>{if(queues.get(file)===job)queues.delete(file);});
}
function contains(root,value){
  const rel=relative(root,value);
  return rel!==""&&rel!==".."&&!rel.startsWith(".."+sep)&&!isAbsolute(rel);
}
async function checkFolder(path,create=false){
  let stat;
  try{stat=await lstat(path,{bigint:true});}
  catch(cause){
    if(cause.code!=="ENOENT")throw cause;
    if(!create)return false;
    const parent=dirname(path);if(parent===path)throw cause;
    await checkFolder(parent,true);
    await mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=="EEXIST")throw e;});
    stat=await lstat(path,{bigint:true});
  }
  if(!stat.isDirectory()||stat.isSymbolicLink()||!same(await realpath(path).catch(()=>""),path))throw error("پوشهٔ خصوصی حافظه معتبر نیست.");
  return true;
}
const fingerprint=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(":");
const basic=value=>value.normalize("NFKC").toLowerCase().replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d]/g," ")
  .replace(/\p{M}|ـ/gu,"").replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>="۰"?1776:1632))).trim();
const tokens=value=>basic(value).match(/[\p{L}\p{N}]+/gu)||[];
const canonicalKey=value=>tokens(value).join("-").slice(0,auraMemoryLimits.key).replace(/-+$/,"");
function text(value,max,{optional=false,single=false}={}){
  if(value==null&&optional)return "";
  if(typeof value!=="string"||value.length>max)throw invalid();
  const actual=value.replace(/\r\n/g,"\n").trim();
  if((!actual&&!optional)||control.test(actual)||single&&actual.includes("\n"))throw invalid();
  if(secret.test(actual))throw error("این یادداشت الگوی یک کلید یا راز را دارد و ذخیره نشد.");
  return actual;
}
function scopeOf(scope,sessionId){
  scope??="project";
  if(scope==="session"&&typeof sessionId==="string"&&sessionPattern.test(sessionId))return {scope,sessionId};
  if(scope==="project"&&sessionId==null)return {scope,sessionId:null};
  throw invalid();
}
const atScope=(item,scope)=>item.scope===scope.scope&&item.sessionId===scope.sessionId;
const archived=(item,now)=>item.supersededBy!==null||(item.expiresAt!==null&&item.expiresAt<=now);
function status(item,now){return item.supersededBy!==null?"superseded":item.expiresAt!==null&&item.expiresAt<=now?"expired":"active";}
function publicRecord(item,now){return {...item,status:status(item,now)};}
function normalizeExpiry(value,now){
  if(value==null||value==="")return null;
  if(typeof value==="string"&&!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value))throw invalid();
  const date=typeof value==="string"?Date.parse(value):value;
  if(!integer(date)||date<=now||date>8640000000000000)throw error("تاریخ انقضای یادداشت باید در آینده باشد.");
  return date;
}
function validatedRecord(entry){
  if(!entry||typeof entry.id!=="string"||!uuid.test(entry.id)||!auraMemoryTypes.includes(entry.type)||
     typeof entry.key!=="string"||!entry.key||canonicalKey(entry.key)!==entry.key||entry.source!=="user-approved"||
     entry.confidence!=="user-reported"||!integer(entry.createdAt)||!integer(entry.updatedAt)||
     (entry.expiresAt!==null&&!integer(entry.expiresAt))||
     [entry.supersedes,entry.supersededBy].some(id=>id!==null&&(typeof id!=="string"||!uuid.test(id))))throw invalid();
  const scope=scopeOf(entry.scope,entry.sessionId);
  return {id:entry.id,...scope,type:entry.type,key:entry.key,
    title:text(entry.title,auraMemoryLimits.title,{single:true}),content:text(entry.content,auraMemoryLimits.content),
    provenance:text(entry.provenance,auraMemoryLimits.provenance,{optional:true}),source:"user-approved",confidence:"user-reported",
    createdAt:entry.createdAt,updatedAt:entry.updatedAt,expiresAt:entry.expiresAt,supersedes:entry.supersedes,supersededBy:entry.supersededBy};
}
function loadDoc(value,scopeKey){
  if(value?.version!==auraMemoryVersion||value.scopeKey!==scopeKey||!integer(value.revision)||!Array.isArray(value.records)||
    value.records.length>auraMemoryLimits.records||!Array.isArray(value.audit)||value.audit.length>auraMemoryLimits.audit)
    throw error("نسخه یا دامنهٔ دفتر حافظه معتبر نیست.");
  const records=value.records.map(validatedRecord);
  const ids=new Set(records.map(item=>item.id));if(ids.size!==records.length)throw invalid();
  const audit=value.audit.map(item=>{
    if(!item||!["added","superseded","removed"].includes(item.action)||!integer(item.at)||!integer(item.revision)||
       typeof item.id!=="string"||!uuid.test(item.id))throw invalid();
    return {action:item.action,at:item.at,id:item.id,revision:item.revision};
  });
  return {version:auraMemoryVersion,scopeKey,revision:value.revision,records,audit};
}
function recordEvent(doc,action,id,now){
  doc.audit.push({action,id,at:now,revision:doc.revision});
  if(doc.audit.length>auraMemoryLimits.audit)doc.audit.splice(0,doc.audit.length-auraMemoryLimits.audit);
}
function rank(entry,requested){
  const title=new Set(tokens(entry.title)),content=new Set(tokens(entry.content)),key=new Set(tokens(entry.key)),provenance=new Set(tokens(entry.provenance));
  return requested.reduce((total,word)=>total+(title.has(word)?8:key.has(word)?6:content.has(word)?3:provenance.has(word)?1:0),0);
}
export class AuraMemory{
  #hot=new Map();
  constructor({workspace,directory,clock=Date.now}={}){
    if(typeof workspace!=="string"||!workspace||typeof directory!=="string"||!directory)throw invalid();
    this.workspace=resolve(workspace);this.directory=resolve(directory);this.clock=clock;
    if(same(this.workspace,this.directory)||contains(this.workspace,this.directory))throw error("حافظه باید در فضای خصوصی خارج از پوشهٔ پروژه ذخیره شود.");
  }
  #binding(tenant){
    if(typeof tenant!=="string"||!tenant||tenant.length>8192)throw invalid();
    const scopeKey=hash(JSON.stringify([fold(this.workspace),tenant]));
    return {scopeKey,file:join(this.directory,scopeKey+".json")};
  }
  #remember(file,key,value){
    if(this.#hot.size>=16&&!this.#hot.has(file))this.#hot.delete(this.#hot.keys().next().value);
    this.#hot.set(file,{key,value:structuredClone(value)});
  }
  async #load(binding){
    const empty={version:auraMemoryVersion,scopeKey:binding.scopeKey,revision:0,records:[],audit:[]};
    if(!await checkFolder(this.directory))return empty;
    let stat;try{stat=await lstat(binding.file,{bigint:true});}catch(e){if(e.code==="ENOENT")return empty;throw e;}
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>4194304n||!same(await realpath(binding.file).catch(()=>""),binding.file))
      throw error("دفتر خصوصی حافظه معتبر نیست.");
    const key=fingerprint(stat),hot=this.#hot.get(binding.file);
    if(hot?.key===key)return structuredClone(hot.value);
    const value=loadDoc(await readPrivate(binding.file),binding.scopeKey);
    this.#remember(binding.file,key,value);return value;
  }
  async #save(binding,value){
    await checkFolder(this.directory,true);
    const secured=loadDoc(value,binding.scopeKey);
    await writePrivate(binding.file,secured);
    const stat=await lstat(binding.file,{bigint:true});
    this.#remember(binding.file,fingerprint(stat),secured);
  }
  async list({tenant,query="",type,scope,sessionId,includeArchived=false,limit=40}={}){
    const selection=scopeOf(scope,sessionId),binding=this.#binding(tenant);
    if((type!=null&&!auraMemoryTypes.includes(type))||!integer(limit)||limit<1||limit>auraMemoryLimits.records||typeof includeArchived!=="boolean")throw invalid();
    const requested=[...new Set(tokens(text(query,240,{optional:true})))];
    return serial(binding.file,async()=>{
      const doc=await this.#load(binding),now=this.clock(),scoped=doc.records.filter(item=>atScope(item,selection));
      const active=scoped.filter(item=>!archived(item,now)).length;
      const matches=scoped.filter(item=>(includeArchived||!archived(item,now))&&(type==null||item.type===type))
        .map(item=>({item,rank:rank(item,requested)})).filter(item=>!requested.length||item.rank>0)
        .sort((a,b)=>b.rank-a.rank||b.item.updatedAt-a.item.updatedAt||a.item.id.localeCompare(b.item.id));
      return {revision:doc.revision,records:matches.slice(0,limit).map(({item})=>publicRecord(item,now)),
        counts:{matched:matches.length,active,archived:scoped.length-active,stored:doc.records.length},limits:auraMemoryLimits};
    });
  }
  async add({tenant,expectedRevision,approved,record}={}){
    if(approved!==true||!integer(expectedRevision)||!record||typeof record!=="object"||Array.isArray(record))throw error("ذخیرهٔ یادداشت به تأیید صریح و نسخهٔ جاری نیاز دارد.");
    const binding=this.#binding(tenant),selection=scopeOf(record.scope,record.sessionId);
    if(!auraMemoryTypes.includes(record.type))throw invalid();
    const title=text(record.title,auraMemoryLimits.title,{single:true}),content=text(record.content,auraMemoryLimits.content),provenance=text(record.provenance,auraMemoryLimits.provenance,{optional:true}),
      key=canonicalKey(record.key===undefined?title:text(record.key,auraMemoryLimits.key,{single:true})),replacement=record.supersedes??null;
    if(!key||(replacement!==null&&(typeof replacement!=="string"||!uuid.test(replacement))))throw invalid();
    return serial(binding.file,async()=>{
      const doc=await this.#load(binding),now=this.clock();
      if(doc.revision!==expectedRevision)throw conflicts();
      const expiresAt=normalizeExpiry(record.expiresAt,now),active=doc.records.filter(item=>atScope(item,selection)&&!archived(item,now));
      const existing=active.find(item=>item.key===key);
      if(existing&&existing.type===record.type&&existing.title===title&&existing.content===content&&existing.provenance===provenance&&existing.expiresAt===expiresAt&&!replacement)
        return {revision:doc.revision,record:publicRecord(existing,now),reused:true};
      if(existing&&existing.id!==replacement)throw error("برای این عنوان یا کلید قبلاً یادداشت فعال هست؛ نسخهٔ قبلی را صریحاً جایگزین کنید.",409);
      const previous=replacement?doc.records.find(item=>item.id===replacement&&atScope(item,selection)&&item.supersededBy===null):null;
      if(replacement&&(!previous||previous.key!==key))throw error("نسخهٔ انتخاب‌شده برای جایگزینی با دامنه و کلید یادداشت یکسان نیست.",409);
      if(doc.records.length>=auraMemoryLimits.records)throw error("دفتر حافظه پر است؛ ابتدا یادداشت‌هایی را که دیگر لازم نیستند مرور و حذف کنید.",409);
      const item={id:randomUUID(),...selection,type:record.type,key,title,content,provenance,source:"user-approved",confidence:"user-reported",
        createdAt:now,updatedAt:now,expiresAt,supersedes:previous?.id??null,supersededBy:null};
      doc.revision++;
      if(previous){previous.supersededBy=item.id;previous.updatedAt=now;recordEvent(doc,"superseded",previous.id,now);}
      doc.records.push(item);recordEvent(doc,"added",item.id,now);
      await this.#save(binding,doc);
      return {revision:doc.revision,record:publicRecord(item,now),reused:false};
    });
  }
  async remove({tenant,id,expectedRevision,approved,scope,sessionId}={}){
    if(approved!==true||typeof id!=="string"||!uuid.test(id)||!integer(expectedRevision))throw error("حذف یادداشت به تأیید صریح و نسخهٔ جاری نیاز دارد.");
    const binding=this.#binding(tenant),selection=scopeOf(scope,sessionId);
    return serial(binding.file,async()=>{
      const doc=await this.#load(binding);
      if(doc.revision!==expectedRevision)throw conflicts();
      const index=doc.records.findIndex(item=>item.id===id&&atScope(item,selection));
      if(index===-1)throw error("یادداشت در این دامنه پیدا نشد.",404);
      doc.records.splice(index,1);doc.revision++;recordEvent(doc,"removed",id,this.clock());
      await this.#save(binding,doc);
      return {revision:doc.revision,removed:id};
    });
  }
  async export({tenant,approved}={}){
    if(approved!==true)throw error("خروجی همهٔ یادداشت‌های این پروژه به تأیید صریح نیاز دارد.");
    const binding=this.#binding(tenant);
    return serial(binding.file,async()=>{
      const doc=await this.#load(binding),now=this.clock();
      return {version:doc.version,revision:doc.revision,records:doc.records.map(item=>publicRecord(item,now)),audit:doc.audit.map(item=>({...item}))};
    });
  }
}

