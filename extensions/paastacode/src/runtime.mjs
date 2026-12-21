import {startTaskBudgetRelay} from './task-budget-relay.mjs';
import {spawn} from "node:child_process";
import {createRequire} from "node:module";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join,resolve,dirname} from "node:path";
import {mkdir,realpath,readFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import {stateHome} from "./account.mjs";
import {codingModels,modelOptions} from "./models.mjs";
import {callV2,mcpConfigV2,ENGINE_VERSION} from "./engine-v2.mjs";

import {startOutboundProxy} from './outbound-proxy.mjs';

const require=createRequire(import.meta.url);
export function engineCommand(args,options={}){
  const packaged=fileURLToPath(new URL("../engine/opencode"+(process.platform==="win32"?".exe":""),import.meta.url)).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  if(existsSync(packaged))return spawn(packaged,args,{windowsHide:true,...options});
  const metadata=require("@opencode/cli/package.json");
  const bin=resolve(dirname(require.resolve("@opencode/cli/package.json")),metadata.bin.opencode);
  return bin.endsWith('.cjs')?spawn(process.execPath,[bin,...args],{windowsHide:true,...options}):spawn(bin,args,{windowsHide:true,...options});
}
export function providerConfig(models,key,origin,profile){
  const eligible=codingModels(models);
  if(!eligible.length)throw new Error("مدل مناسب کدنویسی در کاتالوگ فعال پاستا پیدا نشد.");
  const defaultModel=modelOptions(eligible,profile).defaultModel;
  return {enabled_providers:["paasta"],model:"paasta/"+defaultModel,small_model:"paasta/"+defaultModel,
    provider:{paasta:{npm:"@opencode/ai/providers/openai-compatible",name:"پاستا",options:{baseURL:origin+"/api/ai/v1",apiKey:key},
      models:Object.fromEntries(eligible.map(m=>[m.id,{name:m.name||m.id,toolcall:true,attachment:m.input_modalities?.some(v=>v==="image"||v==="file")||false,modalities:{input:["text",...(m.input_modalities||[]).filter(v=>["image","pdf"].includes(v)||v==="file").map(v=>v==="file"?"pdf":v)],output:["text"]},
        limit:{context:Number(m.context_length)||32000,output:Number(m.max_output_tokens)||4096}}]))}},
    share:"disabled",autoupdate:false,plugin:[],permission:{"*":"ask",read:{"*":"allow","*.env":"deny","*.env.*":"deny","*.pem":"deny","*.key":"deny"},glob:"allow",grep:"allow",skill:"allow",external_directory:"deny",question:"deny"},
    agent:{build:{prompt:"با کاربر فارسی صحبت کن. کد، مسیرها، شناسه‌ها و دستورها را با زبان و قالب اصلی نگه دار. پیش از تغییر، پروژه را بررسی کن. نتیجهٔ واقعی و محدودیت‌ها را شفاف بگو."},
      "paasta-plan":{mode:"primary",description:"برنامه‌ریزی فقط‌خواندنی",permission:{"*":"deny",read:"allow",glob:"allow",grep:"allow",skill:"allow"},prompt:"با کاربر فارسی صحبت کن. پروژه را فقط با خواندن و جستجو بررسی کن و مهارت مرتبط را بخوان. هیچ فایل، دستور، عامل دیگر یا ابزار MCP اجرا نکن. یک برنامهٔ کوتاه شامل مراحل، فایل‌های مرتبط، معیار پذیرش و تست‌ها بنویس. اگر درخواست صرفاً پرسش است، پاسخ آن را مشخص کن و تغییر فایل پیشنهاد نده. مرحلهٔ بعد به مدل کدنویسی سپرده می‌شود."}}};
}
// Catalogue ranking and display names can change independently of engine capabilities.
export function modelCapabilities(model){
  if(!model)return null;
  return JSON.stringify({toolcall:model.toolcall,attachment:model.attachment,
    input:[...new Set(model.modalities.input)].sort(),output:[...new Set(model.modalities.output)].sort(),
    context:model.limit.context,outputLimit:model.limit.output});
}
export class CodeRuntime{
  constructor(workspace){this.workspace=resolve(workspace);this.process=null;this.url=null;this.password=randomBytes(32).toString("base64url");}
  async start(config,{proxy}={}){
    this.workspace=await realpath(this.workspace);
    const uiRoots=process.env.PAASTACODE_UI_DIR?[process.env.PAASTACODE_UI_DIR]:[fileURLToPath(new URL('../engine-ui/',import.meta.url)),fileURLToPath(new URL('../../../packages/desktop/target/web/',import.meta.url))];
    this.uiDirectory=uiRoots.find(root=>existsSync(join(root,'paastacode-ui.json')))||null;
    if(existsSync(fileURLToPath(new URL('../engine/opencode'+(process.platform==='win32'?'.exe':''),import.meta.url)))&&!this.uiDirectory)throw new Error('بستهٔ رابط پاستاکد پیدا نشد؛ برنامه را دوباره نصب کنید.');
    if(process.env.PAASTACODE_UI_DIR&&!this.uiDirectory)throw new Error('بستهٔ رابط پاستاکد ساخته نشده است.');
    if(this.uiDirectory){const metadata=JSON.parse(await readFile(join(this.uiDirectory,'paastacode-ui.json'),'utf8'));if(metadata.brand!=='PaastaCode'||metadata.engineVersion!==ENGINE_VERSION)throw new Error('نسخهٔ رابط پاستاکد با موتور هماهنگ نیست.');}
    if(this.budgetBridge){this.budgetRelay=await startTaskBudgetRelay({upstream:config.provider.paasta.options.baseURL,apiKey:config.provider.paasta.options.apiKey,bridge:this.budgetBridge});config={...config,provider:{...config.provider,paasta:{...config.provider.paasta,options:{...config.provider.paasta.options,baseURL:this.budgetRelay.baseURL,apiKey:this.budgetRelay.apiKey}}}};}
    this.skillPaths=config.skills?.paths||[];
    if(this.skillPaths.length)config={...config,permission:{...config.permission,external_directory:{'*':'deny',...Object.fromEntries(this.skillPaths.flatMap(path=>[[path,'allow'],[path.replaceAll('\\','/')+'/**','allow']]))}}};
    const home=join(stateHome,"engine",this.identity||"local");await mkdir(home,{recursive:true,mode:0o700});
    this.proxy=await startOutboundProxy(proxy,config.provider?.paasta?.options?.baseURL);
    this.instructionPaths=config.instructions||[];
    const engineConfig={...config,instructions:undefined,...(config.mcp?{mcp:{servers:Object.fromEntries(Object.entries(config.mcp).map(([name,value])=>[name,mcpConfigV2(value)]))}}:{})};
    try{this.process=engineCommand(["serve","--hostname","127.0.0.1","--port","0"],{detached:process.platform!=="win32",cwd:this.workspace,stdio:["ignore","pipe","pipe"],env:{
      ...process.env,...this.proxy?.env,XDG_CONFIG_HOME:join(home,"config"),XDG_DATA_HOME:join(home,"data"),XDG_CACHE_HOME:join(home,"cache"),
      OPENCODE_SERVER_PASSWORD:this.password,OPENCODE_CONFIG_CONTENT:JSON.stringify(engineConfig),
      OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_DISABLE_CLAUDE_CODE:"true",OPENCODE_DISABLE_AUTOUPDATE:"true"}});}catch{await this.stop();throw new Error("موتور کدنویسی شروع نشد.");}
    const engineProcess=this.process;
    await new Promise((resolveReady,reject)=>{
      const timeout=setTimeout(()=>reject(new Error("موتور کدنویسی شروع نشد. دوباره تلاش کنید.")),45000);
      const done=(error)=>{clearTimeout(timeout);error?reject(error):resolveReady();};
      let buffer="";
      this.process.stdout.on("data",chunk=>{
        buffer=(buffer+chunk).slice(-4096);
        const match=buffer.match(/http:\/\/127\.0\.0\.1:(\d+)/);
        if(match){this.url=match[0];done();}
      });
      this.process.stderr.resume(); // Never copy engine diagnostics, prompts or credentials to the console.
      engineProcess.once("error",()=>done(new Error("موتور کدنویسی شروع نشد.")));engineProcess.once("exit",()=>{if(this.process===engineProcess){this.url=null;void this.stop();}done(new Error("موتور کدنویسی متوقف شد."));});
    }).catch(async error=>{await this.stop();throw error;});
    try{
      if((await this.call("/global/health")).version!==ENGINE_VERSION)throw new Error('نسخهٔ موتور پاستاکد با برنامه هماهنگ نیست.');
      await this.call("/path",{timeout:60000});
      // v2 opens HTTP before its location plugins finish. Do not admit prompts
      // or expose Rune until the configured catalogue and provider policy exist.
      const deadline=Date.now()+60000;
      while(true){
        const {data}=await this.requestV2("/api/model");
        const modelsReady=!config.provider?.paasta||data.length&&data.every(model=>model.providerID==="paasta")&&Object.keys(config.provider.paasta.models).every(id=>data.some(model=>model.id===id));
        const servers=config.mcp?(await this.requestV2('/api/mcp')).data:[];
        const toolsReady=!config.mcp||Object.keys(config.mcp).every(name=>servers.some(server=>server.name===name&&server.status.status!=='pending'));
        const migration=await this.requestV2('/api/experimental/migration/v1');
        if(migration.status==='error')throw new Error('انتقال تاریخچه به موتور جدید کامل نشد.');
        if(modelsReady&&toolsReady&&migration.status==='completed')break;
        if(Date.now()>deadline)throw new Error("کاتالوگ مدل‌های پاستا در موتور جدید آماده نشد.");
        await new Promise(resolveReady=>setTimeout(resolveReady,100));
      }
    }catch(error){await this.stop();throw error;}
    return this;
  }
  async call(path,options){return callV2(this,path,options);}
  async prepareSession(id){
    if(!this.instructionPaths?.length)return;
    const value=(await Promise.all(this.instructionPaths.map(path=>readFile(path,'utf8')))).join('\n\n');
    await this.requestV2('/api/experimental/session/'+encodeURIComponent(id)+'/instructions/entries/paastacode-project',{method:'PUT',body:{value}});
  }
  async requestV2(path,{method="GET",body,timeout=20000}={}){
    if(!this.url)throw new Error("موتور کدنویسی هنوز آماده نیست.");
    const url=new URL(this.url+path);url.searchParams.set("location[directory]",this.workspace);
    const response=await fetch(url,{method,headers:{Authorization:"Basic "+Buffer.from("opencode:"+this.password).toString("base64"),"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout)});
    if(!response.ok)throw new Error("درخواست موتور کدنویسی ناموفق بود ("+response.status+").");
    return response.status===204?null:response.json();
  }
  async stop(){
    const relay=this.budgetRelay;this.budgetRelay=null;await relay?.close();
    const child=this.process,proxy=this.proxy;this.process=null;this.url=null;this.proxy=null;
    await proxy?.close();
    if(child&&child.exitCode===null)await new Promise((resolveStop,rejectStop)=>{
      const kill=signal=>{try{if(process.platform!=="win32"&&child.pid)process.kill(-child.pid,signal);else child.kill(signal);}catch(error){if(error.code!=="ESRCH"&&!(error.code==="EPERM"&&(child.exitCode!==null||child.signalCode!==null)))throw error;}};
      const done=error=>{clearTimeout(timer);child.off("exit",exited);error?rejectStop(error):resolveStop();};
      const exited=()=>{try{if(process.platform!=="win32")kill("SIGKILL");done();}catch(error){done(error);}};
      const timer=setTimeout(()=>{try{kill("SIGKILL");done();}catch(error){done(error);}},3000);
      child.once("exit",exited);try{kill("SIGTERM");}catch(error){done(error);}
    });
  }
}
export const normalizedPath=workspace=>process.platform==="win32"?resolve(workspace).toLowerCase():resolve(workspace);
export const workspaceKey=workspace=>createHash("sha256").update(normalizedPath(workspace)).digest("hex").slice(0,24);
export function paastaMcpConfig(workspace){
  const bridge=fileURLToPath(new URL("../bin/mcp.mjs",import.meta.url)).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  return {type:"local",command:[process.execPath,bridge,"--workspace="+workspace],environment:{ELECTRON_RUN_AS_NODE:"1",PAASTACODE_HOME:stateHome},enabled:true};
}
