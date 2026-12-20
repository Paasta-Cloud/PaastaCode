import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {realpath} from "node:fs/promises";
import {basename,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {PaastaAccount,stateHome,writePrivate} from "./account.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const readNames=new Set(["paasta.list_projects","paasta.get_project","paasta.list_deployments","paasta.get_logs"]);
const mutationNames=new Set(["paasta.redeploy_git","paasta.restart_project","paasta.deploy_source"]);
export const sourceTool={name:"paasta.deploy_source",title:"انتشار این پروژه روی پاستا",description:"Preview and request deployment of this workspace only. PaastaCode asks the human to review the source, destination and live price. Model arguments never authorize upload or cost.",inputSchema:{type:"object",properties:{name:{type:"string"},billing:{type:"string",enum:["payg","monthly"]}},additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};
export const statusTool={name:"paasta.get_deployment_request",title:"وضعیت درخواست انتشار",description:"Observe a PaastaCode review/deployment request. Never claim deployment is complete while its status is review or deploying.",inputSchema:{type:"object",properties:{id:{type:"string"}},required:["id"],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
export function cliPath(){
  const packaged=join(root,"engine","paasta"+(process.platform==="win32"?".exe":"")).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  if(existsSync(packaged))return packaged;
  const local=resolve(root,"../../public/cli/latest/paasta-"+({win32:"windows",darwin:"darwin",linux:"linux"}[process.platform])+"-"+({x64:"amd64",arm64:"arm64"}[process.arch])+(process.platform==="win32"?".exe":""));
  if(existsSync(local))return local;
  throw new Error("بستهٔ انتشار پاستا پیدا نشد. نسخهٔ کامل پاستاکد را نصب کنید.");
}
export function runCli(args,{token,origin,cwd}={}){
  return new Promise((resolveRun,reject)=>{
    const child=spawn(cliPath(),args,{cwd,windowsHide:true,stdio:["ignore","pipe","pipe"],env:{...process.env,NO_COLOR:"1",PAASTA_RUNTIME_TOKEN:token||"",PAASTA_RUNTIME_SERVER:origin||""}});
    let out="",error="",size=0;
    const timer=setTimeout(()=>{child.kill();reject(new Error("پاسخ انتشار به‌موقع نرسید. پیش از تلاش دوباره، وضعیت پروژه را بررسی کنید."));},120000);
    child.stdout.on("data",chunk=>{size+=chunk.length;if(size>2_000_000){child.kill();reject(new Error("پاسخ انتشار بیش از حد بزرگ است."));}else out+=chunk;});
    child.stderr.on("data",chunk=>{error=(error+chunk).slice(-4000);});
    child.once("error",()=>{clearTimeout(timer);reject(new Error("اجرای بستهٔ انتشار ممکن نشد."));});
    child.once("exit",code=>{
      clearTimeout(timer);
      if(code!==0){
        const message=error.includes("source changed after approval")?"فایل‌های پروژه پس از تأیید تغییر کرده‌اند. پیش‌نمایش تازه بگیرید.":error.includes("separately priced storage")?"این پروژه به دیسک با هزینهٔ جدا نیاز دارد. منابع آن را در پاستا بررسی و تنظیم کنید؛ سرویس تازه‌ای ساخته نشد.":error.includes("missing required environment variables")?"متغیرهای لازم برای اجرا تنظیم نشده‌اند. تنظیمات پروژه را در پاستا بررسی کنید؛ انتشار آغاز نشد.":"انتشار انجام نشد. تنظیمات و وضعیت پروژه را بررسی کنید؛ درخواست به‌طور خودکار تکرار نمی‌شود.";
        reject(new Error(message));return;
      }
      try{const start=out.lastIndexOf("\n{");resolveRun(JSON.parse(start>=0?out.slice(start+1):out.trim()));}
      catch{reject(new Error("نتیجهٔ انتشار روشن نیست. وضعیت پروژه را در پاستا بررسی کنید؛ درخواست تکرار نشده است."));}
    });
  });
}
const slug=value=>typeof value==="string"&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value);
const sameAccount=(a,b)=>a.id===b.id&&a.tenantId===b.tenantId;
// These are display/verification keys, not provider scopes. The documented CLI
// device contract controls the grant for paastacode-deploy; do not add scope parameters.
const cloudInventory=Object.freeze({
  databases:["/api/databases","databases"],volumes:["/api/volumes","volumes"],
  backups:["/api/backups","backups"],cdn:["/api/cdn/sites","sites"],
  domains:["/api/domain-registration/domains","domains"],
});
const grantError=(status,message)=>Object.assign(new Error(message),{status});
const verifiedPrice=value=>(typeof value==="number"||typeof value==="string"&&/^\d+(?:\.\d+)?$/.test(value))&&Number.isFinite(Number(value))&&Number(value)>=0;
export class PaastaDeployment{
  #grant=null;
  #grantAttempted=null;
  #grantWrite=null;
  cloudReauthorization(){
    const token=this.connection.credentials?.token,base=this.account.credentials?.token;
    return {available:!!token&&!!base&&this.#grantAttempted!==base};
  }
  async beginCloudReauthorization(){
    await this.load();
    const token=this.connection.credentials?.token,base=this.account.credentials?.token;
    if(!token||!base)throw grantError(409,"ابتدا حساب پاستاکلود را متصل کنید.");
    if(!this.cloudReauthorization().available||this.connection.device?.expires>Date.now())throw grantError(409,"مجوز جدید را از کنسول پاستا بررسی کنید.");
    if(this.#grant){
      if(this.#grant.expires>Date.now()){if(this.#grant.token===token&&this.#grant.base===base&&this.#grant.public)return this.#grant.public;throw grantError(409,"یک درخواست تأیید دیگر در جریان است.");}
      this.#grant=null;
    }
    const grant={token,base,expires:Date.now()+30_000};
    this.#grant=grant;
    try{
      const current=()=>this.#grant===grant&&this.connection.credentials?.token===token&&this.account.credentials?.token===base;
      const owner=await this.identity();
      const read=await this.bindRead();
      const services={projects:["/api/projects","projects"],...cloudInventory};
      const statuses=await Promise.all(Object.entries(services).map(async([name,[path,key]])=>{
        try{return [name,Array.isArray((await read.request(path))?.[key])?"ok":"unknown"];}
        catch(error){return [name,[401,403].includes(error.status)?"denied":"unknown"];}
      }));
      if(!current())throw grantError(409,"حساب پاستا تغییر کرده است.");
      const denied=statuses.filter(([,status])=>status==="denied").map(([name])=>name);
      if(!denied.length)throw grantError(409,"محدودیت دسترسی برای حساب تأیید نشد. صفحه را تازه‌سازی کنید.");
      const clientId="paastacode-deploy";
      const result=await this.connection.request("/api/cli/device",{method:"POST",token:null,body:{clientId,clientName:"PaastaCode deployment"}});
      if(!current())throw grantError(409,"حساب پاستا تغییر کرده است.");
      let url;
      try{url=new URL(result.verificationUriComplete);}catch{}
      if(result.clientId!==clientId||url?.origin!==this.connection.origin||url.pathname!=="/cli/authorize"||
        url.username||url.password||url.hash||!/^[A-Z0-9-]{4,24}$/i.test(result.userCode||"")||
        url.searchParams.get("code")!==result.userCode||typeof result.deviceCode!=="string"||!result.deviceCode.length||
        result.deviceCode.length>512||!Number.isFinite(result.expiresIn)||result.expiresIn<1)
        throw grantError(502,"پاسخ تأیید پاستا معتبر نیست.");
      Object.assign(grant,{owner,services,denied,keep:statuses.filter(([,status])=>status==="ok").map(([name])=>name),
        code:result.deviceCode,expires:Date.now()+Math.min(result.expiresIn,900)*1000,
        interval:Math.max(3000,Math.min(Number(result.interval)||3,30)*1000),nextPoll:0,public:{url:url.href,code:result.userCode}});
      return grant.public;
    }catch(error){if(this.#grant===grant)this.#grant=null;throw error;}
  }
  cancelCloudReauthorization(){
    if(!this.#grantWrite)this.#grant=null;
    return {ok:true};
  }
  async pollCloudReauthorization(){
    const grant=this.#grant;
    const current=()=>grant&&this.#grant===grant&&grant.base===this.account.credentials?.token&&grant.token===this.connection.credentials?.token;
    if(!current()||!grant.public||grant.expires<=Date.now()){if(this.#grant===grant)this.#grant=null;throw grantError(409,"درخواست تأیید منقضی یا لغو شد.");}
    if(grant.polling||grant.nextPoll>Date.now())return {pending:true};
    grant.nextPoll=Date.now()+grant.interval;grant.polling=true;
    let pending=false;
    try{
      const result=await this.connection.request("/api/cli/device/token",{method:"POST",token:null,body:{deviceCode:grant.code}});
      if(!current())throw grantError(409,"درخواست تأیید لغو شد.");
      if(result.error==="authorization_pending"){pending=true;return {pending:true};}
      if(result.error==="slow_down"){grant.interval=Math.min(30000,grant.interval+5000);grant.nextPoll=Date.now()+grant.interval;pending=true;return {pending:true};}
      if(!/^paasta_[A-Za-z0-9_-]{43}$/.test(result.token))throw grantError(409,"تأیید مجوز کامل نشد.");
      const [oldOwner,newOwner]=await Promise.all([this.account.identity(),this.connection.request("/api/paastacode/identity",{token:result.token})]);
      if(!current()||!sameAccount(grant.owner,oldOwner)||!sameAccount(oldOwner,newOwner))
        throw grantError(409,"تأیید را با همان حساب و فضای کاری پاستا انجام دهید.");
      this.#grantAttempted=grant.base;
      const check=async name=>{
        const [path,key]=grant.services[name];
        const safeRead=async path=>{try{return await this.connection.request(path,{token:result.token});}catch{return null;}};
        const direct=await safeRead(path);
        if(Array.isArray(direct?.[key]))return true;
        return name==="projects"&&Array.isArray((await safeRead("/api/cli/context"))?.projects);
      };
      const [gained,retained]=await Promise.all([Promise.all(grant.denied.map(check)),Promise.all(grant.keep.map(check))]);
      if(!current())throw grantError(409,"درخواست تأیید لغو شد.");
      // Never replace a usable credential merely because the consent screen finished.
      if(!gained.some(Boolean)||!retained.every(Boolean))return {pending:false,renewed:false};
      const creds={origin:this.connection.origin,token:result.token};
      this.#grantWrite=writePrivate(this.connection.path,creds);
      try{await this.#grantWrite;this.connection.credentials=creds;}
      finally{this.#grantWrite=null;}
      return {pending:false,renewed:true};
    }finally{
      if(this.#grant===grant){grant.polling=false;if(!pending)this.#grant=null;}
    }
  }

  constructor({workspace,account,deploymentAccount,execute=runCli}={}){
    this.workspace=resolve(workspace);this.account=account;this.connection=deploymentAccount||new PaastaAccount(account.origin,stateHome,{deployment:true,owner:account.owner});this.execute=execute;this.jobs=new Map();this.rpcId=0;this.loaded=false;
  }
  async load(){if(!this.loaded){await this.connection.load();this.loaded=true;}}
  async identity(){
    await this.load();if(!this.connection.credentials)throw new Error("ابتدا اتصال انتشار به پاستا را تأیید کنید.");
    const [base,deploy]=await Promise.all([this.account.identity(),this.connection.identity()]);
    if(!sameAccount(base,deploy))throw new Error("حساب انتشار با حساب پاستاکد یکسان نیست. اتصال انتشار را قطع و دوباره تأیید کنید.");
    return base;
  }
  async state(){await this.load();if(!this.connection.credentials)return {connected:false,jobs:[]};try{const owner=await this.identity();return {connected:true,jobs:[...this.jobs.values()].filter(job=>sameAccount(job.identity,owner)).map(job=>this.publicJob(job))};}catch(error){return {connected:false,error:error.message,jobs:[]};}}
  async begin(){if(!this.account.credentials)throw new Error("ابتدا با حساب پاستا وارد شوید.");await this.load();if(this.#grant?.expires>Date.now()||this.#grantWrite)throw grantError(409,"تأیید پاستاکلود در جریان است.");return this.connection.begin();}
  async poll(){const result=await this.connection.poll();if(!result.pending)try{await this.identity();}catch(error){await this.connection.logout();throw error;}return result;}
  async disconnect(){await this.load();this.cancelCloudReauthorization();if(this.#grantWrite)await this.#grantWrite;this.connection.device=null;if(this.connection.credentials)await this.connection.logout();this.jobs.clear();}
  async rpc(method,params={},binding){
    const token=this.connection.credentials?.token||binding?.token,baseToken=this.account.credentials?.token;
    await this.identity();
    if(binding&&(!token||binding.token!==token||this.connection.credentials?.token!==token||baseToken!==this.account.credentials?.token||!binding.current()))throw Error("PaastaCloud account changed.");
    const response=await this.connection.request("/api/mcp",{method:"POST",...(binding?{token}:{}),body:{jsonrpc:"2.0",id:++this.rpcId,method,params}});
    if(response.error||response.result?.isError)throw new Error(response.error?.message||response.result?.content?.[0]?.text||"درخواست MCP پاستا انجام نشد.");
    return response.result;
  }
  async tools(){
    const result=await this.rpc("tools/list");
    const found=new Set();
    const safe=(Array.isArray(result?.tools)?result.tools:[]).filter(tool=>{
      const name=tool?.name;
      if(found.has(name)||!(readNames.has(name)||mutationNames.has(name)&&name!==sourceTool.name))return false;
      found.add(name);return true;
    }).map(tool=>({...tool,annotations:{...tool.annotations,readOnlyHint:readNames.has(tool.name)}}));
    return [...safe,sourceTool,statusTool];
  }
  async bindRead(){
    const identity=await this.identity();
    const token=this.connection.credentials?.token,baseToken=this.account.credentials?.token;
    if(!token||!baseToken)throw Error("PaastaCloud connection is not active.");
    const isCurrent=()=>token===this.connection.credentials?.token&&baseToken===this.account.credentials?.token;
    return {request:async path=>{
      if(!isCurrent())throw Error("PaastaCloud account changed.");
      const history=typeof path==="string"&&/^\/api\/projects\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\/deployments$/.exec(path);
      let value;
      try{value=await this.connection.request(path,{token});}
      catch(error){if(path!=="/api/projects"&&!history)throw error;}
      if(!isCurrent())throw Error("PaastaCloud account changed.");
      // Deployment device credentials have documented CLI/MCP grants, not broad console REST access.
      if(path==="/api/projects"&&!Array.isArray(value?.projects)){
        const cli=await this.connection.request("/api/cli/context",{token});
        value={projects:cli?.projects};
      }else if(history&&!Array.isArray(value?.deployments)){
        const result=await this.rpc("tools/call",{name:"paasta.list_deployments",arguments:{project:history[1]}},{token,current:isCurrent});
        const data=result?.structuredContent;
        value={deployments:data?.deployments??data?.items};
      }
      if(!isCurrent())throw Error("PaastaCloud account changed.");
      return value;
    },verify:async()=>isCurrent()&&sameAccount(identity,await this.identity())&&isCurrent()};
  }
  async context(){
    await this.identity();
    const context=await this.connection.request("/api/cli/context");
    if(!Array.isArray(context.plans)||!Array.isArray(context.clusters))throw new Error("فهرست پلن‌ها و ناحیه‌های پاستا معتبر نیست.");
    if(Array.isArray(context.projects))return context;
    // The documented public context includes plans/clusters, but not project rows.
    const {projects}=await this.connection.request("/api/projects");
    if(!Array.isArray(projects))throw new Error("فهرست پروژه‌های پاستا معتبر نیست.");
    return {...context,projects};
  }
  async request(name,args={}){
    if(!args||typeof args!=="object"||Array.isArray(args))throw new Error("درخواست انتشار معتبر نیست.");
    if(name==="paasta.get_deployment_request")return this.status(args.id);
    if(mutationNames.has(name)&&Object.keys(args).some(key=>!(name==="paasta.deploy_source"?["name","billing","plan","region"]:["project"]).includes(key)))throw new Error("آرگومان این عملیات معتبر نیست؛ مسیر و مجوز انتشار از درخواست مدل گرفته نمی‌شود.");
    const tools=await this.tools(),tool=tools.find(tool=>tool.name===name);
    if(!tool)throw new Error("این ابزار در حساب پاستا در دسترس نیست.");
    if(readNames.has(name))return this.rpc("tools/call",{name,arguments:args});
    if(!mutationNames.has(name))throw new Error("این عملیات از پاستاکد مجاز نیست.");
    if([...this.jobs.values()].filter(job=>["review","deploying"].includes(job.status)).length>=10)throw new Error("ابتدا درخواست‌های انتشار قبلی را بررسی کنید.");
    const identity=await this.identity();
    for(const [id,job] of this.jobs)if(this.jobs.size>=100&&!["review","deploying"].includes(job.status))this.jobs.delete(id);
    const context=await this.context();
    const project=name==="paasta.deploy_source"?(args.name||basename(this.workspace).toLowerCase().replace(/[^a-z0-9-]/g,"-").slice(0,63)):args.project;
    if(!slug(project))throw new Error("نام پروژه باید از حروف کوچک انگلیسی، عدد و خط تیره باشد.");
    const existing=context.projects.find(item=>item?.name===project);
    const existingID=existing?.id;
    if(existing&&(typeof existingID!=="string"||!existingID.length||existingID.length>160))throw new Error("شناسهٔ پروژهٔ مقصد مشخص نیست. ابتدا مقصد را در کنسول پاستا بررسی کنید.");
    if(name!=="paasta.deploy_source"&&!existing)throw new Error("پروژهٔ انتخاب‌شده در این حساب پیدا نشد.");
    const plan=context.plans.find(plan=>plan.id===(existing?.service_plan_id||args.plan))||(!existing&&!args.plan?context.plans[0]:null);
    const region=context.clusters.find(region=>region.id===(existing?.cluster_id||args.region))||(!existing&&!args.region?context.clusters[0]:null);
    const billing=existing?.billing_mode||args.billing||"payg";
    if(!plan||!region||!["payg","monthly"].includes(billing))throw new Error("پلن، منطقه یا روش پرداخت در دسترس نیست.");
    const reviewPrice=billing==="monthly"?plan.monthly_price_toman:plan.hourly_price_toman;
    if(!verifiedPrice(reviewPrice))throw new Error("تعرفهٔ مقصد مشخص نیست؛ برای جلوگیری از هزینهٔ نامعلوم انتشار شروع نشد.");
    let source;
    if(name==="paasta.deploy_source"){
      // Never accept a model-selected path, shell flag, environment value or confirmation bit.
      source=await this.execute(["deploy",await realpath(this.workspace),"--dry-run","--json","--hash"],{cwd:this.workspace});
      if(!/^[0-9a-f]{64}$/.test(source.archiveSha256)||!Array.isArray(source.files)||source.files.length===0)throw new Error("پیش‌نمایش سورس معتبر نیست.");
    }
    const job={id:randomUUID(),name,project,targetID:existingID??null,plan,region,billing,source,identity,status:"review",expires:Date.now()+300000,createdAt:Date.now()};
    this.jobs.set(job.id,job);return this.publicJob(job);
  }
  publicJob(job){return {id:job.id,name:job.name,project:job.project,status:job.status,expires:job.expires,plan:job.plan,region:job.region,billing:job.billing,source:job.source,createdAt:job.createdAt,deployId:job.deployId,result:job.result,error:job.error};}
  async job(id){const job=this.jobs.get(id);if(!job)throw new Error("درخواست انتشار پیدا نشد.");if(!sameAccount(job.identity,await this.identity()))throw new Error("این درخواست متعلق به حساب فعلی نیست.");return job;}
  async approve(id){
    const job=await this.job(id);
    if(job.status!=="review")throw new Error("این درخواست قبلاً پاسخ گرفته است؛ انتشار دوباره آغاز نمی‌شود.");
    if(job.expires<Date.now()){job.status="expired";throw new Error("مهلت پیش‌نمایش تمام شده است. دوباره بررسی کنید.");}
    job.status="deploying"; // Consume consent before any awaited operation or upload.
    void this.executeJob(job);return this.publicJob(job);
  }
  async reject(id){const job=await this.job(id);if(job.status!=="review")throw new Error("درخواست دیگر در انتظار تأیید نیست.");job.status="rejected";return this.publicJob(job);}
  async executeJob(job){
    try{
      const token=this.connection.credentials?.token,clientToken=this.account.credentials?.token;
      const sameCredentials=()=>!!token&&!!clientToken&&token===this.connection.credentials?.token&&clientToken===this.account.credentials?.token;
      const current=await this.context();const plan=current.plans.find(plan=>plan.id===job.plan.id);
      const project=current.projects.find(project=>project?.name===job.project);
      const targetChanged=job.targetID===null?Boolean(project):project?.id!==job.targetID;
      if(targetChanged)throw new Error("پروژهٔ مقصد بعد از بررسی تغییر کرده است. پیش‌نمایش تازه بگیرید.");
      if(!plan||plan.hourly_price_toman!==job.plan.hourly_price_toman||plan.monthly_price_toman!==job.plan.monthly_price_toman||!current.clusters.some(region=>region.id===job.region.id)||
        (project&&(project.service_plan_id!==job.plan.id||project.cluster_id!==job.region.id||project.billing_mode!==job.billing)))throw new Error("مقصد یا قیمت تغییر کرده است. پیش‌نمایش تازه بگیرید.");
      if(!sameCredentials()||!sameAccount(job.identity,await this.identity())||!sameCredentials())throw new Error("حساب انتشار تغییر کرد؛ پیش‌نمایش تازه بگیرید.");
      if(job.name==="paasta.deploy_source"){
        const result=await this.execute(["deploy",this.workspace,"--yes","--json","--detach","--no-env","--no-addons","--name",job.project,"--plan",job.plan.id,"--region",job.region.id,"--billing",job.billing,"--source-sha256",job.source.archiveSha256],{token,origin:this.connection.origin,cwd:this.workspace});
        if(typeof result.deployment!=="string"||result.status!=="queued")throw new Error("نتیجهٔ انتشار روشن نیست. وضعیت پروژه را پیش از تلاش دوباره بررسی کنید.");
        job.deployId=result.deployment;job.result=result;
      }else{
        const result=await this.rpc("tools/call",{name:job.name,arguments:{project:job.project}},{token,current:sameCredentials});
        job.result=result.structuredContent||result;
        if(job.name==="paasta.redeploy_git")job.deployId=job.result.deployment;else job.status="complete";
      }
    }catch(error){job.status="failed";job.error=error.message;}
  }
  async status(id){
    const job=await this.job(id);
    if(job.status==="deploying"&&job.deployId){
      try{
        const path="/api/projects/deploy/"+encodeURIComponent(job.deployId);
        const result=await this.connection.request(path);
        job.error=undefined;
        // Don't let a separate logs:read scope failure mask successful status.
        let logs=typeof result.logs==="string"?result.logs:job.result?.logs;
        try{
          const log=await this.connection.request(path+"/logs");
          if(typeof log.logs==="string")logs=log.logs;
        }catch{/* Old consoles may inline logs; status stays usable without log scope. */}
        job.result={...job.result,status:result.status,domain:result.domain??job.result?.domain,logs:typeof logs==="string"?logs.slice(-8000):""};
        if(result.status==="ready")job.status="ready";
        if(["failed","canceled"].includes(result.status)){job.status="failed";job.error=result.error||"انتشار کامل نشد. گزارش پروژه را بررسی کنید.";}
      }catch(error){job.error=error.message;} // Observe only; never repeat an ambiguous deployment.
    }
    return this.publicJob(job);
  }
}
