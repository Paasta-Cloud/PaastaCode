import {mkdir,readFile,writeFile,rename,rm} from "node:fs/promises";
import {homedir} from "node:os";
import {join,dirname} from "node:path";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {fetchModelCatalogue} from "./qa-recovery.mjs";

export const stateHome=process.env.PAASTACODE_HOME||join(homedir(),".paastacode");
export function consoleUrl(value=process.env.PAASTACODE_CONSOLE||"https://console.paasta.cloud") {
  const url=new URL(value);
  if(url.username||url.password||url.search||url.hash||url.pathname!=="/"||
    (url.protocol!=="https:" && !(url.protocol==="http:"&&["127.0.0.1","localhost"].includes(url.hostname))))throw new Error("آدرس پاستا معتبر نیست.");
  return url.origin;
}
export function billingUrl(origin,account){
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!uuid.test(account?.id||'')||!uuid.test(account?.tenantId||''))return null;
  const base=consoleUrl(origin),managed=['https://console.paasta.cloud','https://paasta.cloud'].includes(base),path=managed?'https://console.paasta.cloud/paastacode':base+'/api/paastacode/web/billing.html';
  return path+(managed?'?owner=':'#owner=')+encodeURIComponent(account.id+':'+account.tenantId);
}
async function protect(bytes,decode=false){
  if(process.platform!=="win32")return bytes;
  // DPAPI binds saved tokens to the signed-in Windows account; bytes travel only over stdin/stdout.
  const script="Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $o=[Security.Cryptography.ProtectedData]::"+(decode?"Unprotect":"Protect")+"($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($o))";
  return new Promise((resolve,reject)=>{
    const child=spawn("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
    let out="";child.stdout.on("data",chunk=>out+=chunk);child.stderr.resume();
    child.on("error",reject);child.on("exit",code=>code===0?resolve(Buffer.from(out.trim(),"base64")):reject(new Error("ذخیرهٔ امن اطلاعات ورود ناموفق بود.")));
    child.stdin.end(bytes.toString("base64"));
  });
}
export async function writePrivate(path,value){
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  const temp=path+"."+randomUUID()+".tmp";
  try {await writeFile(temp,await protect(Buffer.from(JSON.stringify(value))),{mode:0o600});await rename(temp,path);}
  finally{await rm(temp,{force:true});}
}
export async function readPrivate(path){
  try{return JSON.parse((await protect(await readFile(path),true)).toString());}
  catch(error){if(error.code==="ENOENT")return null;throw error;}
}
const subscriptionCataloguePath="/api/ai/v1/models";
const subscriptionInputs=new Set(["text","image","file","audio","video"]);
function subscriptionCatalogue(payload){
  if(!Array.isArray(payload?.data)||payload.data.length>10000)return null;
  const rows=new Map();
  for(const candidate of payload.data){
    const id=candidate?.id;
    if(typeof id!=="string"||!id||id.length>255)continue;
    const raw=candidate.input_modalities;
    const seen=rows.has(id);
    rows.set(id,seen||!Array.isArray(raw)||!raw.every(v=>typeof v==="string")?null:[...new Set(raw.filter(v=>subscriptionInputs.has(v)))]);
  }
  return rows;
}
export class PaastaAccount {
  #subscriptionModels=null;
  async refreshModelModalities(context,{force=false}={}){
    // Use the very same key that CodeRuntime sends for Chat/Responses, not the
    // console bearer or the public catalogue. An unknown route is not vision.
    if(context?.coding?.mode!=="subscription"||!Array.isArray(context.models))return context;
    const credentials=this.credentials, key=credentials?.aiKey, token=credentials?.token;
    const tenant=context.account?.tenantId, owner=context.account?.id;
    let catalogue=null;
    if(key&&token&&tenant&&owner){
      let cached=this.#subscriptionModels;
      const same=cached&&cached.key===key&&cached.token===token&&cached.tenant===tenant&&cached.owner===owner;
      if(!same||!cached.pending&&(force||cached.until<=Date.now())){
        cached={key,token,tenant,owner,until:0,pending:true};
        this.#subscriptionModels=cached;
        const entry=cached;
        entry.promise=(async()=>{
          try{
            return subscriptionCatalogue(await fetchModelCatalogue(this.origin+subscriptionCataloguePath,{key,current:()=>this.credentials?.aiKey===key&&this.credentials?.token===token&&this.#subscriptionModels===entry}));
          }catch{return null;}
        })().then(rows=>{entry.pending=false;entry.until=Date.now()+(rows?30000:3000);return rows;});
      }
      catalogue=await cached.promise;
      if(this.credentials?.aiKey!==key||this.credentials?.token!==token||this.#subscriptionModels!==cached)catalogue=null;
    }
    return {...context,subscriptionModalitiesStatus:catalogue===null?"unavailable":"verified",models:context.models.map(model=>{
      const exact=catalogue?.get(model.id);
      return {...model,input_modalities:exact||["text"],input_modalities_source:exact?"paasta-subscription":"unverified-subscription"};
    })};
  }
  constructor(origin=consoleUrl(),home=stateHome,{deployment=false,owner}={}){
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if(owner!==undefined&&(!owner||!uuid.test(owner.id)||!uuid.test(owner.tenantId)))throw new Error("صاحب فضای کار ابری معتبر نیست.");
    this.owner=owner===undefined?undefined:Object.freeze({id:owner.id.toLowerCase(),tenantId:owner.tenantId.toLowerCase()});
    this.origin=consoleUrl(origin);this.clientId=deployment?"paastacode-deploy":"paastacode";this.path=join(home,deployment?"deployment-account.json":"account.json");this.credentials=null;this.device=null;
  }
  async verifyOwner(token){
    if(!this.owner)return;
    const identity=await this.request("/api/paastacode/identity",{token});
    if(identity.id!==this.owner.id||identity.tenantId!==this.owner.tenantId)throw new Error("با حساب صاحب این فضای کار وارد شوید. حساب دیگری به این فضا متصل نمی‌شود.");
  }
  async load(){
    const saved=await readPrivate(this.path),credentials=saved?.origin===this.origin?saved:null;
    if(credentials)await this.verifyOwner(credentials.token);
    this.credentials=credentials;return this;
  }
  async request(path,{method="GET",body,token=this.credentials?.token}={}){
    const credentials=this.credentials;
    const temporary=new Set([502,503,504]);
    let response;
    for(let attempt=0;;attempt++){
      try{response=await fetch(this.origin+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000),redirect:"error"});}
      catch{throw new Error("اتصال به پاستا برقرار نشد. اینترنت و آدرس سرور را بررسی کنید و دوباره تلاش کنید.");}
      if(!temporary.has(response.status))break;
      const error=Object.assign(new Error("سرویس پاستا موقتاً در دسترس نیست ("+response.status+"). کمی بعد دوباره امتحان کنید؛ نیازی به خروج از حساب نیست."),{status:response.status});
      const hint=response.headers.get("Retry-After");
      const delay=hint===null?500:/^\d+$/.test(hint)?Number(hint)*1000:Date.parse(hint)-Date.now();
      await response.body?.cancel().catch(()=>{});
      if(method!=="GET"||attempt!==0||delay>2000||credentials!==this.credentials)throw error;
      await new Promise(resolve=>setTimeout(resolve,Number.isFinite(delay)?Math.max(250,delay):500));
      if(credentials!==this.credentials)throw error;
    }
    const data=await response.json().catch(()=>null);
    if(!response.ok){
      const missing=response.status===404&&path.startsWith("/api/paastacode/");
      const fallback=response.status===401?"ورود شما معتبر نیست؛ از حساب خارج شوید و دوباره وارد شوید.":"پاستا پاسخ معتبر نداد ("+response.status+"). کمی بعد دوباره تلاش کنید.";
      const error=new Error(missing?"سرویس پاستاکد روی این سرور هنوز فعال نیست. بخش سرور پاستا باید به‌روز شود.":data?.message||data?.error?.message||(typeof data?.error==="string"?data.error:fallback));
      error.status=response.status;throw error;
    }
    if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("پاسخ سرور پاستا معتبر نیست. آدرس سرور و نسخهٔ آن را بررسی کنید.");
    return data;
  }
  async begin(){
    if(this.device && this.device.expires>Date.now())return this.device.public;
    const result=await this.request("/api/cli/device",{method:"POST",token:null,body:{clientId:this.clientId,clientName:this.clientId==="paastacode-deploy"?"PaastaCode deployment":"PaastaCode"}});
    if(result.clientId!==this.clientId)throw new Error("این سرور هنوز از ورود اختصاصی پاستاکد پشتیبانی نمی‌کند. بخش سرور پاستا باید به‌روز شود.");
    const uri=new URL(result.verificationUriComplete);
    if(uri.origin!==this.origin || uri.pathname!=="/cli/authorize")throw new Error("آدرس تأیید ورود معتبر نیست.");
    this.device={code:result.deviceCode,expires:Date.now()+result.expiresIn*1000,nextPoll:0,public:{url:uri.href,code:result.userCode}};
    return this.device.public;
  }
  async poll(){
    if(!this.device||this.device.expires<Date.now())throw new Error("درخواست ورود منقضی شده؛ دوباره وارد شوید.");
    if(this.device.nextPoll>Date.now())return {pending:true};
    this.device.nextPoll=Date.now()+3000;
    const device=this.device;
    const result=await this.request("/api/cli/device/token",{method:"POST",token:null,body:{deviceCode:device.code}});
    if(this.device!==device)throw new Error("درخواست ورود لغو شده است.");
    if(result.error==="authorization_pending")return {pending:true};
    if(!/^paasta_[A-Za-z0-9_-]{43}$/.test(result.token))throw new Error("پاسخ ورود معتبر نیست.");
    try{await this.verifyOwner(result.token);}catch(error){if(this.device===device)this.device=null;throw error;}
    if(this.device!==device)throw new Error("درخواست ورود لغو شده است.");
    this.credentials={origin:this.origin,token:result.token};
    await writePrivate(this.path,this.credentials);this.device=null;
    return {pending:false};
  }
  async connect(){
    const result=await this.request("/api/paastacode/connection",{method:"POST",body:{}});
    this.credentials={...this.credentials,aiKey:result.key,dailyLimitToman:result.dailyLimitToman};
    await writePrivate(this.path,this.credentials);
    return {dailyLimitToman:result.dailyLimitToman};
  }
  async taskBudget(id){
    const response=await fetch(new URL('/api/coding/task-budget?id='+encodeURIComponent(id),this.origin),{headers:{Authorization:'Bearer '+this.credentials.aiKey},signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('وضعیت بودجهٔ تسک دریافت نشد.');
    return response.json();
  }
  async context(){
    const token=this.credentials?.token,key=this.credentials?.aiKey;
    const context=await this.request("/api/paastacode/connection");
    if(this.credentials?.token!==token||this.credentials?.aiKey!==key)
      throw Object.assign(new Error("حساب پاستا تغییر کرده است؛ دوباره تلاش کنید."),{status:409,accountChanged:true});
    return this.refreshModelModalities(context);
  }
  async identity(){return this.request("/api/paastacode/identity");}
  async logout(){
    this.device=null;
    try{await this.request("/api/paastacode/connection",{method:"DELETE"});}
    catch(error){if(![401,403].includes(error.status))throw error;}
    await this.forget();
  }
  async forget(){
    const token=this.credentials?.token,saved=await readPrivate(this.path);
    if(!saved||saved.token===token)await rm(this.path,{force:true});
    this.credentials=null;this.device=null;
  }
}
