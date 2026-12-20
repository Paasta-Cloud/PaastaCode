import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm,readdir,open,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readPrivate,writePrivate} from './account.mjs';
import {publicMediaSnapshot} from './media-public-snapshot.mjs';
import {parseGenerationReceipt} from './aura-billing.mjs';

const BASE='https://console.paasta.cloud/api/ai/v1';
const CATALOG_PATHS=[['image','/images'],['video','/videos/models']];
const CATALOG_LINKS={image:'https://paasta.cloud/ai-api/image-api',video:'https://paasta.cloud/ai-api/video-api',console:'https://console.paasta.cloud/ai/keys'};
const MAX_IMAGE=24*1024*1024,MAX_VIDEO=120*1024*1024;
const MAX_JOBS=120, MAX_SAVED_IMAGES=250*1024*1024;
const ID=/^[\w.-]{8,100}$/u, MODEL=/^[A-Za-z0-9._:/-]{1,160}$/;
function fail(status,message){throw Object.assign(new Error(message),{status,publicMedia:true});}
const hash=v=>createHash('sha256').update(v).digest('hex');
const publicJob=j=>Object.fromEntries(['id','kind','model','status','createdAt','contentType','error','estimateToman','actualToman'].filter(k=>j[k]!==undefined).map(k=>[k,j[k]]));
const GENERATION_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses={queued:'queued',submitting:'queued',pending:'queued',in_progress:'running',running:'running',awaiting_usage:'running',completed:'succeeded',succeeded:'succeeded',failed:'failed',cancelled:'failed',canceled:'failed',unknown:'unknown'};
const values=(row,...keys)=>{for(const key of keys){let x=row[key];if(x && typeof x==='object'&&!Array.isArray(x))x=x.enum||x.values;if(Array.isArray(x))return x.filter(x=>['number','string'].includes(typeof x)).slice(0,40);}return [];};
function num(v){return (typeof v==='number'||typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v))&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;}
function metered(v){return ['pricing_unit','pricingUnit','billingUnit','billing_unit','unit','type'].some(k=>['video_token','token'].includes(String(v?.[k]||'').toLowerCase()));}
function tierAccept(t,key,value){return t[key]===undefined||t[key]===value||Array.isArray(t[key])&&value!==undefined&&t[key].includes(value);}
function rate(v){return num(v?.toman_per_second??v?.tomanPerSecond);}
function imageType(b){
  if(b.length>15&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(b.length>15&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(b.length>15&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
}
function parseBase64(v,limit){
  if(typeof v!=='string'||v.length>Math.ceil(limit/3)*4||!/^[-A-Za-z0-9+/]+={0,2}$/.test(v)||v.length%4===1)fail(400,'دادهٔ تصویر معتبر نیست.');
  const b=Buffer.from(v,'base64');if(!b.length||b.length>limit||!imageType(b))fail(400,'دادهٔ تصویر معتبر نیست.');return b;
}
async function bounded(response,max){
  if(Number(response.headers.get('content-length'))>max){await response.body?.cancel();fail(502,'پاسخ پاستا بیش از حد بزرگ است.');}
  const reader=response.body?.getReader(),chunks=[];let n=0;if(!reader)return Buffer.alloc(0);
  try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();fail(502,'پاسخ پاستا بیش از حد بزرگ است.');}chunks.push(value);}return Buffer.concat(chunks,n);}
  finally{reader.releaseLock();}
}
async function getJSON(response,max=2*1024*1024){
  const payload=await bounded(response,max);
  try{return JSON.parse(payload.toString('utf8'));}catch{fail(502,'پاسخ پاستا معتبر نبود.');}
}
async function readMediaInput(request,max){
  const chunks=[];let size=0;
  if(Number(request.headers['content-length'])>max)fail(413,'حجم درخواست رسانه بیش از حد مجاز است.');
  for await(const bytes of request){
    size+=bytes.length;if(size>max)fail(413,'حجم درخواست رسانه بیش از حد مجاز است.');
    chunks.push(bytes);
  }
  try{return size?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size))):{};}
  catch{fail(400,'ساختار درخواست رسانه معتبر نیست.');}
}
// Group browse-only entries by explicit designations in their published ID/name.
  // This is navigation metadata, not a feature, output format, runtime speed, or entitlement claim.
export function publishedModelGroup(id,name,kind){
  const suffix=String(id).split('/').at(-1).replace(/:[a-z]+$/i,'');
  const label=String(name).replace(/^[^:]{1,48}:\s*/,'');
  const marks=new Set((suffix+' '+label).toLowerCase().split(/[^a-z0-9]+/));
  const has=(...words)=>words.some(w=>marks.has(w));
  if(kind==='image'&&has('vector'))return 'named-vector';
  if(kind==='image'&&has('panorama','panoramic'))return 'named-panorama';
  if(has('preview','beta','experimental'))return 'named-preview';
  if(has('lite','mini'))return 'named-lite';
  if(has('flash','fast','turbo','highspeed'))return 'named-fast';
  if(has('pro','prime','max','ultra'))return 'named-pro';
  if(has('utility'))return 'named-utility';
  return 'published-other';
}
// Paasta marketing pages publish an SSR JSON-LD ItemList. Never render HTML or execute its scripts.
export function readPublicModelCatalogue(html,kind){
  const found=new Map();
  const scripts=/<script(?=[\s>])[^>]*?\stype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json')[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for(const match of html.matchAll(scripts)){
    if(match[1].length>384000)continue;
    let data;
    try{data=JSON.parse(match[1]);}catch{continue;}
    const entries=Array.isArray(data)?data:Array.isArray(data?.['@graph'])?data['@graph']:[data];
    for(const entry of entries){
      if(entry?.['@type']!=='ItemList'||!Array.isArray(entry.itemListElement))continue;
      for(const row of entry.itemListElement.slice(0,160)){
        const item=row?.item??row, name=item?.name;
        let id=item?.identifier;
        if(!id&&kind==='video'&&typeof item?.url==='string'&&item.url.length<512){
          try{
            const u=new URL(item.url,'https://paasta.cloud'),prefix='/docs/ai-api/videos/models/';
            if(u.origin==='https://paasta.cloud'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.startsWith(prefix))id=decodeURIComponent(u.pathname.slice(prefix.length));
          }catch{}
        }
        if(typeof id!=='string'||!MODEL.test(id)||typeof name!=='string'||!name.trim()||name.length>160)continue;
        if(!found.has(id))found.set(id,{id,name:name.trim(),kind,source:'official-public',publicListing:true,executable:false,params:{},listingGroup:publishedModelGroup(id,name,kind),
          pricing:{known:false,unit:kind==='image'?'image':'second',tomanPerUnit:null,tiers:[]}});
      }
    }
  }
  return [...found.values()].slice(0,120);
}
function modelsFrom(data){return Array.isArray(data)?data:Array.isArray(data?.data)?data.data:Array.isArray(data?.models)?data.models:[];}
function parseModel(row,kind){
  const id=row?.id??row?.model;
  if(!MODEL.test(id||''))return null;
  const c={...row,...row.capabilities,...row.video_tariff};
  const params={
    durations:values(c,'durations','duration_options','supported_durations').map(Number).filter(x=>Number.isFinite(x)&&x>0&&x<=120),
    resolutions:values(c,'resolutions','resolution','resolution_options','supported_resolutions'),
    sizes:values(c,'sizes','size','supported_sizes','size_options'),
    qualities:values(c,'qualities','quality','supported_qualities','quality_options'),
    aspectRatios:values(c,'aspectRatios','aspect_ratios','supported_aspect_ratios'),
    audioControl:c.audioControl===true||c.audio_control===true||c.supports_generate_audio===true,
    firstFrame:c.firstFrame===true||c.frameImages===true||Array.isArray(c.frameImages)&&c.frameImages.includes('first_frame')||c.requiresFirstFrame===true||c.supports_first_frame===true||c.supports_frame_images===true,
    requiresFirstFrame:c.requiresFirstFrame===true,
    seed:c.seed===true||c.supports_seed===true,
  };
  const raw=row.video_tariff??row.tariff??row.pricing??{};
  for(const [field,key] of [['resolutions','resolution'],['sizes','size'],['qualities','quality']])if(!params[field].length&&typeof c[key]==='string')params[field]=[c[key]];
  const tiers=kind==='video'&&!metered(row)&&!metered(raw)&&Array.isArray(row.video_tariffs)?row.video_tariffs.map(t=>({
    resolution:t.resolution, generateAudio:c.audioControl===true||params.audioControl?t.generateAudio??t.generate_audio??t.audio:undefined, tomanPerUnit:metered(t)?null:rate(t),
    aspect_ratio:t.aspectRatio??t.aspect_ratio, size:t.size, quality:t.quality, duration:t.duration,
    aspectRatios:Array.isArray(t.aspectRatios)?t.aspectRatios:undefined,durations:Array.isArray(t.durations)?t.durations:undefined,
    firstFrame:t.firstFrame??t.first_frame??(typeof t.frameImages==='boolean'?t.frameImages:undefined),
    inputTomanPerSecond:num(t.inputTomanPerSecond??t.input_toman_per_second),
    inputTomanPerImage:num(t.tomanPerInputImage??t.inputTomanPerImage??t.input_toman_per_image),
    inputUnpriced:[t.tomanPerPromptToken,t.input_toman_per_million,t.inputTomanPerMillion,t.input_toman_per_video].some(v=>num(v)>0),
  
  })):[];
  // The head tariff is one variant, not the complete list of video settings.
  for(const [field,key] of [['resolutions','resolution'],['sizes','size'],['qualities','quality'],['aspectRatios','aspect_ratio']]){
    const declared=tiers.flatMap(t=>[t[key],...(field==='aspectRatios'?(t.aspectRatios||[]):[])]).filter(x=>typeof x==='string'&&x.length>0&&x.length<=40);
    params[field]=[...new Set([...params[field],...declared])].slice(0,40);
  }
  params.durations=[...new Set([...params.durations,...tiers.flatMap(t=>[t.duration,...(t.durations||[])]).map(Number).filter(x=>Number.isFinite(x)&&x>0&&x<=120)])].sort((a,b)=>a-b);
  let base=kind==='video'?(metered(raw)||metered(row)?null:(rate(raw)??rate(row))):row.pricing_unit!=='image'?null:num(row.price_toman_per_image??row.toman_per_image??raw.price_toman_per_image??raw.toman_per_image??raw.tomanPerImage);
  const baseInputFee=num(raw.tomanPerInputImage??raw.inputTomanPerImage??raw.input_toman_per_image??row.input_toman_per_image);
  const baseInputUnpriced=[raw.tomanPerPromptToken,raw.inputTomanPerSecond,raw.input_toman_per_second,raw.input_toman_per_million,row.input_toman_per_million].some(v=>num(v)>0);
  const known=tiers.length?tiers.some(t=>t.tomanPerUnit!==null):base!==null;
  return {id,name:String(row.display_name??row.name??id).slice(0,160),kind,params,pricing:{known,unit:kind==='image'?'image':'second',tomanPerUnit:base,tiers,baseInputFee,baseInputUnpriced,
    inputTomanPerMillion:num(row.pricing_components?.text?.input??row.input_toman_per_million),outputTomanPerMillion:num(row.pricing_components?.image?.output??row.output_toman_per_million)}};
}
function paramsFor(input,model,{forQuote=false}={}){
  if(typeof input.prompt!=='string'||!input.prompt.trim()||(model.kind==='video'?Buffer.byteLength(input.prompt)>16000:[...input.prompt].length>4000))fail(400,'متن درخواست معتبر نیست یا بیش از حد طولانی است.');
  const payload={model:model.id,prompt:input.prompt.trim()};
  const fields={duration:'durations',resolution:'resolutions',size:'sizes',quality:'qualities',aspect_ratio:'aspectRatios'};
  for(const [key,allowed] of Object.entries(fields)){
    if(input[key]===undefined||input[key]==='')continue;
    if(!model.params[allowed].includes(input[key]))fail(400,'این تنظیم در مدل انتخابی پشتیبانی نمی‌شود.');
    payload[key]=input[key];
  }
  if(model.kind==='image')Object.assign(payload,{n:1,response_format:'b64_json'});
  if(model.kind==='video'){
    if(payload.duration===undefined){if(model.params.durations.length===1)payload.duration=model.params.durations[0];else fail(400,'مدت ویدیو را انتخاب کن.');}
    if(payload.resolution===undefined&&model.params.resolutions.length===1)payload.resolution=model.params.resolutions[0];
    if(input.generate_audio!==undefined){
      if(typeof input.generate_audio!=='boolean'||!model.params.audioControl)fail(400,'تنظیم صدا در این مدل پشتیبانی نمی‌شود.');
      payload.generate_audio=input.generate_audio;
    }else if(model.params.audioControl)payload.generate_audio=false;
    if(input.seed!==undefined){
      if(!model.params.seed||(!Number.isSafeInteger(input.seed)||input.seed<0||input.seed>4294967295))fail(400,'Seed معتبر نیست یا پشتیبانی نمی‌شود.');
      payload.seed=input.seed;
    }
    if(forQuote&&input.firstFrameSelected!==undefined&&typeof input.firstFrameSelected!=='boolean')fail(400,'وضعیت قاب اول معتبر نیست.');
    if(forQuote&&input.firstFrameSelected&&!model.params.firstFrame)fail(400,'قاب اول در این مدل پشتیبانی نمی‌شود.');
    if(model.params.requiresFirstFrame&&!input.firstFrame&&!(forQuote&&input.firstFrameSelected===true))fail(400,'این مدل به عکس قاب اول نیاز دارد.');
    if(input.firstFrame){
      if(!model.params.firstFrame||typeof input.firstFrame!=='string')fail(400,'قاب اول در این مدل پشتیبانی نمی‌شود.');
      const m=/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(input.firstFrame);
      if(!m||imageType(parseBase64(m[2],1024*1024))!==m[1])fail(400,'قاب اول باید PNG، JPEG یا WebP معتبر و حداکثر ۱ مگابایت باشد.');
      payload.frame_images=[{type:'image_url',frame_type:'first_frame',image_url:{url:input.firstFrame}}];
    }
  }
  return payload;
}
function estimate(model,params,{firstFrameSelected=false}={}){
  const {pricing}=model;
  const priceError=()=>fail(409,'برای این ترکیب قیمت قابل‌تأیید نیست؛ درخواست ارسال نشد.');
  if(!pricing?.known||model.publicListing||model.executable===false)priceError();
  const firstFrame=Boolean(firstFrameSelected||params.frame_images?.length);
  const component=(code,unit,quantity,unitPriceToman)=>({code,unit,quantity,unitPriceToman,subtotalToman:quantity*unitPriceToman});
  let tariff='fixed',components=[];
  if(model.kind==='image'){
    if(pricing.tomanPerUnit===null||pricing.baseInputUnpriced)priceError();
    components.push(component('image','image',1,pricing.tomanPerUnit));
  }else{
    const dimensions={resolution:params.resolution,generateAudio:params.generate_audio,aspect_ratio:params.aspect_ratio,size:params.size,quality:params.quality,duration:params.duration,firstFrame};
    let perSecond,frameFee;
    if(pricing.tiers.length){
      const candidates=pricing.tiers.filter(t=>Object.entries(dimensions).every(([k,v])=>tierAccept(t,k,v))&&(!t.durations||t.durations.includes(params.duration))&&(!params.aspect_ratio||!t.aspectRatios||t.aspectRatios.includes(params.aspect_ratio)));
      if(candidates.length!==1)priceError();
      const t=candidates[0];
      if(t.tomanPerUnit===null||t.inputUnpriced||t.inputTomanPerSecond>0||firstFrame&&t.inputTomanPerImage===null)priceError();
      tariff='tier';perSecond=t.tomanPerUnit;frameFee=t.inputTomanPerImage;
    }else{
      if(pricing.tomanPerUnit===null||pricing.baseInputUnpriced||firstFrame&&pricing.baseInputFee===null)priceError();
      perSecond=pricing.tomanPerUnit;frameFee=pricing.baseInputFee;
    }
    components.push(component('video','second',params.duration,perSecond));
    if(firstFrame)components.push(component('first_frame','frame',1,frameFee));
  }
  const totalToman=components.reduce((sum,c)=>sum+c.subtotalToman,0);
  if(!Number.isFinite(totalToman)||totalToman<0||totalToman>Number.MAX_SAFE_INTEGER)priceError();
  return {known:true,kind:model.kind,model:model.id,totalToman,currency:'TOMAN',components,tariff,
    source:'official-api',estimateOnly:true,provider:'Paasta Cloud',modelNamespace:model.id.includes('/')?model.id.split('/')[0]:null};
}
export class MediaStudio{
  constructor(home,{fetcher=globalThis.fetch,win=process.platform==='win32'}={}){this.home=home;this.fetch=fetcher;this.win=win;this.memory=new Map();this.catalogs=new Map();this.active=new Map();this.deleting=new Set();this.lockedOwners=new Set();}
  folder(owner){return join(this.home,'media-studio',hash(owner));}
  keyFile(owner){return join(this.folder(owner),'key.dat');}
  async key(owner){
    if(this.memory.has(owner))return this.memory.get(owner);
    if(!this.win)return '';
    const saved=await readPrivate(this.keyFile(owner));return saved?.key||'';
  }
  async setKey(owner,key){
    if(typeof key!=='string'||(key && !/^[A-Za-z0-9_.-]{16,255}$/.test(key)))fail(400,'کلید AI معتبر نیست.');
    if(this.lockedOwners.has(owner))fail(409,'ابتدا ثبت درخواست جاری را تمام کن.');
    if(this.win){if(key)await writePrivate(this.keyFile(owner),{key});else await rm(this.keyFile(owner),{force:true});}
    if(!this.win)this.memory.set(owner,key);
    this.catalogs.delete(owner);
    return this.keyStatus(key);
  }
  keyStatus(key){return {configured:!!key,persistent:this.win,source:key?'manual':null,accountGrant:false};}
  async provider(path,key,{method='GET',payload,idempotency,maxCostToman,timeout=20000}={}){
    if(!key)fail(403,'برای اجرا مجوز رسانه لازم است.');
    let r;
    try{r=await this.fetch(BASE+path,{method,headers:{...(key?{Authorization:'Bearer '+key}:{}),...(payload?{'Content-Type':'application/json'}:{}),...(idempotency?{'Idempotency-Key':idempotency}:{}),...(maxCostToman!==undefined?{'X-Paasta-Max-Cost-Toman':String(maxCostToman)}:{})},body:payload?JSON.stringify(payload):undefined,redirect:'error',signal:AbortSignal.timeout(timeout)});}
    catch{fail(502,method==='POST'?'وضعیت درخواست نامشخص است؛ بدون بررسی، دوباره ارسال نکن.':'ارتباط با پاستا برقرار نشد.');}
    if(!r.ok){await r.body?.cancel().catch(()=>{});
      if(r.status===401||r.status===403)fail(403,'کلید AI برای این سرویس معتبر نیست یا مجوز کافی ندارد.');
      if(r.status===402)fail(402,'اعتبار کیف پول برای این درخواست کافی نیست.');
      if(r.status===429)fail(429,'محدودیت درخواست سرویس؛ ابتدا وضعیت را بررسی کن.');
      if(r.status===400||r.status===422)fail(422,'پاستا تنظیمات درخواست را نپذیرفت.');
      fail(502,method==='POST'?'وضعیت درخواست نامشخص است؛ بدون بررسی، دوباره ارسال نکن.':'پاستا پاسخ قابل استفاده نداد.');
    }
    return r;
  }
  async publicCatalog(kind){
    let response;
    try{response=await this.fetch(CATALOG_LINKS[kind],{method:'GET',headers:{Accept:'text/html'},redirect:'error',signal:AbortSignal.timeout(8500)});}
    catch{fail(502,'دسترسی به فهرست عمومی پاستا ممکن نیست.');}
    if(!response.ok||!(response.headers.get('content-type')||'').toLowerCase().startsWith('text/html')){
      await response.body?.cancel().catch(()=>{});
      fail(502,'فهرست عمومی پاستا قابل استفاده نبود.');
    }
    const models=readPublicModelCatalogue((await bounded(response,5*1024*1024)).toString('utf8'),kind);
    if(!models.length)fail(502,'فهرست عمومی پاستا مدل قابل‌خواندن نداشت.');
    return models;
  }
  async catalog(owner,key,{fresh=false}={}){
    const cacheKey=key?owner:null;
    const cached=this.catalogs.get(cacheKey);
    const signature=hash(key||'');
    if(!fresh&&cached?.signature===signature&&cached.expires>Date.now())return cached.result;
    if(fresh&&!key)fail(403,'برای اجرا مجوز رسانه لازم است.');
    // The documented JSON model endpoints require AiApiKey. For signed-in
    // browsing without that grant, use the public pages without credentials.
    const settlements=key?await Promise.allSettled(CATALOG_PATHS.map(async ([kind,url])=>
      modelsFrom(await getJSON(await this.provider(url,key))).slice(0,120).map(r=>parseModel(r,kind)).filter(Boolean)
    )):CATALOG_PATHS.map(()=>({status:'fulfilled',value:[]}));
    const authenticated=Boolean(key)&&settlements.some(x=>x.status==='fulfilled'&&x.value.length);
    // Public ads and last-observed data can fill a navigation kind but must
    // never be used by a fresh quote/paid execution.
    if(fresh){
      if(!settlements.some(x=>x.status==='fulfilled'))throw settlements[0].reason;
      return {models:settlements.flatMap(x=>x.status==='fulfilled'?x.value:[])};
    }
    const categories=await Promise.all(settlements.map(async (result,index)=>{
      if(result.status==='fulfilled'&&result.value.length)return result.value;
      const kind=CATALOG_PATHS[index][0];
      try{return await this.publicCatalog(kind);}
      catch{
        return publicMediaSnapshot[kind].map(row=>parseModel(row,kind)).filter(Boolean).map(m=>({
          ...m,source:'official-snapshot',publicListing:true,executable:false,listingGroup:publishedModelGroup(m.id,m.name,kind)
        }));
      }
    }));
    const models=categories.flat(), unavailable=!models.length,hasSnapshot=models.some(m=>m.source==='official-snapshot');
    const result={models,partial:categories.some(x=>!x.length),unavailable,authenticated,
      source:authenticated?'manual':hasSnapshot?'official-snapshot':unavailable?null:'official-public',
      ...(hasSnapshot?{checkedAt:publicMediaSnapshot.checkedAt}:{}),links:CATALOG_LINKS};
    if(key&&!authenticated&&settlements.some(r=>r.reason?.status===403))result.reason='media_key_not_authorized';
    else if(unavailable)result.reason='provider_unreachable';
    this.catalogs.set(cacheKey,{result,signature,expires:Date.now()+(unavailable||hasSnapshot?15000:45000)});
    return result;
  }
  async readJob(dir,id){
    try{return JSON.parse(await readFile(join(dir,id+'.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}
  }
  async saveJob(dir,job){
    const token=join(dir,job.id+'.'+randomUUID()+'.tmp');
    try{await writeFile(token,JSON.stringify(job),{mode:0o600});await rename(token,join(dir,job.id+'.json'));}
    finally{await rm(token,{force:true});}
  }
  async list(dir){
    const names=(await readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e;})).filter(n=>/^[a-f0-9]{64}\.json$/.test(n));
    const jobs=await Promise.all(names.map(n=>this.readJob(dir,n.slice(0,-5))));
    return jobs.filter(Boolean).sort((a,b)=>b.createdAt-a.createdAt);
  }
  show(job){const out=publicJob(job);if(out.status==='submitting'&&Date.now()-job.createdAt>185000)out.status='unknown';return out;}
  async verifyQuote(owner,key,input,{forQuote=false,stillOwner=()=>true}={}){
    if(!key)fail(409,'مجوز اجرای رسانه به این حساب وصل نیست.');
    if(!input||!['image','video'].includes(input.kind)||typeof input.model!=='string'||!MODEL.test(input.model))fail(400,'مدل ساخت رسانه معتبر نیست.');
    const model=(await this.catalog(owner,key,{fresh:true})).models.find(m=>m.id===input.model&&m.kind===input.kind);
    if(!stillOwner())fail(409,'حساب تغییر کرده است.');
    if(!model)fail(400,'مدل در فهرست رسمی حساب پاستا پیدا نشد.');
    const payload=paramsFor(input,model,{forQuote});
    return {payload,quote:estimate(model,payload,{firstFrameSelected:forQuote&&input.firstFrameSelected===true})};
  }
  async submit(owner,key,input,stillOwner=()=>true){
    if(!input||!ID.test(input.requestId??'')||!['image','video'].includes(input.kind)||typeof input.model!=='string'||input.confirmed!==true||typeof input.maxToman!=='number'||!Number.isFinite(input.maxToman)||input.maxToman<0)fail(400,'درخواست معتبر نیست؛ مدل و تأیید هزینه لازم است.');
    const dir=this.folder(owner),id=hash(input.requestId);
    const fingerprint=hash(JSON.stringify([input.kind,input.model,input.prompt,input.duration,input.resolution,input.generate_audio,input.size,input.quality,input.aspect_ratio,input.seed,input.firstFrame]));
    const existing=async()=>{const j=await this.readJob(dir,id);if(!j)return null;if(j.fingerprint!==fingerprint)fail(409,'شناسهٔ درخواست قبلاً با تنظیمات دیگری استفاده شده است.');return this.show(j);};
    let prior=await existing();if(prior)return prior;
    if(this.lockedOwners.has(owner))fail(409,'یک درخواست دیگر در حال ثبت است.');
    this.lockedOwners.add(owner);
    try{
      prior=await existing();if(prior)return prior;
      const {payload,quote}=await this.verifyQuote(owner,key,input,{stillOwner});
      const estimateToman=quote.totalToman;
      // The provider accepts only integer toman; rounding up would authorize more
      // than the displayed amount. The provider may reject non-wallet keys.
      const maxCostToman=Math.min(Number.MAX_SAFE_INTEGER,Math.floor(input.maxToman));
      if(estimateToman>input.maxToman)fail(409,'قیمت تغییر کرده؛ دوباره هزینه را بررسی کن.');
      const existingJobs=await this.list(dir);
      if(existingJobs.length>=1000||existingJobs.filter(j=>j.status!=='deleted').length>=MAX_JOBS)fail(409,'تاریخچهٔ ساخت پر است؛ ابتدا یک خروجی قدیمی را از تاریخچه حذف کن.');
      if(input.kind==='image'&&existingJobs.reduce((n,j)=>n+(j.imageSize||0),0)+MAX_IMAGE>MAX_SAVED_IMAGES)fail(409,'فضای نگه‌داری تصاویر پر است؛ ابتدا یک خروجی قدیمی را حذف کن.');
      if(!stillOwner())fail(409,'حساب تغییر کرد؛ درخواست ارسال نشد.');
      await mkdir(dir,{recursive:true,mode:0o700});
      const job={id,kind:input.kind,model:input.model,createdAt:Date.now(),status:'submitting',fingerprint,estimateToman};
      try{await writeFile(join(dir,id+'.json'),JSON.stringify(job),{flag:'wx',mode:0o600});}
      catch(e){if(e.code==='EEXIST')return await existing()??this.show(job);throw e;}
      try{
        if(!stillOwner()){job.status='failed';fail(409,'حساب تغییر کرد؛ درخواست ارسال نشد.');}
        if(input.kind==='image'){
          const created=await this.provider('/images/generations',key,{method:'POST',payload,idempotency:hash(owner+':'+id),maxCostToman,timeout:180000});
          const generationId=created.headers.get('x-paasta-request-id');
          const result=await getJSON(created,MAX_IMAGE*4/3+1024*1024);
          const image=parseBase64(result.data?.[0]?.b64_json,MAX_IMAGE);
          await writeFile(join(dir,id+'.image'),image,{mode:0o600,flag:'wx'});
          job.contentType=imageType(image);job.imageSize=image.length;job.status='succeeded';
          if(GENERATION_UUID.test(generationId||'')){
            job.generationId=generationId;
            job.receiptKeyFingerprint=hash(key);
          }
        }else{
          const answer=await getJSON(await this.provider('/videos',key,{method:'POST',payload:{...payload,max_reserved_toman:maxCostToman},idempotency:hash(owner+':'+id),maxCostToman,timeout:30000}));
          const result=answer?.data??answer;
          if(!ID.test(result?.id??''))fail(502,'شناسه خروجی ویدیو نامعتبر است؛ بدون بررسی دوباره ارسال نکن.');
          job.providerId=result.id;this.applyVideo(job,result);
        }
      }catch(e){if(job.status!=='failed')job.status=[402,403,422].includes(e.status)?'failed':'unknown';job.error=e.publicMedia?e.message:'نتیجهٔ درخواست نامشخص است؛ بدون بررسی دوباره ارسال نکن.';}
      await this.saveJob(dir,job);
      if(job.kind==='image'&&job.status==='succeeded'&&job.generationId)
        return this.refreshImageReceipt(dir,job,key,stillOwner);
      return this.show(job);
    }finally{this.lockedOwners.delete(owner);}
  }
  applyVideo(job,result){
    job.status=Object.hasOwn(statuses,result?.status)?statuses[result.status]:'unknown';
    if(job.status==='succeeded')job.contentType='video/mp4';
    if(job.status==='failed')job.error='ساخت ویدیو در پاستا کامل نشد.';
    const actual=num(result.cost_toman??result.usage?.total_toman);if(actual!==null)job.actualToman=actual;
  }
  async refreshImageReceipt(dir,job,key,stillOwner){
    if(job.status!=='succeeded'||job.actualToman!==undefined||!key||!stillOwner()||
      !GENERATION_UUID.test(job.generationId||'')||job.receiptKeyFingerprint!==hash(key))return this.show(job);
    const lock=dir+job.id;
    if(this.deleting.has(lock))return this.show(job);
    if(this.active.has(lock))return this.active.get(lock);
    if(Date.now()-(job.receiptCheckedAt||0)<10000)return this.show(job);
    const pending=(async()=>{
      try{
        const res=await this.provider('/generation?id='+encodeURIComponent(job.generationId),key,{timeout:4000});
        const receipt=parseGenerationReceipt(await getJSON(res,64*1024),{id:job.generationId,model:job.model});
        const latest=await this.readJob(dir,job.id);
        if(!stillOwner()||latest?.status!=='succeeded'||latest.generationId!==job.generationId||latest.receiptKeyFingerprint!==job.receiptKeyFingerprint)
          return this.show(latest??job);
        latest.receiptCheckedAt=Date.now();
        if(receipt?.status==='succeeded')latest.actualToman=receipt.chargedToman;
        await this.saveJob(dir,latest);
        return this.show(latest);
      }catch{return this.show(job);}
    })();
    this.active.set(lock,pending);
    try{return await pending;}finally{this.active.delete(lock);}
  }
  async status(owner,id,key,stillOwner=()=>true){
    const dir=this.folder(owner),job=await this.readJob(dir,id);if(!job)fail(404,'درخواست پیدا نشد.');
    if(job.kind==='image')return this.refreshImageReceipt(dir,job,key,stillOwner);
    if(!job.providerId||!['queued','running','unknown'].includes(job.status)||!key)return this.show(job);
    const lock=dir+id;
    if(this.deleting.has(lock))return this.show(job);
    if(this.active.has(lock))return this.active.get(lock);
    if(Date.now()-(job.checkedAt||0)<1800)return this.show(job);
    const pending=(async()=>{
      try{const answer=await getJSON(await this.provider('/videos/'+encodeURIComponent(job.providerId),key));const result=answer?.data??answer;
        if(result?.id===job.providerId)this.applyVideo(job,result);}
      catch(e){if(e.status===403)throw e;}
      job.checkedAt=Date.now();await this.saveJob(dir,job);return this.show(job);
    })();
    this.active.set(lock,pending);
    try{return await pending;}finally{this.active.delete(lock);}
  }
  async content(owner,id,key,response,stillOwner){
    const dir=this.folder(owner),job=await this.readJob(dir,id);
    if(!job||job.status!=='succeeded')fail(404,'خروجی هنوز آماده نیست.');
    if(!stillOwner())fail(409,'حساب تغییر کرده است.');
    const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
    if(job.kind==='image'){
      const path=join(dir,id+'.image'),{size}=await stat(path);
      if(size<1||size>MAX_IMAGE||!['image/jpeg','image/webp','image/png'].includes(job.contentType))fail(404,'خروجی معتبر در دسترس نیست.');
      response.writeHead(200,{...common,'Content-Type':job.contentType,'Content-Length':size});
      await pipeline(createReadStream(path),response);return;
    }
    if(!key)fail(409,'کلید AI را تنظیم کن.');
    const remote=await this.provider('/videos/'+encodeURIComponent(job.providerId)+'/content',key,{timeout:120000});
    const type=(remote.headers.get('content-type')||'').split(';')[0],len=num(remote.headers.get('content-length'));
    if(!stillOwner()||type!=='video/mp4'||len>MAX_VIDEO||!remote.body){await remote.body?.cancel();fail(502,'خروجی ویدیو قابل دریافت نیست یا از سقف ۱۲۰ مگابایت بزرگ‌تر است.');}
    response.writeHead(200,{...common,'Content-Type':type,...(len?{'Content-Length':len}:{})});
    let received=0;
    await pipeline(Readable.fromWeb(remote.body),new Transform({transform(chunk,_,cb){received+=chunk.length;cb(received>MAX_VIDEO?new Error('Media size limit'):null,chunk);}}),response);
  }
  async projects(owner){
    const path=join(this.folder(owner),'projects.json');
    try{return JSON.parse(await readFile(path,'utf8'));}
    catch(e){if(e.code==='ENOENT')return {revision:0,projects:[]};throw e;}
  }
  async saveProjects(owner,input,stillOwner){
    if(!Number.isSafeInteger(input?.revision)||input.revision<0||!Array.isArray(input.projects)||input.projects.length>40)fail(400,'ساختار پروژه‌های استودیو معتبر نیست.');
    const uu=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
    const ids=new Set();
    const projects=input.projects.map(d=>{
      if(!d||!uu.test(d.id??'')||ids.has(d.id)||!['image','video'].includes(d.kind))fail(400,'پروژهٔ استودیو معتبر نیست.');
      ids.add(d.id);
      if(typeof d.title!=='string'||[...d.title].length>80||typeof d.prompt!=='string'||[...d.prompt].length>8000||Buffer.byteLength(d.prompt)>16000||d.model&&(typeof d.model!=='string'||!MODEL.test(d.model)))fail(400,'متن پروژه بیش از حد طولانی یا نامعتبر است.');
      const params={};
      for(const field of ['resolution','duration','generate_audio','aspect_ratio','size','quality']){
        const v=d.params?.[field];
        if(v===undefined||v==='')continue;
        if(field==='generate_audio'&&typeof v==='boolean'||field==='duration'&&Number.isFinite(v)&&v>0&&v<=120||!['generate_audio','duration'].includes(field)&&typeof v==='string'&&v.length<=48)params[field]=v;
      }
      if(d.kind==='video'&&Number.isSafeInteger(d.params?.seed)&&d.params.seed>=0&&d.params.seed<=4294967295)params.seed=d.params.seed;
      const result={id:d.id,title:d.title,kind:d.kind,prompt:d.prompt,model:d.model||'',params};
      if(d.job&&/^[a-f0-9]{64}$/.test(d.job))result.job=d.job;
      if(d.intent&&/^[a-f0-9]{64}$/.test(d.intent.fingerprint||'')&&uu.test(d.intent.id||''))result.intent={id:d.intent.id,fingerprint:d.intent.fingerprint};
      for(const field of ['createdAt','updatedAt'])if(Number.isFinite(d[field])&&d[field]>0)result[field]=d[field];
      return result;
    });
    const dir=this.folder(owner),guard=join(dir,'projects.lock'),out=join(dir,'projects.json'),temp=join(dir,'projects.'+randomUUID()+'.tmp');
    await mkdir(dir,{recursive:true,mode:0o700});
    let lock;
    try{lock=await open(guard,'wx',0o600);}
    catch(e){if(e.code==='EEXIST')fail(409,'پروژه‌ها در پنجرهٔ دیگری در حال ذخیره‌اند.');throw e;}
    try{
      const previous=await this.projects(owner);
      if(previous.revision!==input.revision)fail(409,'پروژه‌ها در پنجرهٔ دیگری تغییر کرده‌اند؛ نسخهٔ تازه را بخوان.');
      if(!stillOwner())fail(409,'حساب تغییر کرده است.');
      const result={revision:previous.revision+1,projects};
      await writeFile(temp,JSON.stringify(result),{mode:0o600});
      await rename(temp,out);
      return result;
    }finally{await lock.close();await rm(guard,{force:true});await rm(temp,{force:true});}
  }
  async route({request,response,url,owner,stillOwner,json,accountKey}){
    try{
      if(!owner)fail(401,'ابتدا حساب پاستا را وصل کن.');
      const {pathname}=url,method=request.method;
      if(pathname==='/api/media-studio/projects'){
        if(method==='GET'){const result=await this.projects(owner);if(!stillOwner())fail(409,'حساب تغییر کرده است.');return json(response,result);}
        if(method==='POST')return json(response,await this.saveProjects(owner,await readMediaInput(request,850_000),stillOwner));
      }
      const manual=await this.key(owner);
      const key=manual||accountKey||'';
      const linked=!!accountKey&&!manual;
      if(!stillOwner())fail(409,'حساب تغییر کرده است.');
      if(pathname==='/api/media-studio/key'){
        if(method==='GET')return json(response,linked?{configured:true,persistent:this.win,source:'account',accountGrant:true}:this.keyStatus(key));
        if(method==='POST'){
          const input=await readMediaInput(request,1024);if(!stillOwner())fail(409,'حساب تغییر کرده است.');
          return json(response,await this.setKey(owner,input?.key));
        }
      }
      if(pathname==='/api/media-studio/jobs'&&method==='GET')return json(response,{jobs:(await this.list(this.folder(owner))).filter(j=>j.status!=='deleted').map(j=>this.show(j))});
      const parts=/^\/api\/media-studio\/jobs\/([a-f0-9]{64})(\/content)?$/.exec(pathname);
      if(parts&&method==='GET'){
        if(parts[2])return await this.content(owner,parts[1],key,response,stillOwner);
        const result=await this.status(owner,parts[1],key,stillOwner);if(!stillOwner())fail(409,'حساب تغییر کرده است.');return json(response,result);
      }
      if(parts&&!parts[2]&&method==='DELETE'){
        const dir=this.folder(owner),lock=dir+parts[1];
        if(this.deleting.has(lock))fail(409,'حذف این خروجی در حال انجام است.');
        this.deleting.add(lock);
        try{
          const pending=this.active.get(lock);
          if(pending)await pending;
          if(!stillOwner())fail(409,'حساب کاربری تغییر کرد.');
          const existing=await this.readJob(dir,parts[1]);
          if(!existing||!['failed','succeeded'].includes(existing.status))fail(409,'فقط خروجی پایان‌یافته را می‌توان از تاریخچه حذف کرد.');
          // Keep a small idempotency tombstone; a deleted output cannot accidentally be billed again.
          if(existing.imageSize)await rm(join(dir,existing.id+'.image'),{force:true});
          await this.saveJob(dir,{...existing,imageSize:0,status:'deleted',contentType:undefined});
          return json(response,{ok:true});
        }finally{this.deleting.delete(lock);}
      }
      if(pathname==='/api/media-studio/catalog'&&method==='GET'){
        let result;
        try{result=await this.catalog(owner,key);}
        catch(error){if(!key||error.status!==403)throw error;result={...await this.catalog(owner,''),reason:'media_key_not_authorized'};}
        if(!stillOwner())fail(409,'حساب تغییر کرده است.');
        return json(response,linked&&result.authenticated?{...result,source:'account'}:result);
      }
      if(!key)fail(409,'مجوز اجرای رسانه به این حساب وصل نیست.');
      if(pathname==='/api/media-studio/quote'&&method==='POST'){
        const {quote}=await this.verifyQuote(owner,key,await readMediaInput(request,1_430_000),{forQuote:true,stillOwner});
        return json(response,quote);
      }
      if(pathname==='/api/media-studio/jobs'&&method==='POST'){const result=await this.submit(owner,key,await readMediaInput(request,1_430_000),stillOwner);if(!stillOwner())fail(409,'حساب تغییر کرده است.');return json(response,result);}
      fail(404,'مسیر رسانه پیدا نشد.');
    }catch(e){
      if(response.headersSent){response.destroy();return;}
      return json(response,{error:e.publicMedia?e.message:'درخواست استودیو معتبر نیست یا کامل نشد.'},e.status||400);
    }
  }
}

