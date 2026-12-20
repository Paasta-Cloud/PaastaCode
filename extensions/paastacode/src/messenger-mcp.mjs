import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

// https://core.telegram.org/bots/api
// https://docs.bale.ai/
// https://rubika.ir/botapi/methods/
// Eitaayar's public homepage confirms API availability but does not document a read-only check.
const host={telegram:'https://api.telegram.org/bot',bale:'https://tapi.bale.ai/bot',rubika:'https://botapi.rubika.ir/v3/',eitaa:null};
const providerList=Object.keys(host);
const tokenPattern=/^[A-Za-z0-9_:-]{5,256}$/;
const destPattern=/^(?:-?\d{1,35}|@[A-Za-z0-9_]{2,64}|[A-Za-z][A-Za-z0-9_-]{9,79})$/;
const methods=new Set(['getMe','getChat']);
const protocols=new Set(['2024-11-05','2025-03-26','2025-06-18','2025-11-25']);
const schema=(withId)=>({type:'object',properties:{provider:{type:'string',enum:providerList},...(withId?{id:{type:'string',description:'Exactly as entered on the explicit per-provider allowlist.'}}:{})},required:withId?['provider','id']:['provider'],additionalProperties:false});
const tools=[
  {name:'messenger_identity',description:'Check bot identity via official read-only API. Does not read chats or updates.',inputSchema:schema(false)},
  {name:'messenger_destination',description:'Check a specifically allowlisted destination. Returns only allowlisted ID and chat type, not message content or personal fields.',inputSchema:schema(true)}
].map(tool=>({...tool,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}}));
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
const accepted=(s,re)=>typeof s==='string'&&re.test(s);
function setup(bots){
  const values=new Map();
  for(const name of providerList){
    if(!Object.hasOwn(bots,name))continue;
    const cfg=bots[name];
    if(!plain(cfg)||!accepted(cfg.token,tokenPattern)||cfg.destinations!==undefined&&
      (!Array.isArray(cfg.destinations)||cfg.destinations.length>100||cfg.destinations.some(v=>!accepted(v,destPattern))))
        throw new Error('Messenger configuration is invalid.');
    values.set(name,{token:cfg.token,ids:new Set(cfg.destinations||[])});
  }
  return values;
}
const safeText=(x,token)=>typeof x==='string'?x.replaceAll(token,'[redacted]').replace(/[\x00-\x1f\x7f]/g,'').slice(0,120):null;
const identifier=(x,token)=>Number.isSafeInteger(x)?String(x):safeText(x,token);
async function limitedJson(response){
  const reader=response.body?.getReader();
  if(!reader)throw new Error('No response');
  let length=0;const chunks=[];
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      length+=value.byteLength;if(length>256*1024)throw new Error('Response too large');chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }finally{await reader.cancel().catch(()=>{});}
}
export function createMessengerMcp({bots={},fetcher=globalThis.fetch}={}){
  const config=setup(bots);
  function checked(provider){
    if(!providerList.includes(provider))throw new Error('Unsupported messenger.');
    if(!host[provider])throw new Error('No official read-only endpoint verified for Eitaayar.');
    if(!config.has(provider))throw new Error('This messenger is not configured.');
    return config.get(provider);
  }
  async function query(provider,method,data){
    const {token}=checked(provider);
    if(!methods.has(method))throw new Error('Operation not allowed.');
    let response,result;
    try{
      response=await fetcher(host[provider]+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(data),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok){await response.body?.cancel().catch(()=>{});throw new Error();}
      const all=await limitedJson(response);
      if(provider==='rubika'){
        if(all.status!=='OK')throw new Error();
        result=all.data?.[method==='getMe'?'bot':'chat'];
      }else{
        if(all.ok!==true)throw new Error();
        result=all.result;
      }
      if(!plain(result))throw new Error();
    }catch{throw new Error('Messenger rejected the request or did not return valid data. Check the token and bot permissions.');}
    return result;
  }
  async function identity(provider){
    const {token}=checked(provider),result=await query(provider,'getMe',{});
    const id=identifier(result.id??result.bot_id,token);
    if(!id)throw new Error('Messenger did not return a bot identity.');
    return {provider,id,username:safeText(result.username??result.bot_username,token),name:safeText(result.first_name??result.bot_title??result.title,token)};
  }
  async function destination(provider,id){
    const {ids}=checked(provider);
    if(!accepted(id,destPattern)||!ids.has(id))throw new Error('Destination is not explicitly allowlisted.');
    const result=await query(provider,'getChat',{chat_id:id});
    const types=['private','group','supergroup','channel','user','bot'];
    const type=typeof result.type==='string'?result.type.toLowerCase():'';
    return {provider,id,type:types.includes(type)?type:null};
  }
  const providers=()=>providerList.map(provider=>({provider,available:!!host[provider],configured:config.has(provider),destinationCount:config.get(provider)?.ids.size??0}));
  async function dispatch(message){
    const validID=x=>x===null||typeof x==='string'||Number.isSafeInteger(x);
    const id=validID(message?.id)?message.id:null;
    const reply=result=>({jsonrpc:'2.0',id,result});
    const error=(code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
    if(!plain(message)||message.jsonrpc!=='2.0'||typeof message.method!=='string'||(Object.hasOwn(message,'id')&&!validID(message.id)))return error(-32600,'Invalid request');
    if(!Object.hasOwn(message,'id'))return null;
    switch(message.method){
      case 'initialize': return reply({protocolVersion:protocols.has(message.params?.protocolVersion)?message.params.protocolVersion:'2025-11-25',serverInfo:{name:'paastacode-messenger-readonly',version:'1.0.0'},capabilities:{tools:{}}});
      case 'ping':return reply({});
      case 'tools/list':return reply({tools});
      case 'tools/call':{
        const {name,arguments:args}=message.params||{};
        const peer=name==='messenger_destination';
        if(!peer&&name!=='messenger_identity'||!plain(args)||Object.keys(args).length!==(peer?2:1)||!providerList.includes(args.provider)||peer&&typeof args.id!=='string')return error(-32602,'Invalid tool or arguments');
        try{return reply({content:[{type:'text',text:JSON.stringify(await (peer?destination(args.provider,args.id):identity(args.provider)))}]});}
        catch(e){return reply({isError:true,content:[{type:'text',text:e.message}]});}
      }
      default:return error(-32601,'Method not found');
    }
  }
  return {dispatch,identity,destination,providers};
}
async function stdio(){
  let bots;
  try{const input=process.env.PAASTACODE_MESSENGER_CONFIG||'{}';delete process.env.PAASTACODE_MESSENGER_CONFIG;bots=JSON.parse(input);if(!plain(bots))throw new Error();}
  catch{process.stderr.write('Messenger configuration is invalid.\n');process.exitCode=2;return;}
  let adapter;
  try{adapter=createMessengerMcp({bots});}
  catch{process.stderr.write('Messenger configuration is invalid.\n');process.exitCode=2;return;}
  const io=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of io){
    let result;
    try{if(line.length>16384)throw new Error();result=await adapter.dispatch(JSON.parse(line));}
    catch{result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
    if(result)process.stdout.write(JSON.stringify(result)+'\n');
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await stdio();

function deliveryError(outcome){
  const message=outcome==='rejected'?'Messenger rejected the operation or the approved input is invalid.':'Messenger did not confirm the operation. Check the destination before trying again.';
  return Object.assign(new Error(message),{outcome});
}
// Internal only. The caller must enforce exact-content approval, ownership and the configured destination allowlist.
export async function sendApprovedMessengerText({provider,token,destination,text,messageId,fetcher=globalThis.fetch}={}){
  const edit=messageId!==undefined&&messageId!==null;
  const rubika=provider==='rubika';
  const chatPattern=rubika?destPattern:/^(?:-?[1-9]\d{0,19}|@[A-Za-z0-9_]{2,64})$/;
  const idPattern=rubika?/^[A-Za-z0-9_-]{1,80}$/:/^[1-9]\d{0,15}$/;
  const suppliedId=typeof messageId==='number'&&Number.isSafeInteger(messageId)?String(messageId):messageId;
  if(!['telegram','bale','rubika'].includes(provider)||!accepted(token,tokenPattern)||!accepted(destination,chatPattern)||
     typeof text!=='string'||!text.trim()||text.length>4096||Buffer.byteLength(text,'utf8')>16384||
     !text.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)||
     (edit&&(!accepted(suppliedId,idPattern)||!rubika&&!Number.isSafeInteger(Number(suppliedId)))))
    throw deliveryError('rejected');
  const operation=edit?'edit':'send', method=edit?'editMessageText':'sendMessage';
  const payload={chat_id:destination,text,...(edit?{message_id:rubika?suppliedId:Number(suppliedId)}:{})};
  let response,data;
  try{
    response=await fetcher(host[provider]+token+'/'+method,{method:'POST',
      headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
    data=await limitedJson(response);
  }catch{throw deliveryError('unknown');}
  const denial=rubika
    ? ['INVALID_INPUT','INVALID_TOKEN','UNAUTHORIZED','FORBIDDEN','NOT_FOUND','TOO_MANY_REQUESTS'].includes(data?.status)
    : data?.ok===false&&[400,401,403,404,429].includes(data.error_code);
  if(denial&&response.status<500)throw deliveryError('rejected');
  if(!response.ok||!(rubika?data?.status==='OK':data?.ok===true))throw deliveryError('unknown');
  const returned=(rubika?data.data:data.result)?.message_id;
  const returnedId=typeof returned==='number'&&Number.isSafeInteger(returned)?String(returned):returned;
  const acknowledgedId=edit&&(rubika||data.result===true)?suppliedId:returnedId;
  if(!accepted(acknowledgedId,idPattern)||(edit&&acknowledgedId!==suppliedId))throw deliveryError('unknown');
  return {provider,messageId:acknowledgedId,operation};
}
