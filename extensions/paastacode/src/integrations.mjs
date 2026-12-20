import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPrivate,writePrivate,stateHome} from './account.mjs';
import {mcpPresets,skillPresets,presetSkill} from './integration-catalog.mjs';
import {proxySettings} from './outbound-proxy.mjs';
import {isPublicMcp,publicMcpIds,publicMcpConfig,publicMcpPresets,publicMcpEndpoint} from './public-mcp.mjs';
import {effectiveSkills,isDefaultSkill} from './default-skills.mjs';
import {helperTools,workspaceBatchParallelism} from "./workspace-helpers.mjs";
import {changeFileTool} from "./workspace-change.mjs";
import {createMessengerMcp,sendApprovedMessengerText} from './messenger-mcp.mjs';
import {messengerProviders,validMessengerDestination} from './agent-teams.mjs';

const namePattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function integrationName(value){if(typeof value!=='string'||value.length>64||!namePattern.test(value)||['paasta','browser','constructor','prototype'].includes(value))throw new Error('نام باید انگلیسی کوچک باشد؛ برای جدا کردن واژه‌ها از خط تیره استفاده کنید.');return value;}
function strings(value){if(value===undefined)return {};if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>32||Object.entries(value).some(([key,value])=>!key||key.length>128||typeof value!=='string'||value.length>8192||/[\r\n\0]/.test(key+value)))throw new Error('متغیرها و هدرها باید یک شیء JSON با مقدارهای متنی باشند.');return {...value};}
export function mcpConfig(value){
  if(!value||typeof value!=='object'||!['local','remote'].includes(value.type))throw new Error('نوع اتصال MCP معتبر نیست.');
  const config={type:value.type,enabled:value.enabled!==false,timeout:15000};
  if(value.type==='local'){
    if(!Array.isArray(value.command)||!value.command.length||value.command.length>32||value.command.some(v=>typeof v!=='string'||!v||v.length>4096||v.includes('\0')))throw new Error('فرمان باید آرایهٔ JSON شامل برنامه و آرگومان‌های آن باشد.');
    config.command=[...value.command];config.environment=strings(value.environment);
  }else{
    let url;try{url=new URL(value.url);}catch{throw new Error('نشانی MCP معتبر نیست.');}
    if(url.username||url.password||url.hash||url.search||!['https:','http:'].includes(url.protocol)||(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new Error('نشانی HTTPS وارد کنید؛ HTTP فقط برای سرور روی همین دستگاه مجاز است.');
    if(url.href.length>2048)throw new Error('نشانی MCP بیش از حد طولانی است.');config.url=url.href;config.headers=strings(value.headers);if(value.oauth===false)config.oauth=false;
    else if(value.oauth!==undefined){const oauth=strings(value.oauth);if(Object.keys(oauth).some(k=>!['clientId','clientSecret','scope'].includes(k)))throw new Error('تنظیمات OAuth معتبر نیست.');config.oauth=oauth;}
  }
  return config;
}
export function skillBundle(input){
  const name=integrationName(input?.name),description=input.description?.trim();
  if(typeof description!=='string'||!description||description.length>1024||/[\r\n\0]/.test(description))throw new Error('توضیح کوتاهی برای زمان استفاده از مهارت بنویسید.');
  if(typeof input.instructions!=='string'||!input.instructions.trim()||Buffer.byteLength(input.instructions)>128000)throw new Error('دستورهای مهارت را بنویسید؛ حداکثر ۱۲۸ کیلوبایت.');
  const files=input.files||[];if(!Array.isArray(files)||files.length>64)throw new Error('هر مهارت حداکثر ۶۴ فایل همراه دارد.');
  let size=Buffer.byteLength(input.instructions);const names=new Set();
  for(const file of files){
    if(typeof file.path!=='string'||file.path.length>240||/[\\:\0]/.test(file.path)||file.path.startsWith('/')||file.path.split('/').some(p=>!p||p==='.'||p==='..')||file.path.toLowerCase()==='skill.md'||names.has(file.path.toLowerCase())||typeof file.data!=='string'||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data))throw new Error('مسیر یا محتوای فایل همراه مهارت معتبر نیست.');
    names.add(file.path.toLowerCase());size+=Buffer.byteLength(file.data,'base64');
  }
  if(size>750000)throw new Error('حجم کل مهارت باید کمتر از ۷۵۰ کیلوبایت باشد.');
  return {name,description,instructions:input.instructions,files:files.map(f=>({path:f.path,data:f.data})),enabled:input.enabled!==false};
}
export function parseSkillMarkdown(text){
  const match=text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);if(!match)throw new Error('فایل SKILL.md باید نام و توضیح YAML داشته باشد.');
  const name=match[1].match(/^name:\s*["']?([a-z0-9-]+)["']?\s*$/m)?.[1];
  const description=match[1].match(/^description:\s*(.+)(?:\r?\n[ \t]+[^\r\n]+)*/m)?.[0].replace(/^description:\s*/,'').replace(/^[>|][-+]?\s*/,'').replace(/\s*\r?\n\s*/g,' ').replace(/^["']|["']$/g,'');
  return skillBundle({name,description,instructions:match[2]});
}
export class WorkspaceIntegrations{
  constructor(workspace,identity,{home=stateHome,cloud=false,messengerFetch}={}){const key=createHash('sha256').update(identity+'\0'+workspace).digest('hex');this.root=join(home,'integrations',key);this.path=join(this.root,'settings.json');this.pending=Promise.resolve();this.cloud=cloud;this.messengerFetch=messengerFetch;}
  engineName(name){return name.slice(0,20)+'_'+createHash('sha256').update(this.root+'\0'+name).digest('hex').slice(0,8);}
  async read(){return await readPrivate(this.path)||{servers:{},skills:{},browser:false};}
  change(work){const result=this.pending.then(async()=>{const state=await this.read();await work(state);await writePrivate(this.path,state);return state;});this.pending=result.catch(()=>{});return result;}
  async validateMessenger(member,state){
    const {connector,action}=member;
    const cfg=(state??await this.read()).messengers?.[connector];
    if(!messengerProviders.has(connector)||connector==='eitaa'||!cfg||
       !['identity','destination','send','edit'].includes(action)||
       action!=='identity'&&!cfg.destinations.includes(member.args?.destination))throw new Error('اتصال یا مقصد فقط‌خواندنی این مرحله فعال نیست.');
    return cfg;
  }
  async runMessenger(member){
    if(!['identity','destination'].includes(member.action))throw new Error('عملیات فقط‌خواندنی معتبر نیست.');
    const cfg=await this.validateMessenger(member);
    const bridge=createMessengerMcp({bots:{[member.connector]:cfg},fetcher:this.messengerFetch});
    const result=await bridge.dispatch({jsonrpc:'2.0',id:1,method:'tools/call',params:{
      name:member.action==='identity'?'messenger_identity':'messenger_destination',
      arguments:{provider:member.connector,...(member.action==='destination'?{id:member.args.destination}:{})}
    }});
    if(result?.error||result?.result?.isError)throw new Error('اتصال خواندنی پیام‌رسان پاسخ معتبر نداد. توکن و دسترسی مقصد را بررسی کنید.');
    return JSON.parse(result.result.content[0].text);
  }
  async writeMessenger(member){
    if(!['send','edit'].includes(member.action))throw Object.assign(new Error('عملیات پیام‌رسان معتبر نیست.'),{outcome:'rejected'});
    const cfg=await this.validateMessenger(member);
    return sendApprovedMessengerText({provider:member.connector,token:cfg.token,destination:member.args.destination,text:member.args.text,
      ...(member.action==='edit'?{messageId:member.args.messageId}:{}),fetcher:this.messengerFetch});
  }
  async configureMessenger(input){
    const {provider,action}=input;
    if(!messengerProviders.has(provider)||!['save','test','remove'].includes(action))throw new Error('عملیات پیام‌رسان معتبر نیست.');
    if(action==='test'){
      const state=await this.read(),cfg=state.messengers?.[provider];
      if(!cfg)throw new Error('اول اتصال را ذخیره کنید.');
      if(provider==='eitaa')return {verified:false,message:'قالب ذخیره شده است؛ مسیر تست فقط‌خواندنی ایتایار تأیید نشده و درخواستی ارسال نشد.'};
      const identity=await this.runMessenger({connector:provider,action:'identity'});
      await this.change(s=>{if(s.messengers?.[provider]?.token===cfg.token)s.messengers[provider].tested=true;});
      return {verified:true,identity,message:'هویت ربات تأیید شد؛ پیامی خوانده یا ارسال نشد.'};
    }
    await this.change(state=>{
      state.messengers??={};
      if(action==='remove'){delete state.messengers[provider];return;}
      const token=typeof input.token==='string'?input.token.trim():'',raw=input.destinations??[];
      if(!/^[A-Za-z0-9_:-]{5,256}$/.test(token)||!Array.isArray(raw)||raw.length>50||raw.some(value=>!(provider==='eitaa'?typeof value==='string'&&/^(?:-?\d{1,35}|@?[a-zA-Z0-9_]{2,64})$/.test(value):validMessengerDestination(value))))throw new Error('توکن یا فهرست مقصدهای پیام‌رسان معتبر نیست.');
      const destinations=[...new Set(raw)];
      // Share the adapter's own validation; do not make a network request on save.
      if(provider!=='eitaa')createMessengerMcp({bots:{[provider]:{token,destinations}}});
      state.messengers[provider]={token,destinations,tested:false};
    });
    return {ok:true};
  }
  defaultMcpEntries(state){
    if(this.cloud)return [];
    return publicMcpIds.filter(name=>!Object.hasOwn(state.servers||{},name)).map(name=>[name,state.defaultMcpOptOut?.[name]!==true]);
  }
  async update(input){
    if(input?.kind==='mcp'&&isPublicMcp(input.name)&&!this.cloud){
      const state=await this.read();
      if(!Object.hasOwn(state.servers||{},input.name))return this.change(current=>{
        if(Object.hasOwn(current.servers||{},input.name))throw Error('این نام توسط اتصال دستی استفاده شده است.');
        if(input.action!=='preset'&&input.action!=='remove'&&(input.action!=='toggle'||typeof input.enabled!=='boolean'))
          throw Error('اتصال داخلی فقط با روشن یا خاموش‌کردن تغییر می‌کند؛ برای اتصال شخصی از نام دیگری استفاده کنید.');
        current.defaultMcpOptOut??={};
        if(input.action==='remove'||input.action==='toggle'&&!input.enabled)current.defaultMcpOptOut[input.name]=true;
        else delete current.defaultMcpOptOut[input.name];
      });
    }
    if(this.cloud&&input.kind==='browser'&&input.enabled)throw new Error('مرورگر در فضای ابری هنوز در دسترس نیست. MCP و مهارت‌ها قابل استفاده‌اند.');
    if(this.cloud&&input.kind==='mcp'&&input.action==='preset'&&input.name==='figma-desktop')throw new Error('برای فضای ابری، اتصال آنلاین Figma را انتخاب کنید.');
    if(input.kind==='proxy')return this.change(s=>{s.proxy=proxySettings(input,s.proxy);});
    if(input.action==='preset'){
      const preset=(input.kind==='mcp'?mcpPresets:input.kind==='skill'?skillPresets:[]).find(item=>item.id===input.name);
      if(!preset)throw new Error('گزینهٔ آماده پیدا نشد.');
      if(input.kind==='mcp'){
        if(preset.setupKind==='messenger')throw new Error('این پیام‌رسان فرم تنظیم جداگانه دارد.');
        const token=typeof input.token==='string'?input.token.trim():'';
        if(preset.id==='github'&&!/^[A-Za-z0-9_]{20,250}$/.test(token))throw new Error('توکن GitHub معتبر نیست.');
        input={kind:'mcp',action:'install',name:preset.id,config:{type:'remote',url:preset.url,
          ...(preset.id==='github'?{headers:{Authorization:'Bearer '+token},oauth:false}:preset.id==='microsoft-learn'?{oauth:false}:{})}};
      }
      else{const bundle=await presetSkill(preset.id);input={...parseSkillMarkdown(bundle.markdown),files:bundle.files,kind:'skill',action:'install'};}
    }
    if(input.kind==='browser'){if(typeof input.enabled!=='boolean')throw new Error('وضعیت مرورگر معتبر نیست.');return this.change(s=>{s.browser=input.enabled;});}
    if(!['mcp','skill'].includes(input.kind))throw new Error('نوع ابزار معتبر نیست.');const name=integrationName(input.name);
    return this.change(state=>{const entries=input.kind==='mcp'?state.servers:state.skills;
      if(input.kind==='skill'&&!this.cloud&&isDefaultSkill(name)){
        if(input.action==='remove'){state.defaultSkillOptOut??={};state.defaultSkillOptOut[name]=true;delete entries[name];return;}
        if(input.action==='toggle'&&!Object.hasOwn(entries,name)&&typeof input.enabled==='boolean'){
          state.defaultSkillOptOut??={};
          if(input.enabled)delete state.defaultSkillOptOut[name];else state.defaultSkillOptOut[name]=true;
          return;
        }
      }
      if(input.action==='remove'){delete entries[name];return;}
      if(input.action==='toggle'){if(!entries[name]||typeof input.enabled!=='boolean')throw new Error('ابزار پیدا نشد.');entries[name].enabled=input.enabled;return;}
      if(input.action==='install'&&entries[name])throw new Error('این مورد قبلاً اضافه شده است؛ از فهرست نصب‌شده‌ها فعالش کنید.');
      if(!['save','install'].includes(input.action))throw new Error('عملیات معتبر نیست.');if(!entries[name]&&Object.keys(entries).length>=32)throw new Error('حداکثر ۳۲ مورد برای هر پروژه فعال کنید.');
      entries[name]=input.kind==='mcp'?mcpConfig(input.config):skillBundle(input);
    });
  }
  async config(){
    const state=await this.read(),skillsPath=join(this.root,'skills-'+randomUUID());await mkdir(skillsPath,{recursive:true,mode:0o700});
    for(const skill of Object.values(effectiveSkills(state,{cloud:this.cloud})).filter(s=>s.enabled)){
      const directory=join(skillsPath,skill.name);await mkdir(directory,{mode:0o700});
      await writeFile(join(directory,'SKILL.md'),'---\nname: '+skill.name+'\ndescription: '+JSON.stringify(skill.description)+'\n---\n\n'+skill.instructions,{mode:0o600});
      for(const file of skill.files){const target=join(directory,...file.path.split('/'));await mkdir(join(target,'..'),{recursive:true,mode:0o700});await writeFile(target,Buffer.from(file.data,'base64'),{mode:0o600});}
    }
    // Keep the previous materialization until the engine has switched; no project files are edited.
    const old=this.materialized;this.materialized=skillsPath;this.previous=old;
    const mcp=Object.fromEntries([
      ...Object.entries(state.servers).map(([name,config])=>[this.engineName(name),config]),
      ...this.defaultMcpEntries(state).map(([name,enabled])=>[this.engineName(name),publicMcpConfig(name,enabled)])
    ]);if(state.browser&&!this.cloud)mcp.browser=browserConfig();
    return {mcp,skills:{paths:[skillsPath]}};
  }
  async cleanPrevious(){if(this.previous){await rm(this.previous,{recursive:true,force:true});this.previous=null;}}
  async publicState(runtime){
    const state=await this.read();let statuses={};if(runtime)try{statuses=await runtime.call('/mcp');}catch{}
    // Engine errors can contain remote response bodies, headers or credentials; never forward them.
    return {cloud:this.cloud,workspaceTools:this.cloud?null:{parallel:workspaceBatchParallelism,names:[...helperTools,changeFileTool].map(tool=>tool.name)},catalog:{mcp:this.cloud?mcpPresets.filter(p=>p.id!=='figma-desktop'):[...publicMcpPresets,...mcpPresets],skills:skillPresets},proxy:{enabled:!!state.proxy?.enabled,url:state.proxy?.url||'http://127.0.0.1:2080',username:state.proxy?.username||'',hasPassword:!!state.proxy?.password},servers:[
      ...this.defaultMcpEntries(state).map(([name,enabled])=>{
        const preset=publicMcpPresets.find(p=>p.id===name),local=statuses[this.engineName(name)]?.status;
        return {name,type:'local',managed:true,label:preset.name,displayName:preset.name,keywords:preset.keywords,description:preset.description,enabled,
          status:!enabled?'disabled':local==='connected'?'configured':local||'configured',endpoint:publicMcpEndpoint(name),hasSecrets:false};
      }),
      ...Object.entries(state.servers).map(([name,config])=>({name,type:config.type,enabled:config.enabled,status:statuses[this.engineName(name)]?.status||'disconnected',endpoint:config.type==='remote'?new URL(config.url).origin:config.command[0],hasSecrets:!!Object.keys(config.headers||config.environment||{}).length})),
      ...Object.entries(state.messengers||{}).filter(([name])=>messengerProviders.has(name)).map(([name,record])=>({name,type:'messenger',enabled:name!=='eitaa',status:name==='eitaa'?'template':record.tested?'connected':'configured',hasSecrets:true,destinations:record.destinations,capabilities:name==='eitaa'?[]:['identity','destination','send','edit']}))
    ],skills:Object.values(effectiveSkills(state,{cloud:this.cloud})).map(({name,description,enabled,builtIn,source,label,keywords})=>({name,description,enabled,...(builtIn?{builtIn:true,source,label,keywords}:{})})),browser:{available:!this.cloud,enabled:!this.cloud&&state.browser,status:this.cloud?'unavailable':statuses.browser?.status||'disabled'}};
  }
}
export function browserConfig(){
  const launcher=fileURLToPath(new URL('../bin/browser-mcp.cjs',import.meta.url)).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  const dependencies=fileURLToPath(new URL('../vendor/browser',import.meta.url)).replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  return {type:'local',command:[process.execPath,launcher],environment:{ELECTRON_RUN_AS_NODE:'1',NODE_PATH:dependencies},enabled:true,timeout:20000};
}
