import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {constants} from "node:fs";
import {lstat,mkdir,open,readdir,realpath,rename,rm} from "node:fs/promises";
import {dirname,extname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {readPrivate,writePrivate} from "./account.mjs";

const schema=1;
export const auraCheckpointLimits=Object.freeze({files:16,fileBytes:262144,totalBytes:1048576});
const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest=/^[0-9a-f]{64}$/;
const sourceExt=new Set(".js .jsx .mjs .cjs .ts .tsx .mts .cts .py .rs .go .java .kt .kts .cs .swift .c .cc .cpp .h .hpp .php .rb .scala .lua .r .vue .svelte .html .htm .css .scss .sass .less .svg .md .mdx .rst .txt .json .jsonc .yaml .yml .toml .xml .gradle .graphql .sql".split(" "));
const blockedName=/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)|(?:^|[-_.])(?:credentials?|secrets?|tokens?|localsettings|keychains?|private|id_rsa|id_dsa|id_ecdsa|id_ed25519|pgpass|passwd|htpasswd|auth|oauth|env|keystore|netrc|npmrc)(?:[._-]|$)/i;
const obviousSecret=/-----BEGIN [^\r\n-]*(?:PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:ghp_|github_pat_|gho_|ghs_|sk-|hae_|paasta_|xox[baprs]-)[A-Za-z0-9_-]{18,}|\bAIza[A-Za-z0-9_-]{30,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}|(?:^|[\s"',{])(password|passwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'$\r\n]{8,}["']/im;
const instances=new Map();
const decoder=new TextDecoder("utf-8",{fatal:true});
const hash=value=>createHash("sha256").update(value).digest("hex");
const fold=value=>process.platform==="win32"?value.toLowerCase():value;
const same=(a,b)=>fold(a)===fold(b);
const pathId=value=>fold(value.normalize("NFC"));
const denied=(message="این مسیر برای نقطهٔ بازگشت مجاز نیست.",code="denied")=>Object.assign(new Error(message),{code,status:code==="missing"?404:code==="stale"?409:400});
const comparable=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.mode===b.mode;
const fingerprint=s=>[s.dev,s.ino,s.nlink,s.size,s.mtimeNs,s.ctimeNs,s.mode].map(String);
function locked(key,work){
  const next=(instances.get(key)||Promise.resolve()).catch(()=>{}).then(work);
  instances.set(key,next);
  return next.finally(()=>{if(instances.get(key)===next)instances.delete(key);});
}
function contains(root,value){
  const rem=relative(root,value);
  return rem!==""&&!isAbsolute(rem)&&rem!==".."&&!rem.startsWith(".."+sep);
}
function filePath(value){
  if(typeof value!=="string"||!value||value.length>240||value!==value.normalize("NFC")||/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value))
    throw denied();
  const parts=value.replaceAll("\\","/").split("/");
  if(parts.length>18||parts.some(part=>!part||part.startsWith(".")||/[. ]$/.test(part)||blockedName.test(part)))throw denied();
  if(!sourceExt.has(extname(parts.at(-1)).toLowerCase()))throw denied("فقط فایل متنی پروژه با نوع شناخته‌شده ثبت می‌شود.");
  return parts.join("/");
}
function requireClean(bytes){
  let text;
  try{text=decoder.decode(bytes);}catch{throw denied("محتوای فایل، متن UTF-8 معتبر نیست.");}
  if(text.includes("\x00")||obviousSecret.test(text))throw denied("فایل باینری یا دارای الگوی اطلاعات محرمانه است.");
}
async function rawStat(path){
  try{return await lstat(path,{bigint:true});}
  catch(error){if(error.code==="ENOENT")throw denied("فایل دیگر در پروژه وجود ندارد.","missing");throw denied("مسیر فایل قابل بررسی نیست.");}
}
async function exactDirectory(path){
  const stat=await rawStat(path);
  if(!stat.isDirectory()||stat.isSymbolicLink()||!same(await realpath(path).catch(()=>""),path))throw denied("پوشهٔ پیوندی برای نقطهٔ بازگشت مجاز نیست.");
  return stat;
}
async function ensureDirectory(path){
  try{return await exactDirectory(path);}
  catch(error){
    if(error.code!=="missing")throw error;
    const parent=dirname(path);if(parent===path)throw error;
    await ensureDirectory(parent);
    await mkdir(path,{mode:0o700}).catch(error=>{if(error.code!=="EEXIST")throw error;});
    return exactDirectory(path);
  }
}
async function inspect(root,logical){
  await exactDirectory(root);
  const parts=logical.split("/");
  let parent=root;
  for(const segment of parts.slice(0,-1)){parent=join(parent,segment);await exactDirectory(parent);}
  const full=join(parent,parts.at(-1));
  if(!contains(root,full))throw denied();
  const stat=await rawStat(full);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||!same(await realpath(full).catch(()=>""),full))throw denied("پیوند، فایل اشتراکی و فایل غیرعادی مجاز نیست.");
  if(stat.size>BigInt(auraCheckpointLimits.fileBytes))throw denied("این فایل برای نقطهٔ بازگشت بزرگ است.");
  return {full,parent,stat};
}
async function readFileSafe(root,logical){
  const item=await inspect(root,logical);
  let handle;
  try{
    handle=await open(item.full,constants.O_RDONLY|(process.platform==="win32"?0:constants.O_NOFOLLOW||0));
    const before=await handle.stat({bigint:true});
    if(!before.isFile()||!comparable(item.stat,before))throw denied("فایل هم‌زمان عوض شده است.","stale");
    const again=await inspect(root,logical);
    if(!comparable(again.stat,before))throw denied("فایل هم‌زمان عوض شده است.","stale");
    const bytes=Buffer.alloc(Number(before.size));let read=0;
    while(read<bytes.length){
      const step=await handle.read(bytes,read,bytes.length-read,read);
      if(!step.bytesRead)throw denied("اندازهٔ فایل عوض شده است.","stale");
      read+=step.bytesRead;
    }
    const after=await handle.stat({bigint:true}),last=await inspect(root,logical);
    if(!comparable(after,before)||!comparable(last.stat,before))throw denied("فایل هم‌زمان عوض شده است.","stale");
    requireClean(bytes);
    return {...item,bytes,digest:hash(bytes)};
  }catch(error){if(error.status)throw error;throw denied("خواندن ایمن فایل ممکن نبود.");}
  finally{await handle?.close().catch(()=>{});}
}
function metadata(snapshot){
  return {id:snapshot.id,createdAt:snapshot.createdAt,kind:snapshot.kind,files:snapshot.files.map(({path,size,digest})=>({path,size,digest}))};
}
function signedPreview(key,scope,id,path,dig,current){
  return createHmac("sha256",key).update(JSON.stringify([scope,id,path,dig,current.digest,fingerprint(current.stat)])).digest("hex");
}
function catalogueRow(row){
  if(typeof row?.id!=="string"||!uid.test(row.id)||!Number.isSafeInteger(row.createdAt)||
    !["manual","pre-restore"].includes(row.kind)||!Array.isArray(row.files)||!row.files.length||row.files.length>auraCheckpointLimits.files)
    throw denied("فهرست نقاط بازگشت معتبر نیست.");
  const files=row.files.map(entry=>{
    if(filePath(entry?.path)!==entry.path||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>auraCheckpointLimits.fileBytes||
       typeof entry.digest!=="string"||!digest.test(entry.digest))throw denied("فهرست نقاط بازگشت معتبر نیست.");
    return {path:entry.path,size:entry.size,digest:entry.digest};
  });
  return {id:row.id,createdAt:row.createdAt,kind:row.kind,files};
}
function validateSnapshot(doc,id){
  if(doc?.version!==schema||doc.id!==id||!Number.isSafeInteger(doc.createdAt)||!["manual","pre-restore"].includes(doc.kind)||
     !Array.isArray(doc.files)||!doc.files.length||doc.files.length>auraCheckpointLimits.files)
    throw denied("ساختار نسخهٔ ذخیره‌شده معتبر نیست.");
  let total=0; const paths=new Set();
  for(const entry of doc.files){
    if(filePath(entry?.path)!==entry.path||paths.has(pathId(entry.path))||!Number.isSafeInteger(entry.size)||entry.size<0||
       entry.size>auraCheckpointLimits.fileBytes||!digest.test(entry.digest||"")||
       typeof entry.content!=="string"||entry.content.length!==Math.ceil(entry.size/3)*4)throw denied("ساختار فایل ذخیره‌شده معتبر نیست.");
    const bytes=Buffer.from(entry.content,"base64");
    if(bytes.length!==entry.size||hash(bytes)!==entry.digest)throw denied("اثر انگشت فایل ذخیره‌شده تطبیق ندارد.");
    requireClean(bytes);paths.add(pathId(entry.path));total+=entry.size;
    if(total>auraCheckpointLimits.totalBytes)throw denied("اندازهٔ نقطهٔ بازگشت از سقف مجاز فراتر است.");
  }
  return doc;
}

export class AuraCheckpoints{
  #previewKey=randomBytes(32);
  #catalogues=new Map();
  constructor({workspace,directory,clock=Date.now}={}){
    if(typeof workspace!=="string"||!workspace||typeof directory!=="string"||!directory)throw denied();
    this.workspace=resolve(workspace);
    this.directory=resolve(directory);
    if(same(this.workspace,this.directory)||contains(this.workspace,this.directory))throw denied("محل خصوصی نسخه‌ها باید بیرون از پروژه باشد.");
    this.clock=clock;
  }
  #scope(tenant){
    if(typeof tenant!=="string"||!tenant||tenant.length>8192)throw denied("دامنهٔ حساب معتبر نیست.");
    return join(this.directory,hash(JSON.stringify([fold(this.workspace),tenant])));
  }
  async #validateScope(scope,create=false){
    try{
      if(create)await ensureDirectory(this.directory);
      else await exactDirectory(this.directory);
      if(create)await mkdir(scope,{mode:0o700}).catch(error=>{if(error.code!=="EEXIST")throw error;});
      await exactDirectory(scope);
      return true;
    }catch(error){
      if(!create&&error.code==="missing")return false;
      throw error;
    }
  }
  async #load(scope,id){
    if(typeof id!=="string"||!uid.test(id))throw denied("شناسهٔ نقطهٔ بازگشت معتبر نیست.");
    if(!await this.#validateScope(scope))throw denied("نقطهٔ بازگشت پیدا نشد.","missing");
    const file=join(scope,id+".json");
    const stat=await rawStat(file);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||!same(await realpath(file).catch(()=>""),file)||stat.size>2097152n)
      throw denied("نقطهٔ بازگشت معتبر نیست.");
    return validateSnapshot(await readPrivate(file),id);
  }
  async #save(scope,kind,files){
    const doc={version:schema,id:randomUUID(),createdAt:this.clock(),kind,files:files.map(({path,bytes,digest})=>({path,size:bytes.length,digest,content:bytes.toString("base64")}))};
    validateSnapshot(doc,doc.id);
    await this.#validateScope(scope,true);
    await writePrivate(join(scope,doc.id+".json"),doc);
    // Snapshot is the source of truth. If advisory catalogue refresh fails, it
    // remains addressable by ID and the next list repairs only unindexed IDs.
    await this.#catalogue(scope,metadata(doc)).catch(()=>{});
    return doc;
  }
  async capture({tenant,files}={}){
    const scope=this.#scope(tenant);
    if(!Array.isArray(files)||!files.length||files.length>auraCheckpointLimits.files)throw denied("فایل‌های نقطهٔ بازگشت را جداگانه انتخاب کنید.");
    const paths=files.map(filePath);
    if(new Set(paths.map(pathId)).size!==paths.length)throw denied("یک فایل دوبار انتخاب شده است.");
    return locked(fold(this.workspace),async()=>{
      const selected=[];let total=0;
      for(const path of paths){
        const data=await readFileSafe(this.workspace,path);
        total+=data.bytes.length;
        if(total>auraCheckpointLimits.totalBytes)throw denied("حجم فایل‌های انتخابی از سقف نقطهٔ بازگشت فراتر است.");
        selected.push({path,...data});
      }
      return metadata(await this.#save(scope,"manual",selected));
    });
  }
  async #catalogue(scope,newEntry=null){
    const file=join(scope,"metadata.json"),stat=await rawStat(file).catch(error=>error.code==="missing"?null:Promise.reject(error));
    if(stat&&(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||!same(await realpath(file).catch(()=>""),file)))
      throw denied("فهرست خصوصی نقاط بازگشت معتبر نیست.");
    const cached=this.#catalogues.get(scope);let rows=[];
    if(stat&&cached&&comparable(stat,cached.stat))rows=cached.rows;
    else if(stat&&stat.size<=8388608n){
      const payload=await readPrivate(file).catch(()=>null);
      if(payload?.version===schema&&Array.isArray(payload.rows)){
        rows=payload.rows.flatMap(row=>{try{return [catalogueRow(row)];}catch{return [];}});
      }
    }
    const ids=new Set((await readdir(scope)).filter(name=>name.endsWith(".json")&&uid.test(name.slice(0,-5))).map(name=>name.slice(0,-5)));
    const found=new Map(rows.filter(row=>ids.has(row.id)).map(row=>[row.id,row]));
    if(newEntry&&ids.has(newEntry.id))found.set(newEntry.id,newEntry);
    const missing=[...ids].filter(id=>!found.has(id));
    for(let i=0;i<missing.length;i+=3){
      const results=await Promise.all(missing.slice(i,i+3).map(async id=>{try{return metadata(await this.#load(scope,id));}catch{return null;}}));
      for(const row of results)if(row)found.set(row.id,row);
    }
    const next=[...found.values()].sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id));
    if(!stat||newEntry||next.length!==rows.length||missing.length&&next.length>0&&JSON.stringify(next)!==JSON.stringify(rows)){
      await writePrivate(file,{version:schema,rows:next});
      const saved=await rawStat(file);this.#remember(scope,saved,next);
    }else this.#remember(scope,stat,next);
    return structuredClone(next);
  }
  #remember(scope,stat,rows){
    if(this.#catalogues.size>=16&&!this.#catalogues.has(scope))this.#catalogues.delete(this.#catalogues.keys().next().value);
    this.#catalogues.set(scope,{stat,rows});
  }
  async list({tenant}={}){
    const scope=this.#scope(tenant);
    return locked(fold(this.workspace),async()=>{
      if(!await this.#validateScope(scope))return [];
      return this.#catalogue(scope);
    });
  }
  async preview({tenant,id}={}){
    const scope=this.#scope(tenant);
    return locked(fold(this.workspace),async()=>{
      const doc=await this.#load(scope,id);
      const files=[];
      for(const entry of doc.files){
        let status,current=null;
        try{current=await readFileSafe(this.workspace,entry.path);status=current.digest===entry.digest?"unchanged":"changed";}
        catch(error){status=error.code==="missing"?"missing":error.code==="stale"?"stale":"blocked";}
        const canRestore=status==="changed";
        files.push({path:entry.path,status,size:entry.size,snapshotDigest:entry.digest,currentDigest:current?.digest??null,
          canRestore,previewDigest:canRestore?signedPreview(this.#previewKey,scope,id,entry.path,entry.digest,current):null});
      }
      return {id,createdAt:doc.createdAt,files};
    });
  }
  async restore({tenant,id,path,previewDigest,confirm}={}){
    if(confirm!==true||typeof previewDigest!=="string"||!digest.test(previewDigest))throw denied("بازگردانی به پیش‌نمایش و تأیید صریح نیاز دارد.");
    const logical=filePath(path),scope=this.#scope(tenant);
    return locked(fold(this.workspace),async()=>{
      const doc=await this.#load(scope,id),entry=doc.files.find(file=>file.path===logical);
      if(!entry)throw denied("فایل در این نقطهٔ بازگشت ثبت نشده است.");
      const current=await readFileSafe(this.workspace,logical);
      const matching=signedPreview(this.#previewKey,scope,id,logical,entry.digest,current);
      if(current.digest===entry.digest||!timingSafeEqual(Buffer.from(matching,"hex"),Buffer.from(previewDigest,"hex")))
        throw denied("فایل از زمان پیش‌نمایش تغییر کرده است؛ پیش‌نمایش را دوباره بگیرید.","stale");
      const backup=await this.#save(scope,"pre-restore",[{path:logical,bytes:current.bytes,digest:current.digest}]);
      const temp=join(dirname(current.full),".paasta-restore-"+randomUUID()+".tmp");let handle,tempStat,renamed=false;
      try{
        const before=await readFileSafe(this.workspace,logical);
        if(!comparable(before.stat,current.stat)||before.digest!==current.digest)throw denied("فایل در حین آماده‌سازی تغییر کرد.","stale");
        handle=await open(temp,"wx",Number(current.stat.mode&511n));
        tempStat=await handle.stat({bigint:true});
        await handle.writeFile(Buffer.from(entry.content,"base64"));await handle.sync();
        tempStat=await handle.stat({bigint:true});await handle.close();handle=null;
        const final=await readFileSafe(this.workspace,logical);
        if(!comparable(final.stat,current.stat)||final.digest!==current.digest)throw denied("فایل در حین آماده‌سازی تغییر کرد.","stale");
        const checkedTemp=await rawStat(temp);
        if(!checkedTemp.isFile()||checkedTemp.isSymbolicLink()||!comparable(checkedTemp,tempStat)||
           !same(await realpath(temp).catch(()=>""),temp))throw denied("فایل موقت بازگردانی تغییر کرده است.","stale");
        await rename(temp,final.full);renamed=true;
        // Keep the before-image even if any later verification or request handling fails.
        return {restored:true,path:logical,backupId:backup.id};
      }catch(error){
        if(error.status)throw error;
        throw denied("جایگزینی ایمن فایل کامل نشد.");
      }finally{
        if(handle)await handle.close().catch(()=>{});
        if(!renamed&&tempStat&&await exactDirectory(current.parent).catch(()=>null)){
          const existing=await rawStat(temp).catch(()=>null);
          if(existing?.isFile()&&!existing.isSymbolicLink()&&existing.dev===tempStat.dev&&existing.ino===tempStat.ino)
            await rm(temp,{force:true}).catch(()=>{});
        }
      }
    });
  }
}

