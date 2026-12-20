import {createHash} from "node:crypto";
import {join} from "node:path";
import {readPrivate,writePrivate} from "./account.mjs";

export const diagnosticRetentionHours=24, diagnosticMaxRows=50;
export const diagnosticRequestLimit=1024*1024, diagnosticErrorLimit=16384;
const retentionMs=diagnosticRetentionHours*3600*1000;
const sessionPattern=/^ses_[a-zA-Z0-9]{1,120}$/;
const modelPattern=/^[A-Za-z0-9._:/-]{1,160}$/;
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const toolNamePattern=/^[A-Za-z0-9_-]{1,64}$/;
const builtinNames=new Set(["todowrite","todoread","read","glob","grep","list","edit","write","patch","apply_patch","bash","task","question","websearch","webfetch"]);
const versionPattern=/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]{1,40})?$/;
const safeVersion=value=>typeof value==="string"&&versionPattern.test(value)?value:null;
const exactUtc=value=>Number.isSafeInteger(value)&&value>=0&&value<=1e15?new Date(value).toISOString():null;
const isRecord=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const contentKind=value=>value===undefined?"missing":value===null?"null":typeof value==="string"?value.length===0?"empty":"text":Array.isArray(value)?"parts":"other";
const contentKinds=new Set(["missing","null","empty","text","parts","other"]);
const choiceStates=new Set(["missing","auto","none","required","named","other"]);
const choiceKind=value=>value===undefined?"missing":accepted(value,choiceStates)??(isRecord(value)&&value.type==="function"?"named":"other");
const acceptedCodes=new Set(["provider_rejected","invalid_request_error","unsupported_parameter","invalid_value","invalid_parameter",
  "context_length_exceeded","model_payload_too_large","task_budget_exceeded","subscription_request_not_supported","subscription_burst",
  "rate_limit_exceeded","insufficient_quota","model_not_found","unsupported_model","model_connection_unavailable",
  "internal_server_error","server_error","overloaded_error","invalid_api_key","permission_denied","bad_request","stream_error",
  "key_budget_exceeded","workspace_daily_budget_exceeded","workspace_monthly_budget_exceeded","model_not_allowed",
  "idempotency_conflict","request_too_large","provider_rate_limited","provider_model_unavailable","provider_unavailable",
  "provider_credit_unavailable","provider_circuit_open","qa_http_error","qa_connection_failed","qa_invalid_response_shape","qa_output_incomplete","qa_request_timed_out","qa_request_cancelled"]);
const acceptedParams=new Set(["model","messages","input","tools","tool_choice","parallel_tool_calls","reasoning_effort","reasoning","reasoning_content",
  "reasoning_details","thinking","temperature","top_p","max_tokens","max_completion_tokens","max_output_tokens","response_format","stream",
  "stream_options","store","previous_response_id","truncation","include","content","tool_call_id","tool_calls","arguments","name"]);
const num=(n,max=1e9)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
const own=(x,k)=>x&&typeof x==="object"&&Object.hasOwn(x,k)?x[k]:undefined;
const has=(x,key)=>own(x,key)!==undefined;
const accepted=(value,domain)=>typeof value==="string"&&domain.has(value)?value:null;
const parse=value=>{try{return JSON.parse(value);}catch{return null;}};
const digest=(...x)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
function countContent(v,depth=0){
  if(typeof v==="string")return Buffer.byteLength(v);
  if(depth>3)return 0;
  if(Array.isArray(v))return v.slice(0,256).reduce((sum,x)=>sum+countContent(x,depth+1),0);
  if(v&&typeof v==="object")return countContent(own(v,"text"),depth+1)+countContent(own(v,"content"),depth+1);
  return 0;
}
const countFields=["bytes","messages","user","assistant","tool","toolCalls","tools","toolResultBytes","assistantReasoning","assistantReasoningContent","imageInputParts","fileInputParts","originalBytes","trimmedToolResults"];
const toolShapeFields=["toolBatches","maxToolBatch","latestToolBatch","duplicateToolCallIds","duplicateToolResultIds","orphanToolResults",
  "missingToolCallIds","missingToolResultIds","unmatchedToolCalls","interruptedToolBatches","unparseableToolArguments",
  "toolAssistantMissingReasoning","toolAssistantEmptyReasoning","maxToolResultBytes","nonObjectToolArguments",
  "invalidToolCallNames","undeclaredToolCalls","latestReasoningBytes","assistantToolContentBytes"];
const schemaFields=["duplicateToolDefinitions","invalidToolDefinitionNames","invalidToolParameterSchemas","strictTrueTools","strictFalseTools"];
countFields.push(...toolShapeFields,...schemaFields,"maxTokensValue","maxCompletionTokensValue","maxOutputTokensValue");
const boolFields=["parsed","thinking","reasoningEffort","reasoning","parallelToolCalls","toolChoice","responseFormat","stream",
  "maxTokens","maxCompletionTokens","maxOutputTokens","conversationReference","streamIncludesUsage"];
const phases=new Set(["build","plan","qa-review"]);
const outcomes=new Set(["response","transport-error","stream-error","qa-response-invalid","qa-cancelled"]);
const transports=new Set(["chat","responses"]);
const streamEnds=new Set(["complete","done-only","finish-only","in-band-error","socket-closed","incomplete","invalid-tool-input","framing-incomplete","missing-terminal"]);
const streamFinishes=new Set(["stop","length","tool_calls","function_call","content_filter","completed","cancelled","failed","incomplete"]);
const guardStates=new Set(["off","scope-mismatch","unchanged","applied"]);
const fieldName=value=>{
  if(typeof value!=="string"||value.length>100)return null;
  if(acceptedParams.has(value))return value;
  const match=/^(?:messages|input)(?:\[\d{1,5}\]|\.\d{1,5})\.(reasoning_content|reasoning_details|reasoning|content|tool_calls|tool_call_id)$/.exec(value);
  return match?.[1]??null;
};
const blankShape=(bytes)=>({bytes:num(bytes),parsed:false});
const structureSchema="paastacode.provider-request-structure.v1";
const structureFields=new Set([
  "model","messages","input","instructions","tools","tool_choice","parallel_tool_calls",
  "stream","stream_options","max_tokens","max_completion_tokens","max_output_tokens","max_tool_calls",
  "reasoning_effort","reasoning","thinking","temperature","top_p","top_logprobs","logprobs","logit_bias","seed","n",
  "presence_penalty","frequency_penalty","stop","response_format","text","modalities","audio","prediction",
  "store","previous_response_id","truncation","include","metadata","user","service_tier","background",
  "conversation","prompt","prompt_cache_key","prompt_cache_retention","safety_identifier"
]);
const structureRoles=new Set(["system","developer","user","assistant","tool","function","other"]);
const structureItems=new Set(["message","function_call","function_call_output","reasoning","item_reference","web_search_call",
  "file_search_call","computer_call","computer_call_output","image_generation_call","code_interpreter_call",
  "local_shell_call","local_shell_call_output","shell_call","shell_call_output","apply_patch_call","apply_patch_call_output",
  "mcp_call","mcp_list_tools","mcp_approval_request","mcp_approval_response","custom_tool_call","custom_tool_call_output","compaction","other"]);
const structureParts=new Set(["text","input_text","output_text","image_url","input_image","output_image","file","input_file",
  "input_audio","output_audio","audio","refusal","reasoning_text","summary_text","computer_screenshot","other"]);
const structureToolTypes=new Set(["function","custom","web_search","web_search_preview","file_search","computer",
  "computer_use_preview","mcp","image_generation","code_interpreter","local_shell","shell","apply_patch","tool_search","other"]);
const seqFields=new Set(["messages","input"]);
const shapeProtocols=new Set(["chat","responses","unknown"]);
// Preserve enough ordered evidence to compare the start and the last tool rounds. Never record the omitted middle.
const maxStructureRows=64,maxStructureParts=16,maxStructureTools=32,maxStructureCalls=16;
const tag=(value,domain)=>value===undefined?"missing":accepted(value,domain)??"other";
const safeTag=(value,domain)=>value==="missing"||value==="other"?value:accepted(value,domain)??"other";
const tagList=(value,limit,domain)=>Array.isArray(value)?value.slice(0,limit).map(item=>safeTag(item,domain)):[];
function shapeValue(value){
  const kind=contentKind(value);
  return kind==="parts"?{kind,total:num(value.length),partTypes:value.slice(0,maxStructureParts).map(part=>tag(own(part,"type"),structureParts))}:{kind};
}
function structureArray(value,limit,domain){
  return {kind:contentKind(value),total:num(Array.isArray(value)?value.length:null),
    types:Array.isArray(value)?value.slice(0,limit).map(part=>tag(own(part,"type"),domain)):[]};
}
function rawRequestStructure(doc){
  const chat=Object.hasOwn(doc,"messages"),responses=Object.hasOwn(doc,"input");
  const field=chat===responses?null:chat?"messages":"input";
  const content=field===null?undefined:own(doc,field);
  const items=Array.isArray(content)?content:[];
  const last=items.length>maxStructureRows?items.length-(maxStructureRows-8):8;
  const rows=[];for(let i=0;i<items.length&&rows.length<maxStructureRows;i++){
    if(i===8&&last>8)i=last;
    const item=items[i],type=own(item,"type"),callList=own(item,"tool_calls");
    const resultContent=type==="function_call_output"||type==="custom_tool_call_output";
    const itemContent=isRecord(item)?own(item,resultContent?"output":"content"):item;
    rows.push({index:i,role:tag(own(item,"role"),structureRoles),itemType:tag(type,structureItems),
      content:shapeValue(itemContent),reasoningContentKind:contentKind(own(item,"reasoning_content")),
      ...(callList!==undefined?{toolCalls:structureArray(callList,maxStructureCalls,structureToolTypes)}:{})});
  }
  return {schema:structureSchema,protocol:chat===responses?"unknown":chat?"chat":"responses",
    rootFields:[...structureFields].filter(key=>Object.hasOwn(doc,key)),
    sequence:{field,kind:contentKind(content),total:num(Array.isArray(content)?items.length:null),rows},
    tools:structureArray(own(doc,"tools"),maxStructureTools,structureToolTypes)};
}
function sanitizeValue(value){
  const kind=accepted(own(value,"kind"),contentKinds)??"other";
  return kind==="parts"?{kind,total:num(own(value,"total")),partTypes:tagList(own(value,"partTypes"),maxStructureParts,structureParts)}:{kind};
}
function sanitizeArray(value,limit,domain){
  return {kind:accepted(own(value,"kind"),contentKinds)??"other",total:num(own(value,"total")),types:tagList(own(value,"types"),limit,domain)};
}
function publicRequestStructure(value){
  if(own(value,"schema")!==structureSchema)return null;
  const seq=own(value,"sequence"),rows=own(seq,"rows"),keys=own(value,"rootFields");
  return {schema:structureSchema,protocol:accepted(own(value,"protocol"),shapeProtocols)??"unknown",
    rootFields:Array.isArray(keys)?[...structureFields].filter(name=>keys.slice(0,structureFields.size).includes(name)):[],
    sequence:{field:accepted(own(seq,"field"),seqFields),kind:accepted(own(seq,"kind"),contentKinds)??"other",
      total:num(own(seq,"total")),rows:Array.isArray(rows)?rows.slice(0,maxStructureRows).map(row=>({
        index:num(own(row,"index")),role:safeTag(own(row,"role"),structureRoles),
        itemType:safeTag(own(row,"itemType"),structureItems),content:sanitizeValue(own(row,"content")),
        reasoningContentKind:accepted(own(row,"reasoningContentKind"),contentKinds)??"other",
        ...(isRecord(own(row,"toolCalls"))?{toolCalls:sanitizeArray(own(row,"toolCalls"),maxStructureCalls,structureToolTypes)}:{})
      })).filter(row=>row.index!==null):[]},
    tools:sanitizeArray(own(value,"tools"),maxStructureTools,structureToolTypes)};
}
export function serializeProviderStructure(structure,{format="json"}={}){
  const safe=publicRequestStructure(structure);
  if(!safe||!["json","txt"].includes(format))return null;
  if(format==="json")return JSON.stringify(safe,null,2)+"\n";
  const seq=safe.sequence;
  const array=entry=>entry.kind+(entry.total===null?"":" ("+entry.total+")")+(entry.types.length?": "+entry.types.join(", "):"");
  return [safe.schema,"Request protocol: "+safe.protocol,"Root fields present: "+(safe.rootFields.join(", ")||"(none)"),
    "Sequence: "+(seq.field??"(unknown)")+" / "+seq.kind+(seq.total===null?"":" ("+seq.total+")"),
    ...seq.rows.map(row=>"#"+row.index+" role="+row.role+" type="+row.itemType+" content="+row.content.kind+
      (row.content.total!=null?" ("+row.content.total+") ["+row.content.partTypes.join(", ")+"]":"")+
      " reasoning_content="+row.reasoningContentKind+(row.toolCalls?" tool_calls="+array(row.toolCalls):"")),
    "Tools: "+array(safe.tools),"Shape only. No prompts, content, arguments, or identifiers are included."].join("\n")+"\n";
}
// Keep associations only for this bounded parser invocation. Never persist or
// emit tool IDs, names, function args, reasoning, or any of their hashes.
function toolSchemaShape(definitions,chat){
  const names=new Set(),counts=Object.fromEntries(schemaFields.map(key=>[key,0]));
  for(const tool of definitions??[]){
    if(tool?.type!=="function")continue;
    const def=chat?own(tool,"function"):tool;
    const name=own(def,"name"),parameters=own(def,"parameters");
    if(typeof name!=="string"||!toolNamePattern.test(name))counts.invalidToolDefinitionNames++;
    else{if(names.has(name))counts.duplicateToolDefinitions++;names.add(name);}
    if(parameters!==undefined&&parameters!==null&&!isRecord(parameters))counts.invalidToolParameterSchemas++;
    if(own(def,"strict")===true)counts.strictTrueTools++;
    if(own(def,"strict")===false)counts.strictFalseTools++;
  }
  return {names,counts};
}
function chatToolShape(messages,knownNames){
  const counts=Object.fromEntries(toolShapeFields.map(key=>[key,0]));
  const calls=new Set(),results=new Set(),pending=new Set();
  const validId=id=>typeof id==="string"&&id.length>0;
  let batch=false,lastToolAssistantContent=null,lastToolResultContent=null,latestBuiltinTools=[];
  for(const entry of messages){
    if(entry?.role==="tool"){
      const id=own(entry,"tool_call_id");
      lastToolResultContent=contentKind(own(entry,"content"));
      counts.maxToolResultBytes=Math.max(counts.maxToolResultBytes,countContent(entry.content));
      if(!validId(id))counts.missingToolResultIds++;
      else{
        if(results.has(id))counts.duplicateToolResultIds++;
        results.add(id);
        if(!pending.delete(id))counts.orphanToolResults++;
      }
      continue;
    }
    if(batch&&pending.size){
      counts.unmatchedToolCalls+=pending.size;counts.interruptedToolBatches++;
    }
    pending.clear();
    const list=entry?.role==="assistant"&&Array.isArray(entry.tool_calls)?entry.tool_calls:[];
    batch=list.length>0;
    if(!batch)continue;
    counts.toolBatches++;
    counts.maxToolBatch=Math.max(counts.maxToolBatch,list.length);
    counts.latestToolBatch=list.length;
    const reasoning=own(entry,"reasoning_content");
    lastToolAssistantContent=contentKind(own(entry,"content"));
    counts.assistantToolContentBytes=countContent(own(entry,"content"));
    counts.latestReasoningBytes=countContent(reasoning);
    latestBuiltinTools=[];
    if(reasoning===undefined)counts.toolAssistantMissingReasoning++;
    else if(typeof reasoning!=="string"||!reasoning.trim())counts.toolAssistantEmptyReasoning++;
    for(const call of list){
      const id=own(call,"id");
      if(!validId(id))counts.missingToolCallIds++;
      else{
        if(calls.has(id))counts.duplicateToolCallIds++;
        calls.add(id);pending.add(id);
      }
      const fn=own(call,"function"),name=own(fn,"name");
      if(typeof name!=="string"||!toolNamePattern.test(name))counts.invalidToolCallNames++;
      else if(knownNames&&!knownNames.has(name))counts.undeclaredToolCalls++;
      if(builtinNames.has(name)&&!latestBuiltinTools.includes(name))latestBuiltinTools.push(name);
      const args=own(fn,"arguments");
      if(typeof args!=="string")counts.unparseableToolArguments++;
      else try{if(!isRecord(JSON.parse(args)))counts.nonObjectToolArguments++;}catch{counts.unparseableToolArguments++;}
    }
  }
  counts.unmatchedToolCalls+=pending.size;
  return {...counts,lastToolAssistantContent,lastToolResultContent,latestBuiltinTools};
}
export function providerRequestShape(bytes,raw){
  try{
    if(raw==null||bytes>diagnosticRequestLimit)return {shape:blankShape(bytes),model:null};
    const msg=parse(raw);
    if(!msg||Array.isArray(msg)||typeof msg!=="object")return {shape:blankShape(bytes),model:null};
    const isChat=Array.isArray(msg.messages);
    const seq=isChat?msg.messages:Array.isArray(msg.input)?msg.input:[];
    const defs=Array.isArray(msg.tools)?msg.tools:null;
    const schema=toolSchemaShape(defs,isChat);
    const shape={bytes:num(bytes),parsed:true,messages:seq.length,user:0,assistant:0,tool:0,toolCalls:0,
      tools:Array.isArray(msg.tools)?msg.tools.length:null,toolResultBytes:0,assistantReasoning:0,assistantReasoningContent:0,imageInputParts:0,fileInputParts:0,
      thinking:has(msg,"thinking"),reasoningEffort:has(msg,"reasoning_effort"),reasoning:has(msg,"reasoning"),
      parallelToolCalls:has(msg,"parallel_tool_calls"),toolChoice:has(msg,"tool_choice"),responseFormat:has(msg,"response_format"),
      stream:msg.stream===true,maxTokens:has(msg,"max_tokens"),maxCompletionTokens:has(msg,"max_completion_tokens"),
      maxOutputTokens:has(msg,"max_output_tokens"),conversationReference:has(msg,"previous_response_id"),
      maxTokensValue:num(own(msg,"max_tokens")),maxCompletionTokensValue:num(own(msg,"max_completion_tokens")),
      maxOutputTokensValue:num(own(msg,"max_output_tokens")),toolChoiceValue:choiceKind(own(msg,"tool_choice")),
      streamIncludesUsage:own(own(msg,"stream_options"),"include_usage")===true};
    for(const entry of seq){
      if(!entry||typeof entry!=="object"||Array.isArray(entry))continue;
      if(entry.role==="user")shape.user++;
      // Record modality counts only, never URLs, filenames, data or text.
      if(Array.isArray(entry.content))for(const part of entry.content){
        if(part?.type==="image_url"||part?.type==="input_image")shape.imageInputParts++;
        if(part?.type==="file"||part?.type==="input_file")shape.fileInputParts++;
      }
      if(entry.role==="assistant"){
        shape.assistant++;
        if(has(entry,"reasoning")||has(entry,"reasoning_details"))shape.assistantReasoning++;
        if(has(entry,"reasoning_content"))shape.assistantReasoningContent++;
        if(Array.isArray(entry.tool_calls))shape.toolCalls+=entry.tool_calls.length;
      }
      if(entry.type==="function_call")shape.toolCalls++;
      if(entry.type==="reasoning")shape.assistantReasoning++;
      if(entry.role==="tool"||entry.type==="function_call_output"){
        shape.tool++;shape.toolResultBytes+=countContent(entry.role==="tool"?entry.content:entry.output);
      }
    }
    shape.requestStructure=rawRequestStructure(msg);
    if(defs)Object.assign(shape,schema.counts);
    if(isChat)Object.assign(shape,chatToolShape(msg.messages,defs?schema.names:null));
    return {shape,model:typeof msg.model==="string"&&modelPattern.test(msg.model)?msg.model:null};
  }catch{return {shape:blankShape(bytes),model:null};}
}
export function providerFailureShape(raw){
  if(raw==null)return {};
  const data=parse(raw),err=own(data,"error");
  return {failureCode:accepted(own(err,"code"),acceptedCodes)??accepted(own(err,"type"),acceptedCodes)??accepted(own(data,"code"),acceptedCodes),
    failureType:accepted(own(err,"type"),acceptedCodes),
    failureParam:fieldName(own(err,"param")??own(data,"param"))};
}
export function providerResponseMetadata(headers){
  const candidate=headers?.get("x-paasta-request-id");
  // Paasta documents a separate troubleshooting ID for errors (not a receipt).
  const diagnostic=headers?.get("x-paasta-diagnostic-id"),retry=headers?.get("retry-after");
  const rawDate=headers?.get("date");
  const utc=typeof rawDate==="string"&&rawDate.length===29?Date.parse(rawDate):NaN;
  return {requestId:typeof candidate==="string"&&uuidPattern.test(candidate)?candidate.toLowerCase():null,
    ...(typeof diagnostic==="string"&&uuidPattern.test(diagnostic)?{diagnosticId:diagnostic.toLowerCase()}:{}),
    ...(typeof retry==="string"&&/^\d{1,6}$/.test(retry)?{retryAfterSeconds:Number(retry)}:{}),
    serverAt:Number.isFinite(utc)&&new Date(utc).toUTCString()===rawDate?utc:null};
}
function publicShape(value){
  const shape={};for(const field of countFields.concat(boolFields)){
    const x=own(value,field);if(x===undefined)continue;
    shape[field]=boolFields.includes(field)?x===true:num(x);
  }
  for(const field of ["lastToolAssistantContent","lastToolResultContent"]){
    const val=accepted(own(value,field),contentKinds);if(val)shape[field]=val;
  }
  const choice=accepted(own(value,"toolChoiceValue"),choiceStates);if(choice)shape.toolChoiceValue=choice;
  if(Array.isArray(value?.latestBuiltinTools))shape.latestBuiltinTools=[...new Set(value.latestBuiltinTools.filter(name=>builtinNames.has(name)))].slice(0,8);
  const guardState=accepted(value?.historyGuard,guardStates);if(guardState)shape.historyGuard=guardState;
  const structure=publicRequestStructure(own(value,"requestStructure"));if(structure)shape.requestStructure=structure;
  return shape;
}
function sanitize(row){
  const status=num(row?.httpStatus,599);
  return {at:num(row?.at,1e15),transport:accepted(row?.transport,transports),model:typeof row?.model==="string"&&modelPattern.test(row.model)?row.model:null,
    phase:accepted(row?.phase,phases),attempt:num(row?.attempt,1e6),elapsedMs:num(row?.elapsedMs),headersMs:num(row?.headersMs),
    serverAt:num(row?.serverAt,1e15),errorBodyBytes:num(row?.errorBodyBytes),
    requestId:typeof row?.requestId==="string"&&uuidPattern.test(row.requestId)?row.requestId.toLowerCase():null,
    ...(typeof row?.diagnosticId==="string"&&uuidPattern.test(row.diagnosticId)?{diagnosticId:row.diagnosticId.toLowerCase()}:{}),
    ...(num(row?.retryAfterSeconds,999999)!==null?{retryAfterSeconds:row.retryAfterSeconds}:{}),
    httpStatus:status>=100?status:null,failureCode:accepted(row?.failureCode,acceptedCodes),failureType:accepted(row?.failureType,acceptedCodes),
    failureParam:accepted(row?.failureParam,acceptedParams),receipt:row?.receipt===true,outcome:accepted(row?.outcome,outcomes),
    ...(row?.streamEnd?{
      streamEnd:accepted(row.streamEnd,streamEnds),streamFinish:accepted(row.streamFinish,streamFinishes),
      streamBytes:num(row.streamBytes),streamEvents:num(row.streamEvents),streamMalformedFrames:num(row.streamMalformedFrames),
      streamUsageSeen:row.streamUsageSeen===true,streamUnfinishedFrame:typeof row.streamUnfinishedFrame==="boolean"?row.streamUnfinishedFrame:undefined,streamToolArgumentCount:num(row.streamToolArgumentCount,48),
      streamUnclosedToolArguments:num(row.streamUnclosedToolArguments,48),streamMalformedToolArguments:num(row.streamMalformedToolArguments,48),
      streamVisibleTextBytes:num(row.streamVisibleTextBytes),streamVisibleTextSeen:typeof row.streamVisibleTextSeen==="boolean"?row.streamVisibleTextSeen:undefined,
      streamReasoningBytes:num(row.streamReasoningBytes),streamUncheckedToolArguments:num(row.streamUncheckedToolArguments,48),streamLargestToolArgumentBytes:num(row.streamLargestToolArgumentBytes),
    }:{}),shape:publicShape(row?.shape)};
}
export class ProviderDiagnostics{
  #directory;#project;#tail=Promise.resolve();#pending=0;
  constructor({directory,project}){this.#directory=directory;this.#project=project;}
  #key(owner){return digest(this.#project,owner);}
  #path(owner){return join(this.#directory,this.#key(owner)+".json");}
  #enqueue(fn){const run=this.#tail.then(fn,fn);this.#tail=run.catch(()=>{});return run;}
  async #load(owner,at){
    const value=await readPrivate(this.#path(owner)).catch(()=>null);
    const raw=Array.isArray(value?.rows)?value.rows:[];
    const active=raw.filter(row=>Number.isSafeInteger(row?.at)&&row.at<=at&&at-row.at<retentionMs).slice(0,diagnosticMaxRows);
    return {raw,active};
  }
  begin({owner,sessionId,path,phase,allowedModels,guard=()=>true}={}){
    if(this.#pending>=diagnosticMaxRows||typeof owner!=="string"||!owner||!sessionPattern.test(sessionId||"")||
      !["/chat/completions","/responses"].includes(path)||!guard())return null;
    const began=performance.now(),session=digest(this.#key(owner),sessionId),at=Date.now();
    let noted=null,ended=false;
    return {
      request:note=>{noted=note;},
      finish:fields=>{
        if(ended||this.#pending>=diagnosticMaxRows||!guard())return;ended=true;
        const row=sanitize({...fields,at,elapsedMs:Math.round(performance.now()-began),transport:path==="/responses"?"responses":"chat",
          model:allowedModels?.has(noted?.model)?noted.model:null,shape:noted?.shape,phase});
        noted=null;this.#pending++;
        return this.#enqueue(async()=>{
          if(!guard())return;
          const {active}=await this.#load(owner,Date.now());
          const former=active.find(entry=>entry.session===session);
          const attempt=Math.min(1e6,(num(former?.attempt,1e6)??0)+1);
          await writePrivate(this.#path(owner),{rows:[{...row,attempt,session},...active].slice(0,diagnosticMaxRows)});
        }).finally(()=>{this.#pending--;});
      },
    };
  }
  list({owner,sessionId,support=false,appVersion,enginePin}){
    if(typeof owner!=="string"||!owner||sessionId!==undefined&&!sessionPattern.test(sessionId))throw Error("گفتگو معتبر نیست.");
    return this.#enqueue(async()=>{
      const session=sessionId===undefined?null:digest(this.#key(owner),sessionId);
      const {raw,active}=await this.#load(owner,Date.now());
      if(raw.length!==active.length)await writePrivate(this.#path(owner),{rows:active});
      const scoped=active.filter(row=>!session||row.session===session);
      if(support){
        const fault=entry=>entry.httpStatus>=400||entry.outcome==="transport-error"||entry.outcome==="stream-error"||entry.outcome==="qa-response-invalid"||entry.failureCode==="qa_request_timed_out";
        const selected=scoped.find(fault)??scoped[0];
        const control=selected&&fault(selected)&&selected.model?scoped.find(row=>row.session===selected.session&&row.model===selected.model&&
          row.transport===selected.transport&&row.at<=selected.at&&row.attempt<selected.attempt&&row.httpStatus>=200&&row.httpStatus<300&&row.outcome==="response"):null;
        const item=row=>{if(!row)return null;const {at,serverAt,...fields}=sanitize(row);return {...fields,requestUtc:exactUtc(at),providerResponseUtc:exactUtc(serverAt),
          endpoint:fields.transport==="chat"?"/chat/completions":fields.transport==="responses"?"/responses":null};};
        const focus=item(selected),previousSuccessful=item(control);
        const delta={};
        if(focus&&previousSuccessful)for(const key of ["bytes","messages","tools","tool","toolCalls","toolResultBytes","assistantReasoningContent","latestReasoningBytes","imageInputParts","fileInputParts"]){
          const a=previousSuccessful.shape[key],b=focus.shape[key];if(Number.isFinite(a)&&Number.isFinite(b)&&a!==b)delta[key]={before:a,after:b};
        }
        return {schema:"paastacode.provider-support.v1",exportedUtc:new Date().toISOString(),appVersion:safeVersion(appVersion),enginePin:safeVersion(enginePin),
          retentionHours:diagnosticRetentionHours,scope:session?"conversation":"project",focus,previousSuccessful,delta,
          notes:["Only allowlisted metadata; no request/response bodies, prompts, tool arguments, tool call IDs, paths, or credentials.",
            "Differences between requests do not establish the cause. A missing request ID does not imply the provider did not receive the request. HTTP 2xx is not proof of completed generation."]};
      }
      return {retentionHours:diagnosticRetentionHours,maxRows:diagnosticMaxRows,rows:scoped.map(row=>{const out=sanitize(row);delete out.shape.requestStructure;return out;})};
    });
  }
}


// Native can persist a generic failure marker for a real upstream HTTP error.
// Upgrade only the latest same-session turn with a unique, timed, pre-tool receipt.
export function markVerifiedPreToolProviderFailure(messages,rows){
 const last=messages.at(-1), before=messages.findLastIndex(row=>row.info?.role==="user");
 const started=messages[before]?.info?.time?.created, ended=last?.info?.time?.completed??last?.info?.time?.created;
 if(last?.info?.error?.name!=="ArchivedTurnError"||before<0||!Number.isSafeInteger(started)||!Number.isSafeInteger(ended)||ended<started||
    messages.slice(before+1).some(row=>row.parts?.some(part=>part.type==="tool"||!part.projectionOnly&&!part.synthetic&&typeof part.text==="string"&&part.text.trim())))return messages;
 const matched=(rows??[]).filter(row=>Number.isSafeInteger(row?.at)&&row.at>=started-500&&row.at<=ended+1000);
 if(matched.length!==1)return messages;
 const hit=matched[0],latency=hit.headersMs??hit.elapsedMs;
 if(![502,503,504].includes(hit.httpStatus)||hit.failureCode!=="provider_unavailable"||hit.outcome!=="response"||hit.transport!=="chat"||
    hit.shape?.toolCalls!==0||hit.shape?.tool!==0||hit.shape?.fileInputParts!==0||hit.shape?.imageInputParts!==0||
    (last.info.modelID&&hit.model&&hit.model!==last.info.modelID)||
    !Number.isSafeInteger(latency)||latency<0||hit.at+latency<ended-10000||hit.at+latency>ended+2500)return messages;
 const error={name:"VerifiedProviderError",data:{statusCode:hit.httpStatus,code:"provider_unavailable"}};
 return [...messages.slice(0,-1),{...last,info:{...last.info,error}}];
}
